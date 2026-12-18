import { describe,expect,it } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import { apiError,unwrap } from '@/lib/api/client';
describe('API contract helpers',()=>{
  it('unwraps the backend success envelope without changing the payload',()=>{expect(unwrap({success:true,data:{id:'req-1'},message:'ok',meta:{}})).toEqual({id:'req-1'});});
  it('formats backend errors into a safe user-facing shape',()=>{const error=new AxiosError('Request failed','ERR_BAD_REQUEST',undefined,undefined,{status:409,statusText:'Conflict',headers:{},config:{headers:new AxiosHeaders()},data:{success:false,error:{code:'CONFLICT',message:'The request changed.',details:{version:2}}}});expect(apiError(error)).toMatchObject({status:409,code:'CONFLICT',message:'The request changed.'});});
  it('does not expose internal details from a generic exception',()=>{expect(apiError(new Error('Unexpected service error'))).toMatchObject({code:'UNKNOWN_ERROR',message:'Unexpected service error'});});
});
