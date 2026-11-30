import type { JSX, ReactNode } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Check, ChevronRight, History, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useApiQuery } from '@/hooks/use-api-query';
import { useAuth } from '@/context/auth-context';
import { SubmitUpdateDialog } from '@/components/submit-update-dialog';
import { EditInitiativeDialog } from '@/components/edit-initiative-dialog';
import { MilestoneFormDialog } from '@/components/milestone-form-dialog';
import { ConfirmActionDialog } from '@/components/confirm-action-dialog';
import { MilestoneHistoryDialog } from '@/components/milestone-history-dialog';
import { UpdateTimeline } from '@/components/update-timeline';
import { GateMeter } from '@/components/gate-meter';
import { STATUS_DOT } from '@/lib/status';
import { StatusLabel } from '@/components/status-label';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatDate } from '@/lib/format';
import { agoLabel, daysSince, isOverdue } from '@/lib/freshness';
import { cn } from '@/lib/utils';
import type { Milestone, RagStatus } from '@/types/api';

const CARD = 'rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.04)]';

/**
 * Milestone target dates are mostly month-level: parsed from deck labels like
 * "Aug-26" and stored as the 1st of the month (see CLAUDE.md). Show those as
 * a month, not a fake-precise day; an exact day the deck gave is kept.
 */
function isMonthLevel(iso: string): boolean {
  return iso.endsWith('-01');
}

function targetLabel(iso: string | null): string {
  if (!iso) return 'No target date';
  if (!isMonthLevel(iso)) return `Target ${formatDate(iso)}`;
  const d = new Date(`${iso}T00:00:00`);
  return `Target ${d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}`;
}

/** Past due once the whole target period (the month, for month-level dates) has ended. */
function isPastDue(m: Milestone, now: number = Date.now()): boolean {
  if (!m.target_date || m.status === 'Completed') return false;
  const d = new Date(`${m.target_date}T00:00:00`);
  const end = isMonthLevel(m.target_date)
    ? new Date(d.getFullYear(), d.getMonth() + 1, 1)
    : new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return end.getTime() <= now;
}

