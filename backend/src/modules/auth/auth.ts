import { randomBytes, createHash } from 'node:crypto';
import argon2 from 'argon2';
import { SignJWT, jwtVerify } from 'jose';
import { env } from '../../config/env.js';
import { get, id, now, put, record, transact, query } from '../../database/repository.js';
import { AppError } from '../../shared/errors.js';
import type { Principal, Role } from '../../shared/types.js';
const key=(s:string)=>new TextEncoder().encode(s);
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
export async function register(input:{name:string;email:string;password:string;phone?:string;orgName?:string;orgType?:'ENTITY_A'|'ENTITY_B'}) {
  const email=input.email.toLowerCase().trim(); const userId=id(), organisationId=input.orgType?id():undefined; const role:Role=input.orgType?'ORG_ADMIN':'VOLUNTEER';
  const user=record('USER',`USER#${userId}`,'PROFILE',{userId,organisationId,name:input.name,email,passwordHash:await argon2.hash(input.password,{type:argon2.argon2id}),phone:input.phone,role,isActive:true,emailKey:`EMAIL#${email}`,g1pk:`EMAIL#${email}`,g1sk:`USER#${userId}`});
  const items=[{Put:{TableName:(await import('../../database/client.js')).table('main'),Item:record('EMAIL',`EMAIL#${email}`,'UNIQUE',{userId}),ConditionExpression:'attribute_not_exists(pk)'}},{Put:{TableName:(await import('../../database/client.js')).table('main'),Item:user,ConditionExpression:'attribute_not_exists(pk)'}}];
  if (organisationId && input.orgType) items.push({Put:{TableName:(await import('../../database/client.js')).table('main'),Item:record('ORGANISATION',`ORG#${organisationId}`,'PROFILE',{organisationId,type:input.orgType,name:input.orgName ?? input.name,email,status:'ACTIVE',g1pk:`ORGTYPE#${input.orgType}`,g1sk:`${input.orgName ?? input.name}#${organisationId}`}),ConditionExpression:'attribute_not_exists(pk)'}} as never);
  try { await transact(items as never); } catch { throw new AppError(409,'EMAIL_IN_USE','An account with this email already exists'); }
  return {user:{userId,organisationId,name:input.name,email,role}};
}
export async function login(email:string,password:string) {
  const q=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :e',ExpressionAttributeValues:{':e':`EMAIL#${email.toLowerCase()}`},Limit:1});
  const user=q.Items?.[0]; if(!user || user.entity!=='USER' || !user.passwordHash || !(await argon2.verify(String(user.passwordHash),password))) throw new AppError(401,'INVALID_CREDENTIALS','Email or password is incorrect');
  if(!user.isActive) throw new AppError(403,'ACCOUNT_SUSPENDED','Account is suspended');
  return issueSession(user as Record<string,unknown>);
}
async function issueSession(user:Record<string,unknown>) {
  const principal:Principal={userId:String(user.userId),role:user.role as Role,...(user.organisationId?{organisationId:String(user.organisationId)}:{})};
  if(user.organisationId){const org=await get<Record<string,unknown>>(`ORG#${user.organisationId}`,'PROFILE'); if(org) principal.organisationType=org.type as Principal['organisationType'];}
  const access=await new SignJWT(principal as unknown as Record<string,unknown>).setProtectedHeader({alg:'HS256'}).setIssuedAt().setExpirationTime(env.ACCESS_TOKEN_EXPIRY).sign(key(env.JWT_ACCESS_SECRET));
  const refresh=randomBytes(48).toString('base64url'), sessionId=id();
  await put(record('SESSION',`REFRESH#${hash(refresh)}`,'SESSION',{sessionId,userId:user.userId,tokenHash:hash(refresh),status:'ACTIVE',expiresAt:Date.now()+30*86400000,g1pk:`SESSIONUSER#${user.userId}`,g1sk:sessionId}));
  return {access,refresh,principal};
}
export async function verifyAccess(token:string):Promise<Principal>{
  let principal: Principal;
  try{const v=await jwtVerify(token,key(env.JWT_ACCESS_SECRET));principal=v.payload as unknown as Principal;}catch{throw new AppError(401,'UNAUTHENTICATED','Access token is invalid or expired');}
  const user=await get<Record<string,unknown>>(`USER#${principal.userId}`,'PROFILE');
  if(!user) throw new AppError(401,'UNAUTHENTICATED','User account no longer exists');
  if(user.isActive===false) throw new AppError(403,'ACCOUNT_SUSPENDED','Account is suspended');
  return principal;
}
export async function rotate(refresh:string) {
  const h=hash(refresh); const session=await get<Record<string,unknown>>(`REFRESH#${h}`,'SESSION');
  if(!session||session.status==='REVOKED'||Number(session.expiresAt)<Date.now()) throw new AppError(401,'INVALID_REFRESH_TOKEN','Refresh credential is invalid or expired');
  const user=await get<Record<string,unknown>>(`USER#${session.userId}`,'PROFILE'); if(!user) throw new AppError(401,'INVALID_REFRESH_TOKEN','Session user no longer exists');
  try { await put({...session,status:'REVOKED',revokedAt:now(),updatedAt:now()} as never,'#s = :active',{ '#s':'status'},{':active':'ACTIVE'}); } catch { throw new AppError(401,'INVALID_REFRESH_TOKEN','Refresh credential was already rotated'); }
  return issueSession(user);
}
export async function revoke(userId:string) { const q=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :u',ExpressionAttributeValues:{':u':`SESSIONUSER#${userId}`}}); await Promise.all((q.Items??[]).filter(x=>x.status==='ACTIVE').map(x=>put({...x,status:'REVOKED',revokedAt:now(),updatedAt:now()} as never,'#s = :active',{ '#s':'status'},{':active':'ACTIVE'}))); }
export async function forgotPassword(email:string) {const q=await query({IndexName:'gsi1',KeyConditionExpression:'g1pk = :e',ExpressionAttributeValues:{':e':`EMAIL#${email.toLowerCase().trim()}`},Limit:1});const user=q.Items?.[0];if(user?.entity==='USER'&&user.isActive){const token=randomBytes(32).toString('base64url');await put(record('PASSWORD_RESET',`PASSWORD_RESET#${hash(token)}`,'TOKEN',{userId:user.userId,status:'ACTIVE',expiresAt:Date.now()+3600000}));const {enqueue}=await import('../../services/outbox.js');await enqueue('PASSWORD_RESET',email,{token,name:user.name});}return {accepted:true};}
export async function resetPassword(token:string,password:string) {
  const pk=`PASSWORD_RESET#${hash(token)}`,item=await get<Record<string,unknown>>(pk,'TOKEN');
  if(!item||item.status==='USED'||Number(item.expiresAt)<Date.now())throw new AppError(400,'INVALID_RESET_TOKEN','Password reset token is invalid or expired');
  const user=await get<Record<string,unknown>>(`USER#${item.userId}`,'PROFILE');
  if(!user)throw new AppError(404,'NOT_FOUND','User not found');
  const updatedUser={...user,passwordHash:await argon2.hash(password,{type:argon2.argon2id}),updatedAt:now()};
  const usedToken={...item,usedAt:now(),status:'USED',updatedAt:now()};
  const tableName=(await import('../../database/client.js')).table('main');
  try{
    await transact([
      {Put:{TableName:tableName,Item:usedToken,ConditionExpression:'attribute_exists(pk) AND (attribute_not_exists(#s) OR #s <> :used) AND expiresAt >= :now',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':used':'USED',':now':Date.now()}}},
      {Put:{TableName:tableName,Item:updatedUser,ConditionExpression:'attribute_exists(pk)'}}
    ]);
  }catch{
    throw new AppError(400,'INVALID_RESET_TOKEN','Password reset token is invalid or expired');
  }
  await revoke(String(user.userId));
  return {reset:true};
}
export async function changePassword(userId:string,current:string,next:string) {const user=await get<Record<string,unknown>>(`USER#${userId}`,'PROFILE');if(!user||!await argon2.verify(String(user.passwordHash),current))throw new AppError(400,'CURRENT_PASSWORD_INVALID','Current password is incorrect');user.passwordHash=await argon2.hash(next,{type:argon2.argon2id});user.updatedAt=now();await put(user as never);await revoke(userId);return {changed:true};}
