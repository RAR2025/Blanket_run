import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../shared/errors.js';
import { allow, authenticate, csrf } from '../middleware/auth.js';
import { idempotency } from '../middleware/idempotency.js';
import { changePassword, forgotPassword, login, register, resetPassword, revoke, rotate } from './auth/auth.js';
import { get, id, now, put, query, record, scan, transact } from '../database/repository.js';
import { mainTable } from '../database/repository.js';
import { adjustLot, conditionEnum, createLot, reserveForLine, updateLot } from './inventory/service.js';
import { cancelRequest, reconcileRequest } from './requests/service.js';
import { audit } from '../services/audit.js';
import { markAllNotificationsRead, markNotificationRead, notifyUser } from '../services/notifications.js';
import type { Principal } from '../shared/types.js';
export const api=Router();
const wrap=(fn:(req:any,res:any)=>Promise<unknown>)=> (req:any,res:any,next:any)=>Promise.resolve(fn(req,res)).catch(next);
const send=(res:any,data:unknown,message='Operation successful',status=200)=>res.status(status).json({success:true,data,message,meta:{}});
api.post('/auth/register/entity-a',idempotency,wrap(async(req,res)=>{const s=z.object({name:z.string().min(2),email:z.string().email(),password:z.string().min(12),phone:z.string().optional(),orgName:z.string().min(2)}).parse(req.body);const result=await register({...s,orgType:'ENTITY_A'});return send(res,result.user,'Account created. You can sign in.',201);}));
api.post('/auth/register/entity-b',idempotency,wrap(async(req,res)=>{const s=z.object({name:z.string().min(2),email:z.string().email(),password:z.string().min(12),phone:z.string().optional(),orgName:z.string().min(2)}).parse(req.body);const result=await register({...s,orgType:'ENTITY_B'});return send(res,result.user,'Account created. You can sign in.',201);}));
api.post('/auth/register/volunteer',idempotency,wrap(async(req,res)=>{const s=z.object({name:z.string().min(2),email:z.string().email(),password:z.string().min(12),phone:z.string().optional()}).parse(req.body);const result=await register(s);return send(res,result.user,'Account created. You can sign in.',201);}));
api.post('/auth/forgot-password',wrap(async(req,res)=>{await forgotPassword(z.string().email().parse(req.body.email));return send(res,{accepted:true},'If the account exists, reset instructions have been sent');}));
api.post('/auth/reset-password',wrap(async(req,res)=>send(res,await resetPassword(z.string().min(20).parse(req.body.token),z.string().min(12).parse(req.body.password)),'Password reset')));
const setAuthCookies=(res:any,t:{access:string;refresh:string})=>{const secure=process.env.NODE_ENV==='production';res.cookie('access_token',t.access,{httpOnly:true,secure,sameSite:'lax',path:'/'});res.cookie('refresh_token',t.refresh,{httpOnly:true,secure,sameSite:'strict',path:'/api/v1/auth'});res.cookie('csrf_token',crypto.randomUUID(),{httpOnly:false,secure,sameSite:'lax',path:'/'});};
api.post('/auth/login',wrap(async(req,res)=>{const s=z.object({email:z.string().email(),password:z.string()}).parse(req.body);const t=await login(s.email,s.password);setAuthCookies(res,t);return send(res,{user:t.principal},'Signed in');}));
api.post('/auth/refresh',csrf,wrap(async(req,res)=>{const token=req.cookies?.refresh_token;if(!token)throw new AppError(401,'INVALID_REFRESH_TOKEN','Refresh cookie is missing');const t=await rotate(token);setAuthCookies(res,t);return send(res,{user:t.principal},'Session renewed');}));
api.post('/auth/logout',authenticate,csrf,wrap(async(req,res)=>{await revoke(req.principal!.userId);res.clearCookie('access_token');res.clearCookie('refresh_token',{path:'/api/v1/auth'});return send(res,{},'Signed out');}));
api.get('/auth/me',authenticate,wrap(async(req,res)=>{const u=await get<Record<string,unknown>>(`USER#${req.principal!.userId}`,'PROFILE');if(!u)throw new AppError(404,'NOT_FOUND','User not found');const organisationId=typeof u.organisationId==='string'?u.organisationId:undefined;const organisation=organisationId?await get<Record<string,unknown>>(`ORG#${organisationId}`,'PROFILE'):undefined;const user={userId:u.userId,...(organisationId?{organisationId}:{}),name:u.name,email:u.email,...(typeof u.phone==='string'?{phone:u.phone}:{}),role:u.role,isActive:u.isActive,...(organisation?.type?{organisationType:organisation.type}:{})};return send(res,user);}));

