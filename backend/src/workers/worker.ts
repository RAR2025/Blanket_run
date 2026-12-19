import { mainTable, get, id, now, put, query, record, transact } from '../database/repository.js';
import { env } from '../config/env.js';
import { reserveForLine } from '../modules/inventory/service.js';
import { reconcileRequest } from '../modules/requests/service.js';
import { audit } from '../services/audit.js';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import pino from 'pino';
const log=pino({level:env.LOG_LEVEL});
const ses=new SESv2Client({region:env.SES_REGION});
async function processOutbox(){const nowMs=Date.now();const expiredLeases=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p AND g1sk <= :t',ExpressionAttributeValues:{':p':'OUTBOX#LEASED',':t':String(nowMs).padStart(16,'0')},Limit:20});for(const e of expiredLeases.Items??[]){try{await put({...e,status:'PENDING',nextAttemptAt:nowMs,g1pk:'OUTBOX#PENDING',g1sk:String(nowMs).padStart(16,'0'),updatedAt:now()} as never,'#s = :processing AND leaseUntil <= :now',{ '#s':'status'},{':processing':'PROCESSING',':now':nowMs});}catch{/* another worker extended or completed the lease */}}const q=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p AND g1sk <= :t',ExpressionAttributeValues:{':p':'OUTBOX#PENDING',':t':String(nowMs).padStart(16,'0')},Limit:20});for(const e of q.Items??[]){const lease=Date.now()+60000;try{await put({...e,status:'PROCESSING',leaseUntil:lease,workerId:process.pid,g1pk:'OUTBOX#LEASED',g1sk:String(lease).padStart(16,'0'),updatedAt:now()} as never,'#s = :pending',{ '#s':'status'},{':pending':'PENDING'});}catch{continue;}try{const payload=e.payload as Record<string,unknown>;if(env.EMAIL_MODE==='console'){log.info({to:e.to,event:e.kind,payload},'email outbox event');}else{await ses.send(new SendEmailCommand({FromEmailAddress:env.SES_FROM_EMAIL,Destination:{ToAddresses:[String(e.to)]},Content:{Simple:{Subject:{Data:`Blanket Run: ${String(e.kind).replaceAll('_',' ').toLowerCase()}`},Body:{Text:{Data:emailText(String(e.kind),payload)},Html:{Data:`<div style="font-family:Arial,sans-serif"><h2>Blanket Run</h2><p>${emailText(String(e.kind),payload)}</p></div>`}}}}}));}await put({...e,status:'SENT',sentAt:now(),g1pk:'OUTBOX#SENT',g1sk:now(),updatedAt:now()} as never);}catch(err){const attempts=Number(e.attempts??0)+1,failed=attempts>=8;const delay=Math.min(3600000,1000*2**attempts)*(0.75+Math.random()*0.5);await put({...e,status:failed?'FAILED':'PENDING',attempts,lastError:String(err),nextAttemptAt:Date.now()+delay,g1pk:failed?'OUTBOX#FAILED':'OUTBOX#PENDING',g1sk:String(Date.now()+delay).padStart(16,'0'),updatedAt:now()} as never);}}}
function emailText(kind:string,p:Record<string,unknown>){if(kind==='PASSWORD_RESET')return `Reset your Blanket Run password at ${env.FRONTEND_URL}/reset-password?token=${encodeURIComponent(String(p.token??''))}. This link expires in one hour.`;return `${kind.replaceAll('_',' ')} for Blanket Run. Reference: ${String(p.allocationId??p.requestId??'your account')}.`;}
async function processExpiredReservations(){const due=Date.now();const q=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p AND g1sk <= :t',ExpressionAttributeValues:{':p':'RESERVATION#PENDING',':t':String(due).padStart(16,'0')},Limit:25});for(const job of q.Items??[]){const a=await get<Record<string,unknown>>(`ALLOCATION#${job.allocationId}`,'PROFILE');if(!a||a.state!=='TEMPORARILY_RESERVED'||Date.parse(String(a.reservationExpiresAt))>due){await put({...job,status:'DONE'} as never);continue;}const lot=await get<Record<string,unknown>>(`LOT#${a.lotId}`,'PROFILE');if(!lot)continue;try{await transact([{Put:{TableName:mainTable,Item:{...lot,reservedQty:Number(lot.reservedQty)-Number(a.allocatedQty),availableQty:Number(lot.availableQty)+Number(a.allocatedQty),version:Number(lot.version)+1,updatedAt:now()},ConditionExpression:'#v = :v AND reservedQty >= :q',ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':lot.version,':q':a.allocatedQty}}},{Put:{TableName:mainTable,Item:{...a,state:'EXPIRED',version:Number(a.version)+1,updatedAt:now()},ConditionExpression:'#s = :s AND #v = :v',ExpressionAttributeNames:{'#s':'state','#v':'version'},ExpressionAttributeValues:{':s':'TEMPORARILY_RESERVED',':v':a.version}}},{Put:{TableName:mainTable,Item:{...job,status:'DONE',updatedAt:now()}}}]);await put(record('REALLOCATION_JOB',`REALLOCATE#${a.requestId}`,`JOB#${id()}`,{requestId:a.requestId,excludedLotIds:[a.lotId],attempts:0,status:'PENDING',g1pk:'REALLOCATION#PENDING',g1sk:String(Date.now()).padStart(16,'0'),createdAt:now()}));await reconcileRequest(String(a.requestId));}catch{/* another worker or state transition won */}}}
export async function processReallocations(){
  const nowMs=Date.now();
  const q=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p AND g1sk <= :t',ExpressionAttributeValues:{':p':'REALLOCATION#PENDING',':t':String(nowMs).padStart(16,'0')},Limit:10});
  for(const job of q.Items??[]){
    try{
      await put({...job,status:'PROCESSING',updatedAt:now()} as never,'#s = :pending',{ '#s':'status'},{':pending':'PENDING'});
    }catch{continue;}
    const requestId=String(job.requestId);
    const reconciled=await reconcileRequest(requestId);
    if(!reconciled||['COMPLETED','CANCELLED'].includes(String(reconciled.request.status))){
      await put({...job,status:'DONE',g1pk:'REALLOCATION#DONE',g1sk:now(),updatedAt:now()} as never);
      continue;
    }
    const excluded=new Set<string>(Array.isArray(job.excludedLotIds)?job.excludedLotIds.map(String):[]);
    for(const a of reconciled.allocations){
      if(['REJECTED','EXPIRED'].includes(String(a.state))&&a.lotId) excluded.add(String(a.lotId));
    }
    let createdCount=0;
    for(const line of reconciled.items){
      if(Number(line.outstandingQty)>0){
        const created=await reserveForLine(line,reconciled.request,excluded);
        createdCount+=created.length;
      }
    }
    const after=await reconcileRequest(requestId);
    const remaining=after?after.items.reduce((sum,l)=>sum+Number(l.outstandingQty??0),0):0;
    const attempts=Number(job.attempts??0)+1;
    if(remaining===0){
      await put({...job,status:'DONE',attempts,createdCount,g1pk:'REALLOCATION#DONE',g1sk:now(),updatedAt:now()} as never);
      await audit('reallocation-worker','REALLOCATION_COMPLETED','REQUEST',requestId,{createdCount,attempts});
    }else if(attempts>=3||createdCount===0){
      await put({...job,status:'EXHAUSTED',attempts,createdCount,remainingQty:remaining,g1pk:'REALLOCATION#EXHAUSTED',g1sk:now(),updatedAt:now()} as never);
      await audit('reallocation-worker','REALLOCATION_EXHAUSTED','REQUEST',requestId,{createdCount,attempts,remainingQty:remaining});
    }else{
      const nextAt=Date.now()+Math.min(60000,2000*2**attempts);
      await put({...job,status:'PENDING',attempts,excludedLotIds:[...excluded],g1pk:'REALLOCATION#PENDING',g1sk:String(nextAt).padStart(16,'0'),updatedAt:now()} as never);
    }
  }
}
export function startWorkers(){let busy=false;const timer=setInterval(()=>{if(busy)return;busy=true;void Promise.all([processOutbox(),processExpiredReservations(),processReallocations()]).catch(err=>log.error({err},'worker cycle failed')).finally(()=>{busy=false;});},env.WORKER_INTERVAL_MS);timer.unref();return()=>clearInterval(timer);}

