'use client';
import { useEffect } from 'react';
import { useQuery,useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { authApi } from '@/lib/api/endpoints';
import type { ApiUser } from '@/types/api';
export function useSession(){
  const router=useRouter(),client=useQueryClient();
  const query=useQuery<ApiUser>({queryKey:['session'],queryFn:authApi.me,retry:false,staleTime:45_000});
  useEffect(()=>{const expire=()=>{client.setQueryData(['session'],null);client.removeQueries({queryKey:['session']});router.replace('/login?reason=session');};window.addEventListener('blanket:session-expired',expire);return()=>window.removeEventListener('blanket:session-expired',expire);},[client,router]);
  return query;
}
