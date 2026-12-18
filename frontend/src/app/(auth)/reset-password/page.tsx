import { Suspense } from 'react';
import { AuthFrame,PasswordRecoveryForm } from '@/features/auth/auth-forms';
export default function ResetPage(){return <Suspense fallback={<main className="grid min-h-screen place-items-center">Loading reset form…</main>}><AuthFrame title="Choose a new password" description="Reset links expire after one hour."><PasswordRecoveryForm mode="reset"/></AuthFrame></Suspense>}
