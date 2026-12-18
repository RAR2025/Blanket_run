'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, PackageCheck, RefreshCw, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { AsyncState } from '@/components/shared/async-state';
import { PageHeading } from '@/components/shared/page-heading';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/card';
import { apiError } from '@/lib/api/client';
import { volunteerApi } from '@/lib/api/endpoints';
import type { PickupTask } from '@/types/api';

export function TaskBoard() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['available-tasks'], queryFn: volunteerApi.availableTasks, refetchInterval: 30_000 });
  const mine = useQuery({ queryKey: ['my-tasks'], queryFn: volunteerApi.myTasks, refetchInterval: 30_000 });
  const [claimedTask, setClaimedTask] = useState<PickupTask | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const restoredTask = mine.data?.find(task => task.taskId !== dismissed && (task.state === 'CLAIMED' || (task.state === 'PICKED_UP' && task.allocationState === 'IN_TRANSIT')));
  const current = claimedTask ?? restoredTask ?? null;

  const reload = () => {
    void client.invalidateQueries({ queryKey: ['available-tasks'] });
    void client.invalidateQueries({ queryKey: ['my-tasks'] });
  };
  const refreshCurrent = async (task: PickupTask) => {
    await client.invalidateQueries({ queryKey: ['my-tasks'] });
    const hydrated = client.getQueryData<PickupTask[]>(['my-tasks'])?.find(item => item.taskId === task.taskId);
    setClaimedTask(hydrated ?? task);
  };

  const claim = useMutation({
    mutationFn: volunteerApi.claim,
    onSuccess: async task => { await refreshCurrent(task); toast.success('Pickup claimed'); reload(); },
    onError: error => { toast.error(apiError(error).message); reload(); }
  });
  const pickup = useMutation({
    mutationFn: () => volunteerApi.pickup(current!.taskId),
    onSuccess: async result => { await refreshCurrent(result.task); toast.success('Pickup confirmed'); reload(); },
    onError: error => toast.error(apiError(error).message)
  });
  const submit = useMutation({
    mutationFn: () => volunteerApi.submitDelivery(current!.allocationId, quantity, notes || undefined),
    onSuccess: () => {
      toast.success('Delivery submitted for recipient confirmation');
      setDismissed(current!.taskId);
      setClaimedTask(null);
      setNotes('');
      reload();
    },
    onError: error => toast.error(apiError(error).message)
  });

  return <>
    <PageHeading eyebrow="Volunteer workspace" title="Pickup tasks" description="Claim an available pickup, confirm collection, then report the quantity delivered." action={<Button aria-label="Refresh tasks" variant="outline" onClick={reload}><RefreshCw className="h-4 w-4" />Refresh</Button>} />
    {current && <Card className="mb-5 border-[var(--accent)]"><CardBody>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">Your current task</p>
        <h2 className="mt-1 font-semibold">{current.itemType ? `${current.itemType} · ${current.quantity ?? ''} units` : `Task ${current.taskId}`}</h2>
        <div className="mt-2 flex items-center gap-2"><StatusBadge status={current.state} /><span className="text-xs text-[var(--text-muted)]">Scheduled {new Date(current.scheduledAt).toLocaleString()}</span></div>
      </div>
      <div className="my-4 grid gap-3 sm:grid-cols-2">
        <Place icon={<MapPin className="h-4 w-4" />} title="Pickup" value={current.pickupLocation} />
        <Place icon={<Truck className="h-4 w-4" />} title="Destination" value={current.deliveryLocation} />
      </div>
      {current.state === 'CLAIMED' ? <Button disabled={pickup.isPending} onClick={() => pickup.mutate()}><PackageCheck className="h-4 w-4" />Confirm pickup</Button> : current.state === 'PICKED_UP' ? <form className="grid gap-3 sm:grid-cols-[180px_1fr_auto]" onSubmit={event => { event.preventDefault(); if (window.confirm(`Submit delivery of ${quantity} units for recipient confirmation?`)) submit.mutate(); }}>
        <label className="text-sm">Delivered quantity<input aria-label="Delivered quantity" type="number" min="0" max={current.quantity} className="field-input mt-1" value={quantity} onChange={event => setQuantity(Number(event.target.value))} /></label>
        <label className="text-sm">Delivery note (optional)<input className="field-input mt-1" value={notes} onChange={event => setNotes(event.target.value)} placeholder="Add a note about this handoff" /></label>
        <Button className="self-end" disabled={submit.isPending}>{submit.isPending ? 'Submitting…' : 'Submit delivery'}</Button>
      </form> : <p className="text-sm text-[var(--text-muted)]">No action is available for this task state.</p>}
    </CardBody></Card>}
    <AsyncState loading={query.isLoading} error={query.error} empty={!query.isLoading && !query.error && !(query.data?.length)} onRetry={() => void query.refetch()} emptyTitle="No available pickup tasks" emptyDescription="New tasks will appear here when providers schedule dispatch.">
      <div className="grid gap-3 md:grid-cols-2">{(query.data ?? []).map(task => <Card key={task.taskId}><CardBody>
        <div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold">{task.itemType ?? 'Pickup'}{task.quantity ? ` · ${task.quantity} units` : ''}</h2><p className="mt-1 text-xs text-[var(--text-muted)]">Scheduled {new Date(task.scheduledAt).toLocaleString()}</p></div><StatusBadge status={task.state} /></div>
        <div className="my-4 space-y-3"><Place icon={<MapPin className="h-4 w-4" />} title="Pickup" value={task.pickupLocation} /><Place icon={<Truck className="h-4 w-4" />} title="Destination" value={task.deliveryLocation} /></div>
        <Button disabled={claim.isPending || !!current || task.state !== 'AVAILABLE'} onClick={() => claim.mutate(task.taskId)}>{claim.isPending ? 'Claiming…' : 'Claim task'}</Button>
        {current && <p className="mt-2 text-xs text-[var(--text-subtle)]">Complete your current task before claiming another.</p>}
      </CardBody></Card>)}</div>
    </AsyncState>
  </>;
}

function Place({ icon, title, value }: { icon: React.ReactNode; title: string; value: string }) {
  return <div className="flex gap-2"><span className="mt-0.5 text-[var(--accent)]">{icon}</span><div><p className="text-xs text-[var(--text-subtle)]">{title}</p><p className="text-sm">{value}</p></div></div>;
}
