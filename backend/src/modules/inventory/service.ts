import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { get, id, now, put, query, record, transact } from '../../database/repository.js';
import { mainTable } from '../../database/repository.js';
import { audit } from '../../services/audit.js';
import type { Principal } from '../../shared/types.js';

export const conditionEnum = z.enum(['NEW', 'GOOD', 'USABLE', 'DAMAGED', 'UNUSABLE']);
const createLotSchema = z.object({
  collectionPointId: z.string().min(1),
  itemType: z.string().min(1),
  category: z.string().optional(),
  condition: conditionEnum,
  unit: z.string().min(1),
  totalQty: z.number().int().nonnegative()
});

export function assertInventory(x:{totalQty:number;reservedQty:number;inTransitQty:number;unavailableQty:number;availableQty:number}) {
  for(const n of [x.totalQty,x.reservedQty,x.inTransitQty,x.unavailableQty,x.availableQty]) if(!Number.isInteger(n)||n<0) throw new AppError(400,'INVALID_QUANTITY','Inventory quantities must be non-negative integers');
  if(x.availableQty!==x.totalQty-x.reservedQty-x.inTransitQty-x.unavailableQty) throw new AppError(409,'INVENTORY_INVARIANT','Inventory quantity invariant failed');
}
export async function createLot(p:Principal,rawInput:unknown) {
  if(!p.organisationId||p.organisationType!=='ENTITY_B') throw new AppError(403,'FORBIDDEN','Only provider organisation members may manage inventory');
  const input=createLotSchema.parse(rawInput);
  const qty=input.totalQty;
  const lotId=id(), pointId=input.collectionPointId; const point=await get<Record<string,unknown>>(`POINT#${pointId}`,'PROFILE');
  if(!point||point.organisationId!==p.organisationId||point.status!=='ACTIVE') throw new AppError(404,'COLLECTION_POINT_NOT_FOUND','Active collection point not found');
  const lot=record('INVENTORY_LOT',`LOT#${lotId}`,'PROFILE',{lotId,organisationId:p.organisationId,collectionPointId:pointId,itemType:input.itemType,category:input.category,condition:input.condition,unit:input.unit,totalQty:qty,reservedQty:0,inTransitQty:0,unavailableQty:0,availableQty:qty,lastVerifiedAt:now(),version:1,status:'ACTIVE',g1pk:`PROVIDER#${p.organisationId}`,g1sk:`LOT#${lotId}`,g2pk:`STOCK#${input.itemType}#${input.unit}`,g2sk:`${input.condition}#${p.organisationId}#${lotId}`,pointLatitude:point.latitude,pointLongitude:point.longitude});
  await put(lot); await put(record('MOVEMENT',`MOVEMENT#LOT#${lotId}`,`${now()}#${id()}`,{lotId,type:'STOCK_ADDED',quantity:qty,actorId:p.userId,balance:qty})); await audit(p.userId,'INVENTORY_CREATED','INVENTORY_LOT',lotId,{quantity:qty});
  return lot;
}

const updateLotSchema = z.object({
  totalQty: z.number().int().nonnegative().optional(),
  condition: conditionEnum.optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
  verified: z.boolean().optional()
});

