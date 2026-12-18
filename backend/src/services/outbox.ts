import { id, put, record } from '../database/repository.js';
export async function enqueue(kind:string,to:string,payload:Record<string,unknown>) {
  const eventId=id(); await put(record('OUTBOX',`OUTBOX#${eventId}`,'EVENT',{eventId,kind,to,payload,status:'PENDING',attempts:0,nextAttemptAt:Date.now(),g1pk:'OUTBOX#PENDING',g1sk:String(Date.now()).padStart(16,'0')}));
}
