import { id, record, put } from '../database/repository.js';
export async function audit(actorId:string, action:string, resourceType:string, resourceId:string, details:Record<string,unknown>={}) {
  await put(record('AUDIT',`AUDIT#${resourceType}#${resourceId}`,`${new Date().toISOString()}#${id()}`,{actorId,action,resourceType,resourceId,details}));
}
