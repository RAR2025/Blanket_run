import type { HTMLAttributes } from 'react';
import { clsx } from 'clsx';
export function Card({className,...props}:HTMLAttributes<HTMLDivElement>){return <div className={clsx('rounded-[10px] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)]',className)} {...props}/>}
export function CardHeader({className,...props}:HTMLAttributes<HTMLDivElement>){return <div className={clsx('border-b border-[var(--border)] px-5 py-4',className)} {...props}/>}
export function CardBody({className,...props}:HTMLAttributes<HTMLDivElement>){return <div className={clsx('p-5',className)} {...props}/>}