export async function updateLot(p: Principal, lotId: string, rawInput: unknown) {
  if (!p.organisationId || p.organisationType !== 'ENTITY_B') {
    throw new AppError(403, 'FORBIDDEN', 'Only provider organisation members may manage inventory');
  }
  const input = updateLotSchema.parse(rawInput);
  const lot = await get<Record<string, unknown>>(`LOT#${lotId}`, 'PROFILE');
  if (!lot || lot.organisationId !== p.organisationId) {
    throw new AppError(404, 'NOT_FOUND', 'Inventory lot not found');
  }
  const reservedQty = Number(lot.reservedQty ?? 0);
  const inTransitQty = Number(lot.inTransitQty ?? 0);
  const unavailableQty = Number(lot.unavailableQty ?? 0);
  const totalQty = input.totalQty !== undefined ? input.totalQty : Number(lot.totalQty ?? 0);
  const availableQty = totalQty - reservedQty - inTransitQty - unavailableQty;
  assertInventory({ totalQty, reservedQty, inTransitQty, unavailableQty, availableQty });

  const condition = input.condition ?? String(lot.condition);
  const nextLot = {
    ...lot,
    totalQty,
    availableQty,
    condition,
    status: input.status ?? lot.status,
    lastVerifiedAt: input.verified ? now() : lot.lastVerifiedAt,
    g2sk: `${condition}#${p.organisationId}#${lotId}`,
    version: Number(lot.version ?? 0) + 1,
    updatedAt: now()
  };
  await put(nextLot as never, '#v = :v', { '#v': 'version' }, { ':v': lot.version });
  await audit(p.userId, 'INVENTORY_UPDATED', 'INVENTORY_LOT', lotId, input as Record<string, unknown>);
  return nextLot;
}

const adjustLotSchema = z.object({
  action: z.enum(['QUARANTINE', 'RESTORE', 'WRITE_OFF']),
  quantity: z.number().int().positive(),
  reason: z.string().min(2)
});

