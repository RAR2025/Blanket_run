import type { Request, Response, NextFunction } from 'express';
import { verifyAccess } from '../modules/auth/auth.js';
import { AppError } from '../shared/errors.js';
import type { Principal, Role } from '../shared/types.js';
// eslint-disable-next-line @typescript-eslint/no-namespace
declare global { namespace Express { interface Request { principal?: Principal } } }
export async function authenticate(req:Request,_res:Response,next:NextFunction){try{const token=req.cookies?.access_token??req.get('authorization')?.replace(/^Bearer\s+/i,'');if(!token)throw new AppError(401,'UNAUTHENTICATED','Sign in is required');req.principal=await verifyAccess(token);next();}catch(e){next(e);}}
export function allow(...roles:Role[]){return(req:Request,_res:Response,next:NextFunction)=>{if(!req.principal) return next(new AppError(401,'UNAUTHENTICATED','Sign in is required'));if(!roles.includes(req.principal.role))return next(new AppError(403,'FORBIDDEN','You do not have permission for this operation'));next();};}
export function csrf(req:Request,_res:Response,next:NextFunction){if(['GET','HEAD','OPTIONS'].includes(req.method))return next();const c=req.cookies?.csrf_token, h=req.get('x-csrf-token'); if(!c||!h||c!==h) return next(new AppError(403,'CSRF_INVALID','CSRF token is missing or invalid'));next();}
