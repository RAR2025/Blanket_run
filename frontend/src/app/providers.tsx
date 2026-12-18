'use client';
import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { useUiStore } from '@/stores/ui-store';
export function Providers({children}:{children:React.ReactNode}) {
  const [client]=useState(()=>new QueryClient({defaultOptions:{queries:{staleTime:20_000,refetchOnWindowFocus:true,retry:1},mutations:{retry:false}}}));
  const theme=useUiStore(s=>s.theme);
  useEffect(()=>{document.documentElement.classList.toggle('dark',theme==='dark');},[theme]);
  return <QueryClientProvider client={client}>{children}<Toaster position="top-right" richColors closeButton /></QueryClientProvider>;
}
