import { AppError } from '../../shared/errors.js';
import { get, id, now, put, query, record, transact } from '../../database/repository.js';
import { mainTable } from '../../database/repository.js';
import { audit } from '../../services/audit.js';
import type { Principal } from '../../shared/types.js';
export function assertInventory(x:{totalQty:number;reservedQty:number;inTransitQty:number;unavailableQty:number;availableQty:number}) {
  for(const n of [x.totalQty,x.reservedQty,x.inTransitQty,x.unavailableQty,x.availableQty]) if(!Number.isInteger(n)||n<0) throw new AppError(400,'INVALID_QUANTITY','Inventory quantities must be non-negative integers');
  if(x.availableQty!==x.totalQty-x.reservedQty-x.inTransitQty-x.unavailableQty) throw new AppError(409,'INVENTORY_INVARIANT','Inventory quantity invariant failed');
}
export async function createLot(p:Principal,input:Record<string,unknown>) {
  if(!p.organisationId||p.organisationType!=='ENTITY_B') throw new AppError(403,'FORBIDDEN','Only provider organisation members may manage inventory');
  const qty=Number(input.totalQty); if(!Number.isInteger(qty)||qty<0) throw new AppError(400,'INVALID_QUANTITY','totalQty must be a non-negative integer');
  const lotId=id(), pointId=String(input.collectionPointId); const point=await get<Record<string,unknown>>(`POINT#${pointId}`,'PROFILE');
  if(!point||point.organisationId!==p.organisationId||point.status!=='ACTIVE') throw new AppError(404,'COLLECTION_POINT_NOT_FOUND','Active collection point not found');
  const lot=record('INVENTORY_LOT',`LOT#${lotId}`,'PROFILE',{lotId,organisationId:p.organisationId,collectionPointId:pointId,itemType:input.itemType,category:input.category,condition:input.condition,unit:input.unit,totalQty:qty,reservedQty:0,inTransitQty:0,unavailableQty:0,availableQty:qty,lastVerifiedAt:now(),version:1,status:'ACTIVE',g1pk:`PROVIDER#${p.organisationId}`,g1sk:`LOT#${lotId}`,g2pk:`STOCK#${input.itemType}#${input.unit}`,g2sk:`${input.condition}#${p.organisationId}#${lotId}`,pointLatitude:point.latitude,pointLongitude:point.longitude});
  await put(lot); await put(record('MOVEMENT',`MOVEMENT#LOT#${lotId}`,`${now()}#${id()}`,{lotId,type:'STOCK_ADDED',quantity:qty,actorId:p.userId,balance:qty})); await audit(p.userId,'INVENTORY_CREATED','INVENTORY_LOT',lotId,{quantity:qty});
  return lot;
}
export async function reserveForLine(line:Record<string,unknown>, request:Record<string,unknown>, excluded:Set<string>=new Set()) {
  const wanted=Number(line.outstandingQty); if(wanted<=0) return [];
  const result=await query({IndexName:'gsi2',KeyConditionExpression:'g2pk = :stock',ExpressionAttributeValues:{':stock':`STOCK#${line.itemType}#${line.unit}`}});
  const candidates=(result.Items??[]).filter(x=>x.entity==='INVENTORY_LOT'&&x.status==='ACTIVE'&&Number(x.availableQty)>0&&Array.isArray(line.acceptableConditions)&&(line.acceptableConditions as unknown[]).includes(x.condition)&&!excluded.has(String(x.organisationId)));
  const enriched: Array<Record<string,unknown>|undefined> = await Promise.all(candidates.map(async lot=>{const org=await get<Record<string,unknown>>(`ORG#${lot.organisationId}`,'PROFILE');return org?.status==='ACTIVE'?{...lot,providerEmail:org.email}:undefined;}));
  const activeCandidates=enriched.filter((x)=>x!==undefined) as Record<string,unknown>[];
  const ranked: Array<Record<string,unknown> & {distanceKm:number}> = activeCandidates.map((x):Record<string,unknown> & {distanceKm:number}=>Object.assign({},x,{distanceKm:distance(Number(request.latitude),Number(request.longitude),Number(x.pointLatitude),Number(x.pointLongitude))})).sort((a,b)=>a.distanceKm-b.distanceKm||String(a.organisationId).localeCompare(String(b.organisationId))||String(a.lotId).localeCompare(String(b.lotId)));
  let remaining=wanted; const allocations=[];
  for(const lot of ranked){if(remaining<=0)break; const qty=Math.min(remaining,Number(lot.availableQty)); const allocationId=id(); const expires=Date.now()+Number(process.env.RESERVATION_TTL_MINUTES??30)*60000; const allocation=record('ALLOCATION',`ALLOCATION#${allocationId}`,'PROFILE',{allocationId,requestId:request.requestId,lineItemId:line.lineItemId,requesterOrganisationId:request.organisationId,providerId:lot.organisationId,lotId:lot.lotId,collectionPointId:lot.collectionPointId,allocatedQty:qty,deliveredQty:0,distanceKm:lot.distanceKm,allocationReason:`Matched ${line.itemType} in ${String(lot.condition).toLowerCase()} condition; ${qty} ${line.unit} assigned from ${Math.round(lot.distanceKm*10)/10} km away. Selected as nearest eligible source for ${request.urgency} request due ${request.requiredDate}.`,state:'TEMPORARILY_RESERVED',reservationExpiresAt:new Date(expires).toISOString(),expiresEpoch:Math.floor(expires/1000),version:1,g1pk:`REQUEST#${request.requestId}`,g1sk:`ALLOCATION#${allocationId}`,g2pk:`PROVIDER#${lot.organisationId}#TEMPORARILY_RESERVED`,g2sk:`${allocationId}`});
    const newLine={...line,allocatedQty:Number(line.allocatedQty)+qty,outstandingQty:Math.max(0,Number(line.outstandingQty)-qty),version:Number(line.version)+1,updatedAt:now()}; const newLot={...lot,availableQty:Number(lot.availableQty)-qty,reservedQty:Number(lot.reservedQty)+qty,version:Number(lot.version)+1,updatedAt:now()};
    const movement=record('MOVEMENT',`MOVEMENT#LOT#${lot.lotId}`,`${now()}#${id()}`,{lotId:lot.lotId,type:'RESERVED',quantity:qty,allocationId,actorId:'allocation-engine',balance:newLot.availableQty});
    const expire=record('RESERVATION_JOB',`RESERVATION#${allocationId}`,'DUE',{allocationId,expiresAt:expires,status:'PENDING',g1pk:'RESERVATION#PENDING',g1sk:String(expires).padStart(16,'0')});
    const event=record('OUTBOX',`OUTBOX#allocation-${allocationId}`,'EVENT',{eventId:`allocation-${allocationId}`,kind:'NEW_ALLOCATION',to:String(lot.providerEmail),payload:{allocationId,itemType:line.itemType,quantity:qty,destination:request.destinationAddress,requiredDate:request.requiredDate},status:'PENDING',attempts:0,nextAttemptAt:Date.now(),g1pk:'OUTBOX#PENDING',g1sk:String(Date.now()).padStart(16,'0')});
    const auditEvent=record('AUDIT',`AUDIT#ALLOCATION#${allocationId}`,`${now()}#${id()}`,{actorId:'allocation-engine',action:'ALLOCATION_RESERVED',resourceType:'ALLOCATION',resourceId:allocationId,details:{requestId:request.requestId,lineItemId:line.lineItemId,quantity:qty}});
    try{await transact([
      {Put:{TableName:mainTable,Item:newLot,ConditionExpression:'#v = :v AND availableQty >= :q AND #s = :active',ExpressionAttributeNames:{'#v':'version','#s':'status'},ExpressionAttributeValues:{':v':lot.version,':q':qty,':active':'ACTIVE'}}},
      {Put:{TableName:mainTable,Item:newLine,ConditionExpression:'#v = :v AND outstandingQty >= :q',ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':line.version,':q':qty}}},
      {Put:{TableName:mainTable,Item:allocation,ConditionExpression:'attribute_not_exists(pk)'}},
      {Put:{TableName:mainTable,Item:movement,ConditionExpression:'attribute_not_exists(pk)'}},
      {Put:{TableName:mainTable,Item:expire,ConditionExpression:'attribute_not_exists(pk)'}},
      {Put:{TableName:mainTable,Item:event,ConditionExpression:'attribute_not_exists(pk)'}},
      {Put:{TableName:mainTable,Item:auditEvent,ConditionExpression:'attribute_not_exists(pk)'}}
    ]); allocations.push(allocation); remaining-=qty; Object.assign(line,newLine);} catch { const freshLine=await get<Record<string,unknown>>(`LINE#${line.requestId}`,String(line.lineItemId)); if(freshLine) Object.assign(line,freshLine); }
  }
  return allocations;
}
export function distance(lat:number,lon:number,lat2:number,lon2:number){const rad=(n:number)=>n*Math.PI/180,dLat=rad(lat2-lat),dLon=rad(lon2-lon);const a=Math.sin(dLat/2)**2+Math.cos(rad(lat))*Math.cos(rad(lat2))*Math.sin(dLon/2)**2;return 6371*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));}