export async function adjustLot(p: Principal, lotId: string, rawInput: unknown) {
  if (!p.organisationId || p.organisationType !== 'ENTITY_B') {
    throw new AppError(403, 'FORBIDDEN', 'Only provider organisation members may manage inventory');
  }
  const input = adjustLotSchema.parse(rawInput);
  const lot = await get<Record<string, unknown>>(`LOT#${lotId}`, 'PROFILE');
  if (!lot || lot.organisationId !== p.organisationId) {
    throw new AppError(404, 'NOT_FOUND', 'Inventory lot not found');
  }

  let totalQty = Number(lot.totalQty ?? 0);
  const reservedQty = Number(lot.reservedQty ?? 0);
  const inTransitQty = Number(lot.inTransitQty ?? 0);
  let unavailableQty = Number(lot.unavailableQty ?? 0);
  let availableQty = Number(lot.availableQty ?? 0);

  if (input.action === 'QUARANTINE') {
    availableQty -= input.quantity;
    unavailableQty += input.quantity;
  } else if (input.action === 'RESTORE') {
    unavailableQty -= input.quantity;
    availableQty += input.quantity;
  } else {
    unavailableQty -= input.quantity;
    totalQty -= input.quantity;
  }

  assertInventory({ totalQty, reservedQty, inTransitQty, unavailableQty, availableQty });

  const nextLot = {
    ...lot,
    totalQty,
    unavailableQty,
    availableQty,
    version: Number(lot.version ?? 0) + 1,
    updatedAt: now()
  };

  await transact([
    { Put: { TableName: mainTable, Item: nextLot, ConditionExpression: '#v = :v', ExpressionAttributeNames: { '#v': 'version' }, ExpressionAttributeValues: { ':v': lot.version } } },
    { Put: { TableName: mainTable, Item: record('MOVEMENT', `MOVEMENT#LOT#${lotId}`, `${now()}#${id()}`, { lotId, type: `STOCK_${input.action}`, quantity: input.quantity, reason: input.reason, actorId: p.userId }), ConditionExpression: 'attribute_not_exists(pk)' } },
    { Put: { TableName: mainTable, Item: record('AUDIT', `AUDIT#INVENTORY_LOT#${lotId}`, `${now()}#${id()}`, { actorId: p.userId, action: `INVENTORY_${input.action}`, resourceType: 'INVENTORY_LOT', resourceId: lotId, details: { quantity: input.quantity, reason: input.reason } }), ConditionExpression: 'attribute_not_exists(pk)' } }
  ]);

  return nextLot;
}
export async function reserveForLine(line:Record<string,unknown>, request:Record<string,unknown>, excluded:Set<string>=new Set(), options:{maxDistanceKm?:number;candidateCap?:number}={}) {
  const wanted=Number(line.outstandingQty); if(wanted<=0) return [];
  const cap=options.candidateCap??500;
  const rawItems:Record<string,unknown>[]=[];
  let lastKey:Record<string,unknown>|undefined;
  do{
    const page=await query({IndexName:'gsi2',KeyConditionExpression:'g2pk = :stock',ExpressionAttributeValues:{':stock':`STOCK#${line.itemType}#${line.unit}`},ExclusiveStartKey:lastKey});
    rawItems.push(...((page.Items??[]) as Record<string,unknown>[]));
    lastKey=page.LastEvaluatedKey as Record<string,unknown>|undefined;
  }while(lastKey&&rawItems.length<cap);
  const candidates=rawItems.filter(x=>x.entity==='INVENTORY_LOT'&&x.status==='ACTIVE'&&Number(x.availableQty)>0&&Array.isArray(line.acceptableConditions)&&(line.acceptableConditions as unknown[]).includes(x.condition)&&!excluded.has(String(x.organisationId))&&!excluded.has(String(x.lotId)));
  const enriched: Array<Record<string,unknown>|undefined> = await Promise.all(candidates.map(async lot=>{const org=await get<Record<string,unknown>>(`ORG#${lot.organisationId}`,'PROFILE');return org?.status==='ACTIVE'?{...lot,providerEmail:org.email}:undefined;}));
  const activeCandidates=enriched.filter((x)=>x!==undefined) as Record<string,unknown>[];
  const withDistance=activeCandidates.map((x):Record<string,unknown> & {distanceKm:number}=>Object.assign({},x,{distanceKm:distance(Number(request.latitude),Number(request.longitude),Number(x.pointLatitude),Number(x.pointLongitude))}));
  const filtered=options.maxDistanceKm!==undefined?withDistance.filter(x=>x.distanceKm<=options.maxDistanceKm!):withDistance;
  const urgencyWeight=request.urgency==='CRITICAL'?0.5:request.urgency==='HIGH'?0.8:1;
  const ranked=filtered.sort((a,b)=>{
    const aCovers=Number(a.availableQty)>=wanted?0:1;
    const bCovers=Number(b.availableQty)>=wanted?0:1;
    if(aCovers!==bCovers) return aCovers-bCovers;
    const scoreDiff=(a.distanceKm*urgencyWeight)-(b.distanceKm*urgencyWeight);
    if(Math.abs(scoreDiff)>0.01) return scoreDiff;
    return String(a.organisationId).localeCompare(String(b.organisationId))||String(a.lotId).localeCompare(String(b.lotId));
  });
  let remaining=wanted; const allocations=[];
  for(const lot of ranked){if(remaining<=0)break; const qty=Math.min(remaining,Number(lot.availableQty)); const allocationId=id(); const expires=Date.now()+Number(process.env.RESERVATION_TTL_MINUTES??30)*60000; const singleLotNote=Number(lot.availableQty)>=wanted?'full-line single pickup':'split allocation'; const allocation=record('ALLOCATION',`ALLOCATION#${allocationId}`,'PROFILE',{allocationId,requestId:request.requestId,lineItemId:line.lineItemId,requesterOrganisationId:request.organisationId,providerId:lot.organisationId,lotId:lot.lotId,collectionPointId:lot.collectionPointId,allocatedQty:qty,deliveredQty:0,distanceKm:lot.distanceKm,allocationReason:`Matched ${line.itemType} in ${String(lot.condition).toLowerCase()} condition; ${qty} ${line.unit} assigned from ${Math.round(lot.distanceKm*10)/10} km away (${singleLotNote}) for ${request.urgency} request due ${request.requiredDate}.`,state:'TEMPORARILY_RESERVED',reservationExpiresAt:new Date(expires).toISOString(),expiresEpoch:Math.floor(expires/1000),version:1,g1pk:`REQUEST#${request.requestId}`,g1sk:`ALLOCATION#${allocationId}`,g2pk:`PROVIDER#${lot.organisationId}#TEMPORARILY_RESERVED`,g2sk:`${allocationId}`});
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