function SummaryCell({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return (
    <div className="px-5 py-4">
      <div className="text-[13px] text-muted-foreground">{label}</div>
      <div className="mt-2">{children}</div>
    </div>
  );
}

/** One segment per milestone, coloured by its status, in sequence order. */
function MilestoneBar({ milestones, className }: { milestones: Milestone[]; className?: string }): JSX.Element {
  if (milestones.length === 0) return <div className={cn('h-1.5 rounded-full bg-muted', className)} />;
  return (
    <div className={cn('flex gap-0.5', className)} aria-hidden="true">
      {milestones.map((m) => (
        <span
          key={m.id}
          className={cn(
            'h-1.5 flex-1 rounded-full first:rounded-l-full',
            m.status === 'Not started' ? 'bg-border' : STATUS_DOT[m.status],
          )}
          title={`${m.sequence}. ${m.title}: ${m.status}`}
        />
      ))}
    </div>
  );
}

function StepNode({ status }: { status: RagStatus }): JSX.Element {
  if (status === 'Completed') {
    return (
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rag-completed text-white">
        <Check className="h-3.5 w-3.5" strokeWidth={3} />
      </span>
    );
  }
  if (status === 'Not started') {
    return <span className="block h-6 w-6 rounded-full border-2 border-border bg-card" />;
  }
  const ring = status === 'In progress' ? 'border-rag-in-progress' : 'border-rag-delayed';
  return (
    <span className={cn('flex h-6 w-6 items-center justify-center rounded-full border-2 bg-card', ring)}>
      <span className={cn('h-2 w-2 rounded-full', STATUS_DOT[status])} />
    </span>
  );
}

function Prose({ text, empty }: { text: string | null; empty: string }): JSX.Element {
  if (!text?.trim()) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">{text}</p>;
}

function DetailRow({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="text-right text-sm text-foreground">{children}</dd>
    </div>
  );
}

export default function InitiativeDetailPage(): JSX.Element {
  const { id: rawId } = useParams<{ id: string }>();
  const id = rawId ?? '';
  const { user } = useAuth();

  const {
    data: initiative,
    loading: loadingInitiative,
    error: initiativeError,
    refetch: refetchInitiative,
  } = useApiQuery(() => api.initiatives.get(id), [id]);

  const { data: workstream } = useApiQuery(
    () => (initiative ? api.workstreams.get(initiative.workstream_id) : Promise.resolve(null)),
    [initiative?.workstream_id],
  );

  const {
    data: milestonesRaw,
    loading: loadingMilestones,
    refetch: refetchMilestones,
  } = useApiQuery(() => api.milestones.listForInitiative(id), [id]);

  const {
    data: updates,
    loading: loadingUpdates,
    refetch: refetchUpdates,
  } = useApiQuery(() => api.updates.listForInitiative(id), [id]);

  if (!rawId) {
    return <Navigate to="/initiatives" replace />;
  }

  if (loadingInitiative) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (initiativeError || !initiative) {
    return (
      <div className="space-y-4">
        <Link to="/initiatives" className="text-sm text-muted-foreground hover:text-foreground">
          Initiatives
        </Link>
        <div className="rounded-md bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {initiativeError ?? 'Initiative not found.'}
        </div>
      </div>
    );
  }

  const canManage = user?.role === 'admin' || user?.role === 'smo';
  const canSubmitUpdate =
    canManage || (user?.role === 'workstream_lead' && user.workstreamId === initiative.workstream_id);

  const milestones = [...(milestonesRaw ?? [])].sort((a, b) => a.sequence - b.sequence);
  const completed = milestones.filter((m) => m.status === 'Completed').length;
  const nextMilestone = milestones.find((m) => m.status !== 'Completed') ?? null;
  const pastDueCount = milestones.filter((m) => isPastDue(m)).length;
  const days = initiative.update_as_at ? daysSince(initiative.update_as_at) : null;
  const overdue = isOverdue(days);
  const decision = initiative.decisions_needed?.trim() ? initiative.decisions_needed : null;

  function handleChanged(): void {
    refetchInitiative();
    refetchUpdates();
    refetchMilestones();
  }

  const tabTrigger =
    'relative rounded-none border-0 bg-transparent px-0 pb-3 pt-1 text-sm font-normal text-muted-foreground shadow-none transition-colors hover:text-foreground data-[state=active]:bg-transparent data-[state=active]:font-medium data-[state=active]:text-foreground data-[state=active]:shadow-none data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:-bottom-px data-[state=active]:after:h-0.5 data-[state=active]:after:bg-primary';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-4">
        <nav className="flex items-center gap-1.5 text-sm text-muted-foreground" aria-label="Breadcrumb">
          <Link to="/initiatives" className="hover:text-foreground">
            Initiatives
          </Link>
          {workstream && (
            <>
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60" />
              <Link to={`/initiatives?workstream=${workstream.id}`} className="hover:text-foreground">
                {workstream.name}
              </Link>
            </>
          )}
        </nav>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <h1 className="max-w-3xl font-display text-2xl font-semibold leading-tight tracking-tight text-foreground">
            {initiative.title}
          </h1>
          <div className="flex shrink-0 gap-2">
            {canManage && <EditInitiativeDialog initiative={initiative} onSaved={handleChanged} />}
            {canSubmitUpdate && <SubmitUpdateDialog initiative={initiative} onSubmitted={handleChanged} />}
          </div>
        </div>
      </div>

      {/* Summary strip */}
      <div className={cn(CARD, 'grid grid-cols-2 overflow-hidden lg:grid-cols-4 lg:divide-x lg:divide-border')}>
        <SummaryCell label="Status">
          <StatusLabel status={initiative.status} className="text-[15px] font-medium" />
        </SummaryCell>
        <SummaryCell label="L-gate stage">
          <GateMeter gate={initiative.l_gate_stage} size="md" />
        </SummaryCell>
        <SummaryCell label="Milestones">
          {loadingMilestones ? (
            <Skeleton className="h-5 w-32" />
          ) : (
            <div className="space-y-2">
              <div className="text-[15px] font-medium tabular-nums text-foreground">
                {completed} <span className="font-normal text-muted-foreground">of {milestones.length} complete</span>
              </div>
              <MilestoneBar milestones={milestones} className="max-w-[220px]" />
            </div>
          )}
        </SummaryCell>
        <SummaryCell label="Last update">
          {initiative.update_as_at && days !== null ? (
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[15px] font-medium tabular-nums text-foreground">
                {formatDate(initiative.update_as_at)}
              </span>
              <span className={cn('inline-flex items-center gap-1.5 text-xs', overdue ? 'text-amber-700' : 'text-muted-foreground')}>
                {overdue && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
                {agoLabel(days)}
              </span>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[15px] text-amber-700">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Never updated
            </span>
          )}
        </SummaryCell>
      </div>

      <Tabs defaultValue="overview">
        <TabsList className="h-auto w-full justify-start gap-6 rounded-none border-b border-border bg-transparent p-0">
          <TabsTrigger value="overview" className={tabTrigger}>
            Overview
          </TabsTrigger>
          <TabsTrigger value="milestones" className={tabTrigger}>
            Milestones
            <span className="ml-1.5 tabular-nums text-muted-foreground">{milestonesRaw?.length ?? ''}</span>
          </TabsTrigger>
          <TabsTrigger value="history" className={tabTrigger}>
            Update history
            <span className="ml-1.5 tabular-nums text-muted-foreground">{updates?.length ?? ''}</span>
          </TabsTrigger>
        </TabsList>

        {/* Overview */}
        <TabsContent value="overview" className="mt-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-6">
              {decision && (
                <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                  <div>
                    <div className="text-sm font-medium text-amber-900">Decision needed from the TWG</div>
                    <p className="mt-1 text-sm leading-relaxed text-amber-900/90">{decision}</p>
                  </div>
                </div>
              )}

              <section className={cn(CARD, 'p-5')}>
                <div className="mb-3 flex items-baseline justify-between gap-3">
                  <h2 className="text-sm font-medium text-foreground">Latest update</h2>
                  {initiative.update_as_at && (
                    <span className="text-xs text-muted-foreground">{formatDate(initiative.update_as_at)}</span>
                  )}
                </div>
                <Prose text={initiative.latest_update} empty="No update has been submitted yet." />
              </section>

              <section className={cn(CARD, 'grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-x sm:divide-y-0')}>
                <div className="p-5">
                  <h2 className="mb-2 text-sm text-muted-foreground">Target</h2>
                  <Prose text={initiative.target} empty="Not set" />
                </div>
                <div className="p-5">
                  <h2 className="mb-2 text-sm text-muted-foreground">Actual</h2>
                  <Prose text={initiative.actual} empty="Not reported" />
                </div>
              </section>

              <section className={cn(CARD, 'p-5')}>
                <h2 className="mb-2 text-sm text-muted-foreground">KPI / expected impact</h2>
                <Prose text={initiative.kpi_expected_impact} empty="Not recorded" />
              </section>
            </div>

            <aside className="space-y-6">
              <section className={cn(CARD, 'px-5 py-2')}>
                <dl className="divide-y divide-border/60">
                  <DetailRow label="Workstream">
                    {workstream ? (
                      <Link to={`/initiatives?workstream=${workstream.id}`} className="hover:text-primary">
                        {workstream.name}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </DetailRow>
                  <DetailRow label="Directorate owner">
                    {initiative.directorate_owner ?? <span className="text-muted-foreground">Not recorded</span>}
                  </DetailRow>
                  <DetailRow label="L-gate">{initiative.l_gate_stage ?? '—'}</DetailRow>
                  <DetailRow label="Snapshot as at">{formatDate(initiative.update_as_at)}</DetailRow>
                  <DetailRow label="Added">{formatDate(initiative.created_at)}</DetailRow>
                </dl>
              </section>

              <section className={cn(CARD, 'p-5')}>
                <div className="mb-3 text-sm text-muted-foreground">Next milestone</div>
                {loadingMilestones ? (
                  <Skeleton className="h-10 w-full" />
                ) : nextMilestone ? (
                  <div className="space-y-2">
                    <div className="text-sm font-medium leading-snug text-foreground">
                      {nextMilestone.sequence}. {nextMilestone.title}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <StatusLabel status={nextMilestone.status} className="text-xs" />
                      <span className="text-muted-foreground">{targetLabel(nextMilestone.target_date)}</span>
                      {isPastDue(nextMilestone) && <span className="text-amber-700">past due</span>}
                    </div>
                  </div>
                ) : milestones.length > 0 ? (
                  <p className="text-sm text-rag-completed">All milestones complete.</p>
                ) : (
                  <p className="text-sm text-muted-foreground">No milestones recorded.</p>
                )}
              </section>
            </aside>
          </div>
        </TabsContent>

        {/* Milestones */}
        <TabsContent value="milestones" className="mt-6">
          <section className={CARD}>
            <div className="flex flex-col gap-4 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-[15px] font-medium text-foreground">
                    {completed} of {milestones.length} complete
                  </span>
                  {pastDueCount > 0 && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-amber-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                      {pastDueCount} past target
                    </span>
                  )}
                </div>
                <MilestoneBar milestones={milestones} className="max-w-md" />
              </div>
              {canManage && (
                <MilestoneFormDialog
                  initiativeId={id}
                  trigger={
                    <Button size="sm" variant="outline" className="h-9 shrink-0 rounded-lg">
                      <Plus className="h-4 w-4" />
                      Add milestone
                    </Button>
                  }
                  onSaved={refetchMilestones}
                />
              )}
            </div>

            {loadingMilestones && (
              <div className="space-y-4 p-5">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            )}

            {!loadingMilestones && milestones.length === 0 && (
              <p className="px-5 py-12 text-center text-sm text-muted-foreground">
                No milestones recorded for this initiative.
              </p>
            )}

            {!loadingMilestones && milestones.length > 0 && (
              <ol className="px-5 py-2">
                {milestones.map((m, i) => {
                  const pastDue = isPastDue(m);
                  const isNext = nextMilestone?.id === m.id;
                  const last = i === milestones.length - 1;
                  return (
                    <li key={m.id} className="group/ms relative flex gap-4">
                      {!last && (
                        // Connector from this node down to the next one (which
                        // sits 14px into the next row), drawn behind the nodes.
                        <span
                          aria-hidden="true"
                          className={cn(
                            'absolute bottom-[-14px] left-[11px] top-[38px] w-0.5',
                            m.status === 'Completed' ? 'bg-rag-completed/40' : 'bg-border',
                          )}
                        />
                      )}
                      <div className="relative pt-3.5">
                        <StepNode status={m.status} />
                      </div>
                      <div
                        className={cn(
                          'mb-1 flex min-w-0 flex-1 flex-col gap-2 rounded-lg px-3 py-3 transition-colors sm:flex-row sm:items-start sm:justify-between',
                          isNext ? 'bg-muted/50' : 'hover:bg-muted/30',
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs tabular-nums text-muted-foreground">{m.sequence}</span>
                            <span
                              className={cn(
                                'text-sm leading-snug',
                                m.status === 'Completed' ? 'text-muted-foreground' : 'font-medium text-foreground',
                              )}
                            >
                              {m.title}
                            </span>
                            {isNext && (
                              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                                Next
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                            <StatusLabel status={m.status} className="text-xs" />
                            <span className="text-muted-foreground">{targetLabel(m.target_date)}</span>
                            {pastDue && (
                              <span className="inline-flex items-center gap-1.5 text-amber-700">
                                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                                past due
                              </span>
                            )}
                          </div>
                          {m.challenges && (
                            <p className="mt-2 text-sm text-muted-foreground">
                              <span className="text-foreground">Challenges:</span> {m.challenges}
                            </p>
                          )}
                          {m.upcoming_milestone && (
                            <p className="mt-1 text-sm text-muted-foreground">
                              <span className="text-foreground">Upcoming:</span> {m.upcoming_milestone}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-0.5 transition-opacity sm:opacity-0 sm:group-hover/ms:opacity-100 sm:group-focus-within/ms:opacity-100">
                          <MilestoneHistoryDialog
                            initiativeId={id}
                            milestoneId={m.id}
                            title={m.title}
                            trigger={
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                title="Milestone history"
                                aria-label={`History of ${m.title}`}
                              >
                                <History className="h-3.5 w-3.5" />
                              </Button>
                            }
                          />
                          {canManage && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                  aria-label={`Manage ${m.title}`}
                                >
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-44">
                                <MilestoneFormDialog
                                  initiativeId={id}
                                  milestone={m}
                                  trigger={
                                    <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                                      <Pencil className="h-3.5 w-3.5" /> Edit
                                    </DropdownMenuItem>
                                  }
                                  onSaved={refetchMilestones}
                                />
                                <DropdownMenuSeparator />
                                <ConfirmActionDialog
                                  trigger={
                                    <DropdownMenuItem
                                      onSelect={(e) => e.preventDefault()}
                                      className="text-destructive focus:text-destructive"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" /> Delete
                                    </DropdownMenuItem>
                                  }
                                  title={`Delete "${m.title}"?`}
                                  description="This permanently removes the milestone. This can't be undone."
                                  confirmLabel="Delete"
                                  destructive
                                  successMessage="Milestone deleted."
                                  onConfirm={() => api.milestones.remove(id, m.id)}
                                  onDone={refetchMilestones}
                                />
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}

            {milestones.length > 0 && (
              <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
                Target dates are approximate. Most come from month-level TWG deck labels, so they show as a month;
                an exact day is shown only where the deck gave one.
              </p>
            )}
          </section>
        </TabsContent>

        {/* History */}
        <TabsContent value="history" className="mt-6">
          {loadingUpdates && (
            <div className="space-y-4">
              {Array.from({ length: 2 }).map((_, i) => (
                <Skeleton key={i} className="h-28 w-full rounded-xl" />
              ))}
            </div>
          )}

          {!loadingUpdates && updates?.length === 0 && (
            <div className={cn(CARD, 'py-12 text-center text-sm text-muted-foreground')}>No updates submitted yet.</div>
          )}

          {!loadingUpdates && updates && updates.length > 0 && <UpdateTimeline updates={updates} initiativeId={id} />}
        </TabsContent>
      </Tabs>
    </div>
  );
}
