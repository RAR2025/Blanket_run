import { beforeAll,describe,it,expect } from 'vitest';
import supertest from 'supertest';
import { app } from '../src/app.js';
import { ensureTable } from '../src/database/schema.js';
import { assertInventory } from '../src/modules/inventory/service.js';
const password='WorkflowPassword2026!';
async function login(agent:ReturnType<typeof supertest.agent>,email:string){const r=await agent.post('/api/v1/auth/login').send({email,password});expect(r.status).toBe(200);const csrf=r.headers['set-cookie']?.map((c:string)=>c.split(';')[0]).find((c:string)=>c.startsWith('csrf_token='))?.split('=')[1];expect(csrf).toBeTruthy();return csrf as string;}
describe('DynamoDB Local end-to-end delivery workflow',()=>{
  beforeAll(async()=>ensureTable());
  it('runs registration, stock reservation, pickup and recipient confirmation',async()=>{
    const suffix=`${Date.now()}-${Math.random().toString(16).slice(2)}`,itemType=`workflow-${suffix}`,aEmail=`requester-${suffix}@example.test`,bEmail=`provider-${suffix}@example.test`,vEmail=`volunteer-${suffix}@example.test`;
    const a=supertest.agent(app),b=supertest.agent(app),v=supertest.agent(app);
    const ar=await a.post('/api/v1/auth/register/entity-a').send({name:'Request Manager',email:aEmail,password,orgName:'Workflow Request Org'});expect(ar.status).toBe(201);expect(ar.body.data.email).toBe(aEmail);
    const br=await b.post('/api/v1/auth/register/entity-b').send({name:'Stock Manager',email:bEmail,password,orgName:'Workflow Provider Org'});expect(br.status).toBe(201);expect(br.body.data.email).toBe(bEmail);
    const vr=await v.post('/api/v1/auth/register/volunteer').send({name:'Delivery Volunteer',email:vEmail,password});expect(vr.status).toBe(201);expect(vr.body.data.email).toBe(vEmail);
    const ac=await login(a,aEmail),bc=await login(b,bEmail),vc=await login(v,vEmail);
    expect((await a.get('/api/v1/auth/me')).body.data.organisationType).toBe('ENTITY_A');
    expect((await b.get('/api/v1/auth/me')).body.data.organisationType).toBe('ENTITY_B');
    const point=await b.post('/api/v1/collection-points').set('X-CSRF-Token',bc).set('Idempotency-Key',`point-${suffix}`).send({name:'Vashi Store',address:'Vashi, Navi Mumbai',latitude:19.033,longitude:73.0297});expect(point.status).toBe(201);
    const lot=await b.post('/api/v1/inventory/lots').set('X-CSRF-Token',bc).set('Idempotency-Key',`lot-${suffix}`).send({collectionPointId:point.body.data.pointId,itemType,condition:'GOOD',unit:'piece',totalQty:12});expect(lot.status).toBe(201);
    const request=await a.post('/api/v1/requests').set('X-CSRF-Token',ac).set('Idempotency-Key',`request-${suffix}`).send({destinationAddress:'Fort, Mumbai',latitude:19.076,longitude:72.8777,requiredDate:new Date(Date.now()+86400000).toISOString(),urgency:'HIGH',items:[{itemType,acceptableConditions:['GOOD'],unit:'piece',requestedQty:10}]});expect(request.status).toBe(201);expect(request.body.data.allocations).toHaveLength(1);
    const allocationId=request.body.data.allocations[0].allocationId;
    expect((await b.post(`/api/v1/allocations/${allocationId}/accept`).set('X-CSRF-Token',bc).set('Idempotency-Key',`accept-${suffix}`)).status).toBe(200);
    expect((await b.post(`/api/v1/allocations/${allocationId}/schedule-dispatch`).set('X-CSRF-Token',bc).set('Idempotency-Key',`schedule-${suffix}`).send({scheduledAt:new Date(Date.now()+3600000).toISOString()})).status).toBe(201);
    const available=await v.get('/api/v1/pickup-tasks/available');expect(available.status).toBe(200);const taskId=available.body.data.find((x:Record<string,unknown>)=>x.allocationId===allocationId).taskId;
    expect((await v.post(`/api/v1/pickup-tasks/${taskId}/claim`).set('X-CSRF-Token',vc).set('Idempotency-Key',`claim-${suffix}`)).status).toBe(200);
    const mine=await v.get('/api/v1/pickup-tasks/mine');expect(mine.status).toBe(200);expect(mine.body.data).toEqual(expect.arrayContaining([expect.objectContaining({taskId,pickupLocation:'Vashi, Navi Mumbai',deliveryLocation:'Fort, Mumbai',itemType,quantity:10,allocationState:'DISPATCH_SCHEDULED'})]));
    expect((await v.post(`/api/v1/pickup-tasks/${taskId}/pickup`).set('X-CSRF-Token',vc).set('Idempotency-Key',`pickup-${suffix}`)).status).toBe(200);
    expect((await v.post(`/api/v1/deliveries/${allocationId}/submit`).set('X-CSRF-Token',vc).set('Idempotency-Key',`submit-${suffix}`).send({quantity:10})).status).toBe(200);
    expect((await a.post(`/api/v1/deliveries/${allocationId}/confirm`).set('X-CSRF-Token',ac).set('Idempotency-Key',`confirm-${suffix}`).send({quantity:10})).status).toBe(200);
    const inventory=await b.get('/api/v1/inventory');const updated=inventory.body.data.find((x:Record<string,unknown>)=>x.lotId===lot.body.data.lotId);expect(updated.totalQty).toBe(2);assertInventory(updated);
    const history=await a.get(`/api/v1/requests/${request.body.data.request.requestId}`);expect(history.status).toBe(200);expect(history.body.data.allocations[0].state).toBe('DELIVERED');
  },60000);
});