api.use(authenticate);
api.use(csrf);
api.post('/auth/change-password',wrap(async(req,res)=>send(res,await changePassword(req.principal!.userId,z.string().min(1).parse(req.body.currentPassword),z.string().min(12).parse(req.body.newPassword)),'Password changed')));
api.patch('/users/me',idempotency,wrap(async(req,res)=>{const p=req.principal!,s=z.object({name:z.string().min(2).optional(),phone:z.string().optional()}).strict().parse(req.body),user=await get<Record<string,unknown>>(`USER#${p.userId}`,'PROFILE');if(!user)throw new AppError(404,'NOT_FOUND','User not found');Object.assign(user,s,{updatedAt:now()});await put(user as never);return send(res,Object.fromEntries(Object.entries(user).filter(([key])=>key!=='passwordHash')),'Profile updated');}));
api.get('/organisations/:id',wrap(async(req,res)=>{const p=req.principal!;if(p.role!=='PLATFORM_ADMIN'&&p.organisationId!==req.params.id)throw new AppError(404,'NOT_FOUND','Organisation not found');const org=await get<Record<string,unknown>>(`ORG#${req.params.id}`,'PROFILE');if(!org)throw new AppError(404,'NOT_FOUND','Organisation not found');return send(res,org);}));
api.patch('/organisations/:id',allow('ORG_ADMIN'),idempotency,wrap(async(req,res)=>{const p=req.principal!;if(p.organisationId!==req.params.id)throw new AppError(404,'NOT_FOUND','Organisation not found');const s=z.object({name:z.string().min(2).optional(),phone:z.string().optional(),address:z.string().optional(),latitude:z.number().min(-90).max(90).optional(),longitude:z.number().min(-180).max(180).optional()}).strict().parse(req.body),org=await get<Record<string,unknown>>(`ORG#${req.params.id}`,'PROFILE');if(!org)throw new AppError(404,'NOT_FOUND','Organisation not found');Object.assign(org,s,{updatedAt:now()});await put(org as never);await audit(p.userId,'ORGANISATION_UPDATED','ORGANISATION',String(p.organisationId),s);return send(res,org,'Organisation updated');}));
api.post('/admin/users/:id/status',allow('PLATFORM_ADMIN'),idempotency,wrap(async(req,res)=>{const status=z.enum(['ACTIVE','SUSPENDED']).parse(req.body.status),user=await get<Record<string,unknown>>(`USER#${req.params.id}`,'PROFILE');if(!user)throw new AppError(404,'NOT_FOUND','User not found');user.isActive=status==='ACTIVE';user.updatedAt=now();await put(user as never);if(status==='SUSPENDED')await revoke(String(user.userId));await audit(req.principal!.userId,'USER_STATUS_CHANGED','USER',String(user.userId),{status});return send(res,{userId:user.userId,status},'User status updated');}));
api.post('/collection-points',allow('ORG_ADMIN','INVENTORY_MANAGER'),idempotency,wrap(async(req,res)=>{const p=req.principal!;if(p.organisationType!=='ENTITY_B'||!p.organisationId)throw new AppError(403,'FORBIDDEN','Provider organisation required');const s=z.object({name:z.string().min(2),address:z.string().min(3),latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180),operatingHours:z.record(z.string(),z.string()).optional()}).parse(req.body);const pointId=id();const item=record('COLLECTION_POINT',`POINT#${pointId}`,'PROFILE',{...s,pointId,organisationId:p.organisationId,status:'ACTIVE',g1pk:`ORGPOINTS#${p.organisationId}`,g1sk:pointId});await put(item);return send(res,item,'Collection point created',201);}));
api.get('/collection-points',wrap(async(req,res)=>{const p=req.principal!;if(!p.organisationId)throw new AppError(403,'FORBIDDEN','Organisation required');const q=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p',ExpressionAttributeValues:{':p':`ORGPOINTS#${p.organisationId}`},Limit:100});return send(res,q.Items??[]);}));
api.post('/inventory/lots',allow('ORG_ADMIN','INVENTORY_MANAGER'),idempotency,wrap(async(req,res)=>send(res,await createLot(req.principal!,req.body),'Inventory lot created',201)));
api.patch('/inventory/lots/:id',allow('ORG_ADMIN','INVENTORY_MANAGER'),idempotency,wrap(async(req,res)=>send(res,await updateLot(req.principal!,req.params.id,req.body),'Inventory lot updated')));
api.post('/inventory/lots/:id/adjust',allow('ORG_ADMIN','INVENTORY_MANAGER'),idempotency,wrap(async(req,res)=>send(res,await adjustLot(req.principal!,req.params.id,req.body),'Inventory lot adjusted')));
api.get('/inventory',allow('ORG_ADMIN','INVENTORY_MANAGER','PLATFORM_ADMIN'),wrap(async(req,res)=>{const p=req.principal!;const q=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p',ExpressionAttributeValues:{':p':`PROVIDER#${p.organisationId}`},Limit:100});return send(res,q.Items??[]);}));
api.post('/requests',allow('ORG_ADMIN','REQUEST_MANAGER'),idempotency,wrap(async(req,res)=>{const p=req.principal!;if(p.organisationType!=='ENTITY_A'||!p.organisationId)throw new AppError(403,'FORBIDDEN','Requesting organisation required');const s=z.object({destinationAddress:z.string().min(5),latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180),requiredDate:z.string().datetime(),urgency:z.enum(['LOW','MEDIUM','HIGH','CRITICAL']),notes:z.string().optional(),maxDistanceKm:z.number().positive().optional(),items:z.array(z.object({itemType:z.string().min(1),acceptableConditions:z.array(conditionEnum).min(1),unit:z.string().min(1),requestedQty:z.number().int().positive(),urgency:z.enum(['LOW','MEDIUM','HIGH','CRITICAL']).optional()})).min(1).max(95)}).parse(req.body);const requestId=id();const createdAt=now();const reqItem=record('REQUEST',`REQUEST#${requestId}`,'PROFILE',{requestId,requesterId:p.userId,organisationId:p.organisationId,...s,status:'PENDING',version:1,g1pk:`REQUESTORG#${p.organisationId}`,g1sk:`${createdAt}#${requestId}`,g2pk:'REQUESTS#ALL',g2sk:`${createdAt}#${requestId}`});const lines=s.items.map(item=>{const lineItemId=id();return record('REQUEST_LINE_ITEM',`LINE#${requestId}`,lineItemId,{...item,lineItemId,requestId,allocatedQty:0,inTransitQty:0,deliveredQty:0,outstandingQty:item.requestedQty,status:'OPEN',version:1,g1pk:`REQUESTLINES#${requestId}`,g1sk:lineItemId});});await transact([{Put:{TableName:mainTable,Item:reqItem,ConditionExpression:'attribute_not_exists(pk)'}},...lines.map(line=>({Put:{TableName:mainTable,Item:line,ConditionExpression:'attribute_not_exists(pk)'}}))]);const allocations=[];for(const line of lines)allocations.push(...await reserveForLine(line,reqItem,new Set(),{maxDistanceKm:s.maxDistanceKm}));const reconciled=await reconcileRequest(requestId);await audit(p.userId,'REQUEST_CREATED','REQUEST',requestId,{itemCount:lines.length});await notifyUser(p.userId,{title:'Request created',body:`Request ${requestId} created with ${allocations.length} allocation(s).`,type:'REQUEST_CREATED',resourceId:requestId});return send(res,{request:reconciled?.request??reqItem,items:reconciled?.items??lines,allocations},'Request created',201);}));
api.get('/requests',allow('ORG_ADMIN','REQUEST_MANAGER','PLATFORM_ADMIN','DELIVERY_COORDINATOR'),wrap(async(req,res)=>{
  const p=req.principal!;
  if(p.role==='PLATFORM_ADMIN'||p.role==='DELIVERY_COORDINATOR'){
    const g=await query({IndexName:'gsi2',KeyConditionExpression:'g2pk = :p',ExpressionAttributeValues:{':p':'REQUESTS#ALL'},Limit:100,ScanIndexForward:false});
    if((g.Items??[]).length>0)return send(res,g.Items??[]);
    const s=await scan({FilterExpression:'#e = :req',ExpressionAttributeNames:{'#e':'entity'},ExpressionAttributeValues:{':req':'REQUEST'},Limit:100});
    return send(res,s.Items??[]);
  }
  const q=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p',ExpressionAttributeValues:{':p':`REQUESTORG#${p.organisationId}`},Limit:100});
  return send(res,q.Items??[]);
}));
api.get('/requests/:id',wrap(async(req,res)=>{const reqItem=await get<Record<string,unknown>>(`REQUEST#${req.params.id}`,'PROFILE');if(!reqItem)throw new AppError(404,'NOT_FOUND','Request not found');const p=req.principal!;if(p.role!=='PLATFORM_ADMIN'&&p.role!=='DELIVERY_COORDINATOR'&&reqItem.organisationId!==p.organisationId)throw new AppError(403,'FORBIDDEN','Request belongs to another organisation');const [li,al]=await Promise.all([query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p',ExpressionAttributeValues:{':p':`REQUESTLINES#${req.params.id}`}}),query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p',ExpressionAttributeValues:{':p':`REQUEST#${req.params.id}`}})]);return send(res,{request:reqItem,items:li.Items??[],allocations:al.Items??[]});}));
api.get('/allocations',wrap(async(req,res)=>{const p=req.principal!;const q=await query({IndexName:'gsi2',KeyConditionExpression:'g2pk = :p',ExpressionAttributeValues:{':p':`PROVIDER#${p.organisationId}#TEMPORARILY_RESERVED`},Limit:100});return send(res,q.Items??[]);}));
api.post('/allocations/:id/accept',allow('ORG_ADMIN','INVENTORY_MANAGER'),idempotency,wrap(async(req,res)=>{const a=await get<Record<string,unknown>>(`ALLOCATION#${req.params.id}`,'PROFILE');if(!a||a.providerId!==req.principal!.organisationId)throw new AppError(404,'NOT_FOUND','Allocation not found');if(a.state!=='TEMPORARILY_RESERVED'||Date.parse(String(a.reservationExpiresAt))<=Date.now())throw new AppError(409,'RESERVATION_EXPIRED','Allocation is no longer available for acceptance');const version=Number(a.version);a.state='ACCEPTED';a.acceptedAt=now();a.version=version+1;a.updatedAt=now();try{await put(a as never,'#s = :reserved AND #v = :v AND reservationExpiresAt > :now',{ '#s':'state','#v':'version'},{':reserved':'TEMPORARILY_RESERVED',':v':version,':now':now()});}catch{throw new AppError(409,'RESERVATION_EXPIRED','Allocation has expired or changed');}return send(res,a,'Allocation accepted');}));
api.post('/allocations/:id/reject',allow('ORG_ADMIN','INVENTORY_MANAGER'),idempotency,wrap(async(req,res)=>{
  const reason=z.string().min(2).parse(req.body.reason);
  const a=await get<Record<string,unknown>>(`ALLOCATION#${req.params.id}`,'PROFILE');
  if(!a||a.providerId!==req.principal!.organisationId)throw new AppError(404,'NOT_FOUND','Allocation not found');
  if(!['TEMPORARILY_RESERVED','ACCEPTED'].includes(String(a.state)))throw new AppError(409,'INVALID_STATE','Allocation cannot be rejected in this state');
  const lot=await get<Record<string,unknown>>(`LOT#${a.lotId}`,'PROFILE');
  if(!lot)throw new AppError(409,'INVENTORY_MISSING','Allocation inventory is missing');
  const rejected={...a,state:'REJECTED',rejectionReason:reason,version:Number(a.version)+1,updatedAt:now()};
  try{
    await transact([
      {Put:{TableName:mainTable,Item:{...lot,reservedQty:Number(lot.reservedQty)-Number(a.allocatedQty),availableQty:Number(lot.availableQty)+Number(a.allocatedQty),version:Number(lot.version)+1,updatedAt:now()},ConditionExpression:'#v = :v AND reservedQty >= :q',ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':lot.version,':q':a.allocatedQty}}},
      {Put:{TableName:mainTable,Item:rejected,ConditionExpression:'#s IN (:reserved, :accepted) AND #v = :v',ExpressionAttributeNames:{'#s':'state','#v':'version'},ExpressionAttributeValues:{':reserved':'TEMPORARILY_RESERVED',':accepted':'ACCEPTED',':v':a.version}}},
      {Put:{TableName:mainTable,Item:record('MOVEMENT',`MOVEMENT#LOT#${a.lotId}`,`${now()}#${id()}`,{lotId:a.lotId,type:'REJECTED_RELEASE',quantity:a.allocatedQty,allocationId:a.allocationId,actorId:req.principal!.userId}),ConditionExpression:'attribute_not_exists(pk)'}},
      {Put:{TableName:mainTable,Item:record('REALLOCATION_JOB',`REALLOCATE#${a.requestId}`,`JOB#${id()}`,{requestId:a.requestId,excludedLotIds:[a.lotId],attempts:0,status:'PENDING',g1pk:'REALLOCATION#PENDING',g1sk:String(Date.now()).padStart(16,'0'),createdAt:now()}),ConditionExpression:'attribute_not_exists(pk)'}}
    ]);
  }catch{
    throw new AppError(409,'INVALID_STATE','Allocation or inventory changed before rejection');
  }
  await reconcileRequest(String(a.requestId));
  await audit(req.principal!.userId,'ALLOCATION_REJECTED','ALLOCATION',String(a.allocationId),{reason});
  return send(res,rejected,'Allocation rejected');
}));
api.post('/allocations/:id/schedule-dispatch',allow('ORG_ADMIN','INVENTORY_MANAGER'),idempotency,wrap(async(req,res)=>{const a=await get<Record<string,unknown>>(`ALLOCATION#${req.params.id}`,'PROFILE');if(!a||a.providerId!==req.principal!.organisationId)throw new AppError(404,'NOT_FOUND','Allocation not found');if(a.state!=='ACCEPTED')throw new AppError(409,'INVALID_STATE','Only accepted allocations can be scheduled');const version=Number(a.version),scheduledAt=z.string().datetime().parse(req.body.scheduledAt);a.state='DISPATCH_SCHEDULED';a.dispatchDateTime=scheduledAt;a.version=version+1;a.updatedAt=now();const taskId=id();const task=record('PICKUP_TASK',`TASK#${taskId}`,'PROFILE',{taskId,allocationId:a.allocationId,volunteerId:null,pickupLocation:a.collectionPointId,deliveryLocation:a.requestId,scheduledAt,state:'AVAILABLE',version:1,g1pk:`ALLOCATIONTASK#${a.allocationId}`,g1sk:taskId,g2pk:'TASKS#AVAILABLE',g2sk:scheduledAt});try{await transact([{Put:{TableName:mainTable,Item:a,ConditionExpression:'#s = :accepted AND #v = :v',ExpressionAttributeNames:{'#s':'state','#v':'version'},ExpressionAttributeValues:{':accepted':'ACCEPTED',':v':version}}},{Put:{TableName:mainTable,Item:task,ConditionExpression:'attribute_not_exists(pk)'}}]);}catch{throw new AppError(409,'INVALID_STATE','Allocation changed before dispatch scheduling');}return send(res,{allocation:a,task},'Dispatch scheduled',201);}));
const presentTask=async(task:Record<string,unknown>,includeAllocation=false)=>{
  const [point,request,allocation]=await Promise.all([
    get<Record<string,unknown>>(`POINT#${String(task.pickupLocation)}`,'PROFILE'),
    get<Record<string,unknown>>(`REQUEST#${String(task.deliveryLocation)}`,'PROFILE'),
    includeAllocation?get<Record<string,unknown>>(`ALLOCATION#${String(task.allocationId)}`,'PROFILE'):Promise.resolve(undefined)
  ]);
  const line=allocation?await get<Record<string,unknown>>(`LINE#${String(allocation.requestId)}`,String(allocation.lineItemId)):undefined;
  return {...task,pickupLocation:String(point?.address??task.pickupLocation),deliveryLocation:String(request?.destinationAddress??task.deliveryLocation),...(allocation?{allocationState:allocation.state,itemType:line?.itemType,quantity:allocation.allocatedQty}: {})};
};
api.get('/pickup-tasks/available',allow('VOLUNTEER'),wrap(async(_req,res)=>{const q=await query({IndexName:'gsi2',KeyConditionExpression:'g2pk = :p',ExpressionAttributeValues:{':p':'TASKS#AVAILABLE'},Limit:100});return send(res,await Promise.all((q.Items??[]).map(t=>presentTask(t as Record<string,unknown>,true))));}));
api.get('/pickup-tasks/mine',allow('VOLUNTEER'),wrap(async(req,res)=>{const q=await query({IndexName:'gsi2',KeyConditionExpression:'g2pk = :p',ExpressionAttributeValues:{':p':`VOLUNTEERTASKS#${req.principal!.userId}`},Limit:100,ScanIndexForward:false});return send(res,await Promise.all((q.Items??[]).map(t=>presentTask(t as Record<string,unknown>,true))));}));
api.post('/pickup-tasks/:id/claim',allow('VOLUNTEER'),idempotency,wrap(async(req,res)=>{const task=await get<Record<string,unknown>>(`TASK#${req.params.id}`,'PROFILE');if(!task||task.state!=='AVAILABLE')throw new AppError(409,'TASK_UNAVAILABLE','Pickup task is no longer available');const claimed={...task,state:'CLAIMED',volunteerId:req.principal!.userId,claimedAt:now(),version:Number(task.version)+1,g2pk:`VOLUNTEERTASKS#${req.principal!.userId}`,g2sk:String(task.scheduledAt)};try{await put(claimed as never,'#s = :avail',{ '#s':'state'},{':avail':'AVAILABLE'});}catch{throw new AppError(409,'TASK_UNAVAILABLE','Pickup task was claimed by another volunteer');}return send(res,claimed,'Task claimed');}));
api.post('/pickup-tasks/:id/pickup',allow('VOLUNTEER'),idempotency,wrap(async(req,res)=>{const t=await get<Record<string,unknown>>(`TASK#${req.params.id}`,'PROFILE');if(!t||t.volunteerId!==req.principal!.userId)throw new AppError(404,'NOT_FOUND','Assigned task not found');if(t.state!=='CLAIMED')throw new AppError(409,'INVALID_STATE','Task must be claimed before pickup');const a=await get<Record<string,unknown>>(`ALLOCATION#${t.allocationId}`,'PROFILE');if(!a||a.state!=='DISPATCH_SCHEDULED')throw new AppError(409,'INVALID_STATE','Allocation is not scheduled');const lot=await get<Record<string,unknown>>(`LOT#${a.lotId}`,'PROFILE');if(!lot)throw new AppError(409,'INVENTORY_MISSING','Inventory lot not found');const task={...t,state:'PICKED_UP',pickedUpAt:now(),version:Number(t.version)+1};const allocation={...a,state:'IN_TRANSIT',dispatchedAt:now(),version:Number(a.version)+1};const updatedLot={...lot,reservedQty:Number(lot.reservedQty)-Number(a.allocatedQty),inTransitQty:Number(lot.inTransitQty)+Number(a.allocatedQty),version:Number(lot.version)+1};await transact([{Put:{TableName:mainTable,Item:task,ConditionExpression:'#s = :claimed AND #v = :v',ExpressionAttributeNames:{'#s':'state','#v':'version'},ExpressionAttributeValues:{':claimed':'CLAIMED',':v':t.version}}},{Put:{TableName:mainTable,Item:allocation,ConditionExpression:'#s = :scheduled AND #v = :v',ExpressionAttributeNames:{'#s':'state','#v':'version'},ExpressionAttributeValues:{':scheduled':'DISPATCH_SCHEDULED',':v':a.version}}},{Put:{TableName:mainTable,Item:updatedLot,ConditionExpression:'#v = :v AND reservedQty >= :q',ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':lot.version,':q':a.allocatedQty}}}]);await reconcileRequest(String(a.requestId));return send(res,{task,allocation},'Pickup confirmed');}));
api.post('/deliveries/:allocationId/submit',allow('VOLUNTEER'),idempotency,wrap(async(req,res)=>{
  const body=z.object({quantity:z.number().int().nonnegative(),notes:z.string().optional()}).parse(req.body);
  const a=await get<Record<string,unknown>>(`ALLOCATION#${req.params.allocationId}`,'PROFILE');
  if(!a)throw new AppError(404,'NOT_FOUND','Allocation not found');
  const tResult=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p',ExpressionAttributeValues:{':p':`ALLOCATIONTASK#${a.allocationId}`},Limit:1});
  const task=tResult.Items?.[0];
  if(task?.volunteerId!==req.principal!.userId)throw new AppError(403,'FORBIDDEN','This delivery is assigned to another volunteer');
  if(['AWAITING_CONFIRMATION','PARTIALLY_DELIVERED'].includes(String(a.state))&&!a.confirmedAt&&Number(a.reportedDeliveredQty)===body.quantity){
    return send(res,a,'Delivery submitted for recipient confirmation');
  }
  if(a.state!=='IN_TRANSIT')throw new AppError(409,'INVALID_STATE','Allocation is not in transit');
  if(body.quantity>Number(a.allocatedQty))throw new AppError(400,'INVALID_QUANTITY','Delivered quantity exceeds allocation');
  const nextState=body.quantity===Number(a.allocatedQty)?'AWAITING_CONFIRMATION':'PARTIALLY_DELIVERED';
  const updated={...a,state:nextState,reportedDeliveredQty:body.quantity,deliveryNotes:String(body.notes??''),version:Number(a.version)+1,updatedAt:now()};
  try{
    await transact([
      {Put:{TableName:mainTable,Item:updated,ConditionExpression:'#s = :inTransit AND #v = :v',ExpressionAttributeNames:{'#s':'state','#v':'version'},ExpressionAttributeValues:{':inTransit':'IN_TRANSIT',':v':a.version}}},
      {Put:{TableName:mainTable,Item:record('DELIVERY_UPDATE',`DELIVERY#${a.allocationId}`,`${now()}#${id()}`,{allocationId:a.allocationId,quantity:body.quantity,state:nextState,actorId:req.principal!.userId,notes:body.notes}),ConditionExpression:'attribute_not_exists(pk)'}},
      {Put:{TableName:mainTable,Item:record('AUDIT',`AUDIT#ALLOCATION#${a.allocationId}`,`${now()}#${id()}`,{actorId:req.principal!.userId,action:'DELIVERY_SUBMITTED',resourceType:'ALLOCATION',resourceId:a.allocationId,details:{quantity:body.quantity,state:nextState}}),ConditionExpression:'attribute_not_exists(pk)'}}
    ]);
  }catch{
    throw new AppError(409,'INVALID_STATE','Allocation state changed before delivery submission');
  }
  await reconcileRequest(String(a.requestId));
  return send(res,updated,'Delivery submitted for recipient confirmation');
}));
api.post('/deliveries/:allocationId/confirm',allow('ORG_ADMIN','REQUEST_MANAGER','PLATFORM_ADMIN','DELIVERY_COORDINATOR'),idempotency,wrap(async(req,res)=>{
  const received=z.number().int().nonnegative().parse(req.body.quantity);
  const a=await get<Record<string,unknown>>(`ALLOCATION#${req.params.allocationId}`,'PROFILE');
  if(!a||(a.requesterOrganisationId!==req.principal!.organisationId&&req.principal!.role!=='PLATFORM_ADMIN'))throw new AppError(404,'NOT_FOUND','Delivery not found');
  if(a.confirmedAt&&Number(a.deliveredQty)===received)return send(res,a,'Delivery confirmed');
  if(!['AWAITING_CONFIRMATION','PARTIALLY_DELIVERED'].includes(String(a.state))||a.confirmedAt)throw new AppError(409,'INVALID_STATE','Delivery is not awaiting confirmation');
  const lot=await get<Record<string,unknown>>(`LOT#${a.lotId}`,'PROFILE');
  if(!lot)throw new AppError(409,'INVENTORY_MISSING','Inventory lot not found');
  if(received>Number(a.allocatedQty))throw new AppError(400,'INVALID_QUANTITY','Received quantity exceeds allocation');
  const inTransit=Number(lot.inTransitQty),total=Number(lot.totalQty),missing=Number(a.allocatedQty)-received;
  const newLot={...lot,totalQty:total-received,unavailableQty:Number(lot.unavailableQty)+missing,inTransitQty:inTransit-Number(a.allocatedQty),availableQty:Number(lot.availableQty),version:Number(lot.version)+1,updatedAt:now()};
  const confirmed={...a,state:received===Number(a.allocatedQty)?'DELIVERED':'PARTIALLY_DELIVERED',deliveredQty:received,confirmedAt:now(),version:Number(a.version)+1,updatedAt:now()};
  const tResult=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p',ExpressionAttributeValues:{':p':`ALLOCATIONTASK#${a.allocationId}`},Limit:1});
  const task=tResult.Items?.[0];
  const txItems: NonNullable<Parameters<typeof transact>[0]>=[
    {Put:{TableName:mainTable,Item:newLot,ConditionExpression:'#v = :v AND inTransitQty >= :q',ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':lot.version,':q':a.allocatedQty}}},
    {Put:{TableName:mainTable,Item:confirmed,ConditionExpression:'#s IN (:awaiting, :partial) AND #v = :v',ExpressionAttributeNames:{'#s':'state','#v':'version'},ExpressionAttributeValues:{':awaiting':'AWAITING_CONFIRMATION',':partial':'PARTIALLY_DELIVERED',':v':a.version}}},
    {Put:{TableName:mainTable,Item:record('MOVEMENT',`MOVEMENT#LOT#${a.lotId}`,`${now()}#${id()}`,{lotId:a.lotId,type:'DELIVERY_CONFIRMED',quantity:received,allocationId:a.allocationId,actorId:req.principal!.userId}),ConditionExpression:'attribute_not_exists(pk)'}},
    {Put:{TableName:mainTable,Item:record('AUDIT',`AUDIT#ALLOCATION#${a.allocationId}`,`${now()}#${id()}`,{actorId:req.principal!.userId,action:'DELIVERY_CONFIRMED',resourceType:'ALLOCATION',resourceId:a.allocationId,details:{received,missing}}),ConditionExpression:'attribute_not_exists(pk)'}}
  ];
  if(task&&task.state!=='COMPLETED'){
    txItems.push({Put:{TableName:mainTable,Item:{...task,state:'COMPLETED',completedAt:now(),version:Number(task.version)+1,updatedAt:now()},ConditionExpression:'#v = :tv',ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':tv':task.version}}});
  }
  try{
    await transact(txItems);
  }catch{
    throw new AppError(409,'INVALID_STATE','Delivery or inventory state changed before confirmation');
  }
  await reconcileRequest(String(a.requestId));
  await notifyUser(req.principal!.userId,{title:'Delivery confirmed',body:`Delivery for allocation ${a.allocationId} confirmed (${received} received).`,type:'DELIVERY_CONFIRMED',resourceId:String(a.requestId)});
  return send(res,confirmed,'Delivery confirmed');
}));
api.post('/allocations/:id/return-confirm',allow('ORG_ADMIN','INVENTORY_MANAGER','PLATFORM_ADMIN'),idempotency,wrap(async(req,res)=>{
  const body=z.object({condition:z.enum(['GOOD','DAMAGED']).default('GOOD')}).parse(req.body??{});
  const a=await get<Record<string,unknown>>(`ALLOCATION#${req.params.id}`,'PROFILE');
  if(!a||(req.principal!.role!=='PLATFORM_ADMIN'&&a.providerId!==req.principal!.organisationId))throw new AppError(404,'NOT_FOUND','Allocation not found');
  if(a.state!=='RETURN_PENDING')throw new AppError(409,'INVALID_STATE','Allocation is not pending return');
  const lot=await get<Record<string,unknown>>(`LOT#${a.lotId}`,'PROFILE');
  if(!lot)throw new AppError(409,'INVENTORY_MISSING','Inventory lot not found');
  const qty=Number(a.allocatedQty);
  const nextLot={
    ...lot,
    inTransitQty:Number(lot.inTransitQty)-qty,
    ...(body.condition==='GOOD'?{availableQty:Number(lot.availableQty)+qty}:{unavailableQty:Number(lot.unavailableQty)+qty}),
    version:Number(lot.version)+1,
    updatedAt:now()
  };
  const returned={...a,state:'RETURNED',returnedAt:now(),returnCondition:body.condition,version:Number(a.version)+1,updatedAt:now()};
  await transact([
    {Put:{TableName:mainTable,Item:nextLot,ConditionExpression:'#v = :v AND inTransitQty >= :q',ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':lot.version,':q':qty}}},
    {Put:{TableName:mainTable,Item:returned,ConditionExpression:'#s = :rp AND #v = :av',ExpressionAttributeNames:{'#s':'state','#v':'version'},ExpressionAttributeValues:{':rp':'RETURN_PENDING',':av':a.version}}},
    {Put:{TableName:mainTable,Item:record('MOVEMENT',`MOVEMENT#LOT#${a.lotId}`,`${now()}#${id()}`,{lotId:a.lotId,type:'RETURN_CONFIRMED',quantity:qty,condition:body.condition,allocationId:a.allocationId,actorId:req.principal!.userId}),ConditionExpression:'attribute_not_exists(pk)'}},
    {Put:{TableName:mainTable,Item:record('AUDIT',`AUDIT#ALLOCATION#${a.allocationId}`,`${now()}#${id()}`,{actorId:req.principal!.userId,action:'RETURN_CONFIRMED',resourceType:'ALLOCATION',resourceId:a.allocationId,details:{condition:body.condition,quantity:qty}}),ConditionExpression:'attribute_not_exists(pk)'}}
  ]);
  return send(res,returned,'Return confirmed');
}));
api.get('/notifications',wrap(async(req,res)=>{const q=await query({IndexName:'gsi2',KeyConditionExpression:'g2pk = :u',ExpressionAttributeValues:{':u':`NOTIFICATIONS#${req.principal!.userId}`},Limit:100,ScanIndexForward:false});return send(res,q.Items??[]);}));
api.patch('/notifications/:id/read',wrap(async(req,res)=>{const updated=await markNotificationRead(req.principal!.userId,req.params.id);if(!updated)throw new AppError(404,'NOT_FOUND','Notification not found');return send(res,updated,'Notification marked as read');}));
api.post('/notifications/read-all',wrap(async(req,res)=>send(res,{updated:await markAllNotificationsRead(req.principal!.userId)},'Notifications marked as read')));
api.get('/admin/outbox/failed',allow('PLATFORM_ADMIN'),wrap(async(_req,res)=>{const q=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p',ExpressionAttributeValues:{':p':'OUTBOX#FAILED'},Limit:100});return send(res,q.Items??[]);}));
api.post('/admin/outbox/:eventId/retry',allow('PLATFORM_ADMIN'),idempotency,wrap(async(req,res)=>{const item=await get<Record<string,unknown>>(`OUTBOX#${req.params.eventId}`,'EVENT');if(!item)throw new AppError(404,'NOT_FOUND','Outbox event not found');const retried={...item,status:'PENDING',attempts:0,nextAttemptAt:Date.now(),g1pk:'OUTBOX#PENDING',g1sk:String(Date.now()).padStart(16,'0'),updatedAt:now()};await put(retried as never);await audit(req.principal!.userId,'OUTBOX_RETRIED','OUTBOX',req.params.eventId);return send(res,retried,'Outbox event queued for retry');}));
async function assertAuditAccess(p:Principal,resourceType:string,resourceId:string){
  if(p.role==='PLATFORM_ADMIN')return;
  if(p.role==='DELIVERY_COORDINATOR'){
    if(['REQUEST','ALLOCATION','PICKUP_TASK'].includes(resourceType))return;
    if(resourceType==='ORGANISATION'&&resourceId===p.organisationId)return;
    if(resourceType==='USER'&&resourceId===p.userId)return;
    throw new AppError(403,'FORBIDDEN','Coordinators cannot access audit logs for this resource type');
  }
  if(!p.organisationId)throw new AppError(403,'FORBIDDEN','Organisation membership required');
  if(resourceType==='ORGANISATION'){
    if(resourceId!==p.organisationId)throw new AppError(403,'FORBIDDEN','Cross-organisation audit access denied');
    return;
  }
  if(resourceType==='USER'){
    const u=await get<Record<string,unknown>>(`USER#${resourceId}`,'PROFILE');
    if(!u||u.organisationId!==p.organisationId)throw new AppError(403,'FORBIDDEN','Cross-organisation audit access denied');
    return;
  }
  if(resourceType==='REQUEST'){
    const r=await get<Record<string,unknown>>(`REQUEST#${resourceId}`,'PROFILE');
    if(!r||r.organisationId!==p.organisationId)throw new AppError(403,'FORBIDDEN','Cross-organisation audit access denied');
    return;
  }
  if(resourceType==='INVENTORY_LOT'){
    const l=await get<Record<string,unknown>>(`LOT#${resourceId}`,'PROFILE');
    if(!l||l.organisationId!==p.organisationId)throw new AppError(403,'FORBIDDEN','Cross-organisation audit access denied');
    return;
  }
  if(resourceType==='COLLECTION_POINT'){
    const pt=await get<Record<string,unknown>>(`POINT#${resourceId}`,'PROFILE');
    if(!pt||pt.organisationId!==p.organisationId)throw new AppError(403,'FORBIDDEN','Cross-organisation audit access denied');
    return;
  }
  if(resourceType==='ALLOCATION'){
    const a=await get<Record<string,unknown>>(`ALLOCATION#${resourceId}`,'PROFILE');
    if(!a||(a.providerId!==p.organisationId&&a.requesterOrganisationId!==p.organisationId))throw new AppError(403,'FORBIDDEN','Cross-organisation audit access denied');
    return;
  }
  throw new AppError(403,'FORBIDDEN','Audit access denied for this resource type');
}
api.get('/audit/:resourceType/:resourceId',allow('ORG_ADMIN','PLATFORM_ADMIN','DELIVERY_COORDINATOR'),wrap(async(req,res)=>{await assertAuditAccess(req.principal!,req.params.resourceType,req.params.resourceId);const q=await query({KeyConditionExpression:'pk = :p',ExpressionAttributeValues:{':p':`AUDIT#${req.params.resourceType}#${req.params.resourceId}`},Limit:100});return send(res,q.Items??[]);}));
api.get('/dashboard',wrap(async(req,res)=>{
  const p=req.principal!;
  if(p.organisationType==='ENTITY_B'){
    const [q,allocQ]=await Promise.all([
      query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p',ExpressionAttributeValues:{':p':`PROVIDER#${p.organisationId}`},Limit:200}),
      query({IndexName:'gsi2',KeyConditionExpression:'g2pk = :p',ExpressionAttributeValues:{':p':`PROVIDER#${p.organisationId}#TEMPORARILY_RESERVED`},Limit:100})
    ]);
    const lots=q.Items??[];
    return send(res,{inventory:{byUnit:lots.reduce((acc:Record<string,Record<string,number>>,x)=>{const k=String(x.itemType)+' / '+String(x.unit);acc[k]??={total:0,available:0,reserved:0,inTransit:0,unavailable:0};for(const key of ['totalQty','availableQty','reservedQty','inTransitQty','unavailableQty'])acc[k][key.replace('Qty','').toLowerCase()]=(acc[k][key.replace('Qty','').toLowerCase()]??0)+Number(x[key]??0);return acc;},{}),lots:lots.length},pendingAllocations:(allocQ.Items??[]).length});
  }
  if(p.organisationType==='ENTITY_A'&&p.organisationId){
    const q=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :p',ExpressionAttributeValues:{':p':`REQUESTORG#${p.organisationId}`},Limit:200});
    const requests=q.Items??[];
    const byStatus=requests.reduce((acc:Record<string,number>,r)=>{const s=String(r.status??'PENDING');acc[s]=(acc[s]??0)+1;return acc;},{});
    return send(res,{organisationId:p.organisationId,requests:{total:requests.length,byStatus}});
  }
  if(p.role==='VOLUNTEER'){
    const [avail,mine]=await Promise.all([
      query({IndexName:'gsi2',KeyConditionExpression:'g2pk = :p',ExpressionAttributeValues:{':p':'TASKS#AVAILABLE'},Limit:100}),
      query({IndexName:'gsi2',KeyConditionExpression:'g2pk = :p',ExpressionAttributeValues:{':p':`VOLUNTEERTASKS#${p.userId}`},Limit:100})
    ]);
    const myItems=mine.Items??[];
    return send(res,{tasks:{available:(avail.Items??[]).length,mine:myItems.length,completed:myItems.filter(t=>t.state==='COMPLETED').length}});
  }
  const [reqQ,taskQ]=await Promise.all([
    query({IndexName:'gsi2',KeyConditionExpression:'g2pk = :p',ExpressionAttributeValues:{':p':'REQUESTS#ALL'},Limit:200}),
    query({IndexName:'gsi2',KeyConditionExpression:'g2pk = :p',ExpressionAttributeValues:{':p':'TASKS#AVAILABLE'},Limit:100})
  ]);
  const allReqs=reqQ.Items??[];
  const byStatus=allReqs.reduce((acc:Record<string,number>,r)=>{const s=String(r.status??'PENDING');acc[s]=(acc[s]??0)+1;return acc;},{});
  return send(res,{requests:{total:allReqs.length,byStatus},availableTasks:(taskQ.Items??[]).length});
}));
api.post('/requests/:id/cancel',allow('ORG_ADMIN','REQUEST_MANAGER'),idempotency,wrap(async(req,res)=>send(res,await cancelRequest(req.params.id,req.principal!),'Request cancelled')));
api.get('/health',(_req,res)=>send(res,{status:'ok'}));
