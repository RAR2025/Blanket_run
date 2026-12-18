import axios, { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import type { ApiEnvelope, ApiFailure, ApiSuccess } from '@/types/api';

export const apiClient=axios.create({baseURL:process.env.NEXT_PUBLIC_API_BASE_URL??'http://localhost:3000/api/v1',withCredentials:true,timeout:15000,headers:{'Content-Type':'application/json','Accept':'application/json'}});
let refreshInFlight:Promise<void>|null=null;
const unsafe=new Set(['post','put','patch','delete']);
function cookieValue(name:string){if(typeof document==='undefined')return undefined;const entry=document.cookie.split('; ').find(row=>row.startsWith(`${name}=`));return entry?decodeURIComponent(entry.slice(name.length+1)):undefined;}
apiClient.interceptors.request.use((config:InternalAxiosRequestConfig)=>{
  const method=(config.method??'get').toLowerCase();config.headers=AxiosHeaders.from(config.headers);
  if(unsafe.has(method)){const csrf=cookieValue('csrf_token');if(csrf)config.headers.set('X-CSRF-Token',csrf);if(!config.headers.has('Idempotency-Key'))config.headers.set('Idempotency-Key',crypto.randomUUID());}
  return config;
});
apiClient.interceptors.response.use(response=>response,async(error:AxiosError<ApiFailure>)=>{
  const original=error.config as (InternalAxiosRequestConfig & {_retried?:boolean})|undefined;
  const url=original?.url??'';const refreshable=error.response?.status===401&&original&&!original._retried&&!/\/auth\/(login|register|refresh|forgot-password|reset-password)/.test(url);
  if(!refreshable)throw error;
  original._retried=true;
  try{if(!refreshInFlight){refreshInFlight=apiClient.post('/auth/refresh',{}).then(()=>undefined).finally(()=>{refreshInFlight=null;});}await refreshInFlight;return apiClient(original);}catch(refreshError){if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('blanket:session-expired'));throw refreshError;}
});
export function unwrap<T>(envelope:ApiEnvelope<T>):T {if(envelope.success)return envelope.data;throw new Error(envelope.error.message);}
export function apiError(error:unknown){if(axios.isAxiosError<ApiFailure>(error)){const data=error.response?.data;if(data&&!data.success)return {status:error.response?.status??0,code:data.error.code,message:data.error.message};return {status:error.response?.status??0,code:'NETWORK_ERROR',message:error.message||'The service is unavailable.'};}return {status:0,code:'UNKNOWN_ERROR',message:error instanceof Error?error.message:'Something went wrong.'};}
export type ApiResponse<T> = ApiSuccess<T>;
