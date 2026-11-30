import type { JSX } from 'react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Archive, ChevronRight, MoreHorizontal, Plus, RotateCcw, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { ApiError } from '@/lib/api-client';
import { useApiQuery } from '@/hooks/use-api-query';
import { useAuth } from '@/context/auth-context';
import { formatDate } from '@/lib/format';
import { agoLabel, daysSince, isOverdue } from '@/lib/freshness';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CreateInitiativeDialog } from '@/components/create-initiative-dialog';
import { ConfirmActionDialog } from '@/components/confirm-action-dialog';
import { GateMeter } from '@/components/gate-meter';
import { STATUS_DOT, STATUS_RANK } from '@/lib/status';
import { StatusLabel } from '@/components/status-label';
import { RAG_STATUSES, type Initiative, type RagStatus } from '@/types/api';

const ALL = '__all__';

type SortKey = 'workstream' | 'urgency' | 'updated' | 'title';

const SORT_LABELS: Record<SortKey, string> = {
  workstream: 'Workstream',
  urgency: 'Most urgent',
  updated: 'Least recently updated',
  title: 'Title (A–Z)',
};

/** Shorter labels for the filter strip. */
const STATUS_SHORT: Record<RagStatus, string> = {
  'Delayed/at risk': 'At risk',
  'In progress': 'In progress',
  'Not started': 'Not started',
  Completed: 'Completed',
};

const GRID = 'lg:grid-cols-[minmax(0,2.4fr)_minmax(0,1.1fr)_96px_120px_136px_72px]';

function isStatus(value: string | null): value is RagStatus {
  return value !== null && (RAG_STATUSES as string[]).includes(value);
}

function UpdatedCell({ asAt }: { asAt: string | null }): JSX.Element {
  if (!asAt) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-amber-700">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
        Never
      </span>
    );
  }
  const days = daysSince(asAt);
  const overdue = isOverdue(days);
  return (
    <div className="leading-tight">
      <div className="text-sm tabular-nums text-foreground">{formatDate(asAt)}</div>
      <div className={cn('mt-1 inline-flex items-center gap-1.5 text-xs', overdue ? 'text-amber-700' : 'text-muted-foreground')}>
        {overdue && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
        {agoLabel(days)}
      </div>
    </div>
  );
}

