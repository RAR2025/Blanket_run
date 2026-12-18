import { Suspense } from 'react';
import { AuthFrame,LoginForm } from '@/features/auth/auth-forms';
export default function LoginPage(){return <Suspense fallback={<main className="grid min-h-screen place-items-center">Loading sign in…</main>}><AuthFrame title="Welcome back" description="Sign in to continue your work."><LoginForm/></AuthFrame></Suspense>}
