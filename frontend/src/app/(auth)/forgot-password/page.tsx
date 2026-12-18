import { Suspense } from 'react';
import { AuthFrame,PasswordRecoveryForm } from '@/features/auth/auth-forms';
export default function ForgotPage(){return <Suspense fallback={<main className="grid min-h-screen place-items-center">Loading reset form…</main>}><AuthFrame title="Reset your password" description="Enter the account email and we’ll send a reset link if it exists."><PasswordRecoveryForm mode="forgot"/></AuthFrame></Suspense>}