export default function InitiativesListPage(): JSX.Element {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const canManage = user?.role === 'admin' || user?.role === 'smo';

  // Filters live in the URL so links like /initiatives?workstream=… (from
  // the Workstreams page) and the browser back button both work.
  const workstreamFilter = params.get('workstream') ?? ALL;
  const rawStatus = params.get('status');
  const statusFilter: RagStatus | typeof ALL = isStatus(rawStatus) ? rawStatus : ALL;
  const tab: 'active' | 'archived' = params.get('view') === 'archived' ? 'archived' : 'active';
  const decisionsOnly = params.get('decisions') === '1';
  const sort: SortKey = (params.get('sort') as SortKey | null) ?? 'workstream';
  const [query, setQuery] = useState('');

  const { data: workstreams } = useApiQuery(() => api.workstreams.list({ includeArchived: true }), []);
  const {
    data: initiatives,
    loading,
    error,
    refetch,
  } = useApiQuery(() => api.initiatives.list({ includeArchived: true }), []);

  const workstreamById = useMemo(() => new Map((workstreams ?? []).map((w) => [w.id, w])), [workstreams]);
  const activeWorkstreams = useMemo(
    () => (workstreams ?? []).filter((w) => !w.archived_at).sort((a, b) => a.sort_order - b.sort_order),
    [workstreams],
  );

  function setParam(key: string, value: string | null): void {
    const next = new URLSearchParams(params);
    if (value === null || value === ALL) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  }

  const inTab = useMemo(
    () => (initiatives ?? []).filter((i) => (tab === 'archived' ? i.archived_at !== null : i.archived_at === null)),
    [initiatives, tab],
  );

  // Everything except the status filter — so the status strip's counts show
  // what each status choice would give you.
  const needle = query.trim().toLowerCase();
  const preStatus = useMemo(
    () =>
      inTab.filter(
        (i) =>
          (workstreamFilter === ALL || i.workstream_id === workstreamFilter) &&
          (!decisionsOnly || Boolean(i.decisions_needed?.trim())) &&
          (needle === '' || i.title.toLowerCase().includes(needle)),
      ),
    [inTab, workstreamFilter, decisionsOnly, needle],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<RagStatus, number> = {
      'Delayed/at risk': 0,
      'In progress': 0,
      'Not started': 0,
      Completed: 0,
    };
    for (const i of preStatus) counts[i.status] += 1;
    return counts;
  }, [preStatus]);

  const decisionCount = useMemo(
    () =>
      inTab.filter(
        (i) => Boolean(i.decisions_needed?.trim()) && (workstreamFilter === ALL || i.workstream_id === workstreamFilter),
      ).length,
    [inTab, workstreamFilter],
  );

  const rows = useMemo(() => {
    const filtered = preStatus.filter((i) => statusFilter === ALL || i.status === statusFilter);
    const wsOrder = (i: Initiative): number => workstreamById.get(i.workstream_id)?.sort_order ?? Number.MAX_SAFE_INTEGER;
    const byUrgency = (a: Initiative, b: Initiative): number => STATUS_RANK[a.status] - STATUS_RANK[b.status];
    const byTitle = (a: Initiative, b: Initiative): number => a.title.localeCompare(b.title);
    const byUpdated = (a: Initiative, b: Initiative): number =>
      (a.update_as_at ?? '').localeCompare(b.update_as_at ?? '');
    return [...filtered].sort((a, b) => {
      switch (sort) {
        case 'urgency':
          return byUrgency(a, b) || byUpdated(a, b) || byTitle(a, b);
        case 'updated':
          return byUpdated(a, b) || byUrgency(a, b) || byTitle(a, b);
        case 'title':
          return byTitle(a, b);
        default:
          return wsOrder(a) - wsOrder(b) || byUrgency(a, b) || byTitle(a, b);
      }
    });
  }, [preStatus, statusFilter, sort, workstreamById]);

  const activeCount = (initiatives ?? []).filter((i) => !i.archived_at).length;
  const archivedCount = (initiatives ?? []).length - activeCount;
  const filtersOn = workstreamFilter !== ALL || statusFilter !== ALL || decisionsOnly || needle !== '';

  async function restore(init: Initiative): Promise<void> {
    try {
      await api.initiatives.restore(init.id);
      toast.success('Initiative restored.');
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not restore the initiative.');
    }
  }

  function clearFilters(): void {
    setQuery('');
    const next = new URLSearchParams(params);
    ['workstream', 'status', 'decisions'].forEach((k) => next.delete(k));
    setParams(next, { replace: true });
  }

  const strip: { value: RagStatus | typeof ALL; label: string; count: number; dot?: string }[] = [
    { value: ALL, label: 'All', count: preStatus.length },
    ...(['Delayed/at risk', 'In progress', 'Not started', 'Completed'] as RagStatus[]).map((s) => ({
      value: s,
      label: STATUS_SHORT[s],
      count: statusCounts[s],
      dot: STATUS_DOT[s],
    })),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Every TWG initiative, with where it sits on the L-gate path and when it was last updated. Select one
          to see its milestones and history, or to submit an update.
        </p>
        {canManage && (
          <CreateInitiativeDialog
            trigger={
              <Button size="sm" className="h-9 shrink-0 self-start rounded-lg">
                <Plus className="h-4 w-4" />
                New initiative
              </Button>
            }
            workstreams={activeWorkstreams}
            defaultWorkstreamId={workstreamFilter !== ALL ? workstreamFilter : undefined}
            onCreated={refetch}
          />
        )}
      </div>

      {error && <div className="rounded-md bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div>}

      {/* Status strip: overview and filter in one. */}
      <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:grid-cols-5">
        {strip.map((s, i) => {
          const selected = statusFilter === s.value;
          return (
            <button
              key={s.value}
              type="button"
              onClick={() => setParam('status', s.value)}
              aria-pressed={selected}
              className={cn(
                'relative border-border px-5 py-3.5 text-left transition-colors hover:bg-muted/40',
                i > 0 && 'sm:border-l',
                i < strip.length - 1 && 'max-sm:border-b',
                i % 2 === 0 && i < strip.length - 1 && 'max-sm:border-r',
                i === strip.length - 1 && 'max-sm:col-span-2',
                selected && 'bg-muted/50',
              )}
            >
              {selected && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />}
              <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                {s.dot && <span className={cn('h-1.5 w-1.5 rounded-full', s.dot)} />}
                {s.label}
              </span>
              <span className="mt-1 block font-display text-2xl font-semibold leading-none tracking-tight tabular-nums text-foreground">
                {loading ? '–' : s.count}
              </span>
            </button>
          );
        })}
      </div>

      <section className="space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-muted p-1" role="tablist">
              {(['active', 'archived'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setParam('view', t === 'active' ? null : 'archived')}
                  className={cn(
                    'rounded-md px-3 py-1 text-sm transition-all',
                    tab === t
                      ? 'bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(16,24,40,0.08)]'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t === 'active' ? 'Active' : 'Archived'}
                  <span className="ml-1.5 tabular-nums text-muted-foreground">
                    {t === 'active' ? activeCount : archivedCount}
                  </span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setParam('decisions', decisionsOnly ? null : '1')}
              aria-pressed={decisionsOnly}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm transition-colors',
                decisionsOnly
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : 'border-border/80 bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Decision needed
              <span className="tabular-nums opacity-70">{decisionCount}</span>
            </button>
            {filtersOn && (
              <button
                type="button"
                onClick={clearFilters}
                className="px-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                Clear filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-48">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search"
                className="h-9 rounded-lg border-border/80 bg-card pl-8 text-sm shadow-none"
                aria-label="Search initiatives"
              />
            </div>
            <Select value={workstreamFilter} onValueChange={(v) => setParam('workstream', v)}>
              <SelectTrigger className="h-9 w-48 rounded-lg border-border/80 bg-card text-sm shadow-none">
                <SelectValue placeholder="Workstream" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All workstreams</SelectItem>
                {activeWorkstreams.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={sort} onValueChange={(v) => setParam('sort', v === 'workstream' ? null : v)}>
              <SelectTrigger
                className="h-9 w-52 rounded-lg border-border/80 bg-card text-sm shadow-none"
                aria-label="Sort initiatives"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    Sort: {SORT_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          <div
            className={cn(
              'hidden items-center gap-6 border-b border-border px-6 py-3 text-xs text-muted-foreground lg:grid',
              GRID,
            )}
          >
            <span>Initiative</span>
            <span>Workstream</span>
            <span>L-gate</span>
            <span>Status</span>
            <span>Last update</span>
            <span className="text-right tabular-nums">{loading ? '' : `${rows.length} shown`}</span>
          </div>

          {loading &&
            Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-center gap-6 border-b border-border/60 px-6 py-5 last:border-b-0">
                <Skeleton className="h-4 w-80" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="ml-auto h-4 w-24" />
              </div>
            ))}

          {!loading && rows.length === 0 && (
            <div className="px-6 py-16 text-center">
              <p className="text-sm text-muted-foreground">
                {tab === 'archived' && !filtersOn ? 'Nothing archived.' : 'No initiatives match these filters.'}
              </p>
              {filtersOn && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-2 text-sm text-primary underline-offset-4 hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>
          )}

          {!loading &&
            rows.map((init) => {
              const ws = workstreamById.get(init.workstream_id);
              const archived = init.archived_at !== null;
              const decision = Boolean(init.decisions_needed?.trim());
              return (
                <div
                  key={init.id}
                  className="group/row relative border-b border-border/60 transition-colors last:border-b-0 hover:bg-muted/30"
                >
                  <div className={cn('grid grid-cols-1 items-center gap-2 px-4 py-4 sm:px-6 lg:gap-6', GRID)}>
                    <div className="min-w-0">
                      {archived ? (
                        <span className="text-[15px] font-medium leading-snug text-muted-foreground">{init.title}</span>
                      ) : (
                        // Stretched link: the whole row is clickable, while the
                        // action buttons (z-10) stay independently clickable.
                        <Link
                          to={`/initiatives/${init.id}`}
                          className="text-[15px] font-medium leading-snug text-foreground after:absolute after:inset-0 after:content-['']"
                        >
                          {init.title}
                        </Link>
                      )}
                      {(decision || archived) && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          {decision && (
                            <span className="inline-flex items-center gap-1.5 text-amber-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                              Decision needed
                            </span>
                          )}
                          {archived && init.archived_at && (
                            <span className="text-muted-foreground">Archived {formatDate(init.archived_at)}</span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="text-sm text-muted-foreground">{ws?.name ?? '—'}</div>

                    <div className="flex items-center gap-3 lg:block">
                      <span className="text-xs text-muted-foreground lg:hidden">L-gate</span>
                      <GateMeter gate={init.l_gate_stage} />
                    </div>

                    <div>
                      <StatusLabel status={init.status} />
                    </div>

                    <div className="flex items-center gap-3 lg:block">
                      <span className="text-xs text-muted-foreground lg:hidden">Last update</span>
                      <UpdatedCell asAt={init.update_as_at} />
                    </div>

                    <div className="relative z-10 flex items-center justify-start gap-0.5 lg:justify-end">
                      {canManage && archived && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 text-muted-foreground"
                          onClick={() => void restore(init)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Restore
                        </Button>
                      )}
                      {canManage && !archived && (
                        <div className="transition-opacity lg:opacity-0 lg:group-hover/row:opacity-100 lg:group-focus-within/row:opacity-100">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                aria-label={`Manage ${init.title}`}
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-44">
                              <ConfirmActionDialog
                                trigger={
                                  <DropdownMenuItem
                                    onSelect={(e) => e.preventDefault()}
                                    className="text-destructive focus:text-destructive"
                                  >
                                    <Archive className="h-3.5 w-3.5" /> Archive
                                  </DropdownMenuItem>
                                }
                                title={`Archive "${init.title}"?`}
                                description="It'll be hidden from lists but not deleted — milestones and update history are kept, and you can restore it later."
                                confirmLabel="Archive"
                                destructive
                                successMessage="Initiative archived."
                                onConfirm={() => api.initiatives.archive(init.id)}
                                onDone={refetch}
                              />
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      )}
                      {!archived && (
                        <ChevronRight className="hidden h-4 w-4 text-muted-foreground/40 transition-transform group-hover/row:translate-x-0.5 group-hover/row:text-foreground lg:block" />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
        </div>
      </section>
    </div>
  );
}
