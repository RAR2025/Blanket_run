import type { Metadata } from 'next';
import '@/styles/globals.css';
import { Providers } from './providers';
export const metadata:Metadata={title:'Blanket Run | Essential supplies, coordinated',description:'Coordinate essential supplies from local inventory to requesting organisations and communities.'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en" suppressHydrationWarning><body><Providers>{children}</Providers></body></html>;}
