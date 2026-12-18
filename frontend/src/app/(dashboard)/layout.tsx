import { Protected } from '@/components/layout/protected';
import { AppShell } from '@/components/layout/app-shell';
export default function DashboardLayout({children}:{children:React.ReactNode}){return <Protected><AppShell>{children}</AppShell></Protected>;}
