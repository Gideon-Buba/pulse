import type { JSX } from 'react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Archive,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ListChecks,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';
import { api } from '@/lib/api';
import { ApiError } from '@/lib/api-client';
import { useApiQuery } from '@/hooks/use-api-query';
import { useAuth } from '@/context/auth-context';
import { formatDate } from '@/lib/format';
import { STALE_AFTER_DAYS, agoLabel, daysSince, isOverdue } from '@/lib/freshness';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { StatusMixBar, type StatusCounts } from '@/components/status-mix-bar';
import { STATUS_DOT, STATUS_RANK, STATUS_TEXT } from '@/lib/status';
import { WorkstreamFormDialog } from '@/components/workstream-form-dialog';
import { ConfirmActionDialog } from '@/components/confirm-action-dialog';
import type { Initiative, Workstream } from '@/types/api';


const LEGEND: { key: keyof StatusCounts; label: string; dot: string }[] = [
  { key: 'delayed_at_risk', label: 'at risk', dot: 'bg-rag-delayed' },
  { key: 'in_progress', label: 'in progress', dot: 'bg-rag-in-progress' },
  { key: 'completed', label: 'done', dot: 'bg-rag-completed' },
  { key: 'not_started', label: 'not started', dot: 'bg-rag-not-started' },
];

interface WorkstreamStats {
  initiatives: Initiative[];
  counts: StatusCounts;
  decisions: number;
  /** Newest `update_as_at` across the workstream's initiatives (YYYY-MM-DD), or null if none. */
  lastUpdate: string | null;
  daysSinceUpdate: number | null;
}

function buildStats(initiatives: Initiative[], today: number): WorkstreamStats {
  const counts: StatusCounts = { not_started: 0, in_progress: 0, completed: 0, delayed_at_risk: 0 };
  let decisions = 0;
  let lastUpdate: string | null = null;
  for (const i of initiatives) {
    if (i.status === 'Not started') counts.not_started += 1;
    else if (i.status === 'In progress') counts.in_progress += 1;
    else if (i.status === 'Completed') counts.completed += 1;
    else counts.delayed_at_risk += 1;
    if (i.decisions_needed?.trim()) decisions += 1;
    if (i.update_as_at && (!lastUpdate || i.update_as_at > lastUpdate)) lastUpdate = i.update_as_at;
  }
  const daysSinceUpdate = lastUpdate ? daysSince(lastUpdate, today) : null;
  const sorted = [...initiatives].sort(
    (a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.title.localeCompare(b.title),
  );
  return { initiatives: sorted, counts, decisions, lastUpdate, daysSinceUpdate };
}

function isStale(stats: WorkstreamStats): boolean {
  return stats.initiatives.length > 0 && isOverdue(stats.daysSinceUpdate);
}

function Stat({
  value,
  label,
  hint,
  tone = 'default',
}: {
  value: number;
  label: string;
  hint: string;
  tone?: 'default' | 'risk' | 'warn';
}): JSX.Element {
  const flagged = tone !== 'default' && value > 0;
  return (
    <div className="px-5 py-4">
      <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
        {flagged && (
          <span className={cn('h-1.5 w-1.5 rounded-full', tone === 'risk' ? 'bg-rag-delayed' : 'bg-amber-500')} />
        )}
        {label}
      </div>
      <div className="mt-1 font-display text-[28px] font-semibold leading-none tracking-tight tabular-nums text-foreground">
        {value}
      </div>
      <div className="mt-1.5 text-xs text-muted-foreground/80">{hint}</div>
    </div>
  );
}

function StatusLegend({ counts }: { counts: StatusCounts }): JSX.Element {
  const shown = LEGEND.filter((l) => counts[l.key] > 0);
  if (shown.length === 0) return <span className="text-xs text-muted-foreground">No initiatives</span>;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
      {shown.map((l) => (
        <span key={l.key} className="inline-flex items-center gap-1.5">
          <span className={cn('h-1.5 w-1.5 rounded-full', l.dot)} />
          <span className="tabular-nums text-foreground">{counts[l.key]}</span>
          {l.label}
        </span>
      ))}
    </div>
  );
}

function LastUpdateCell({ stats }: { stats: WorkstreamStats }): JSX.Element {
  if (stats.initiatives.length === 0) return <span className="text-sm text-muted-foreground/60">—</span>;
  if (stats.lastUpdate === null || stats.daysSinceUpdate === null) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-amber-700">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
        Never updated
      </span>
    );
  }
  const stale = isStale(stats);
  return (
    <div className="leading-tight">
      <div className="text-sm tabular-nums text-foreground">{formatDate(stats.lastUpdate)}</div>
      <div className={cn('mt-1 inline-flex items-center gap-1.5 text-xs', stale ? 'text-amber-700' : 'text-muted-foreground')}>
        {stale && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
        {agoLabel(stats.daysSinceUpdate)}
      </div>
    </div>
  );
}

export default function WorkstreamsPage(): JSX.Element {
  const { user } = useAuth();
  const canManage = user?.role === 'admin' || user?.role === 'smo';
  const [tab, setTab] = useState<'active' | 'archived'>('active');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [reordering, setReordering] = useState(false);

  const {
    data: workstreams,
    loading: loadingWs,
    error: wsError,
    refetch: refetchWs,
  } = useApiQuery(() => api.workstreams.list({ includeArchived: true }), []);
  const {
    data: initiatives,
    loading: loadingInit,
    error: initError,
    refetch: refetchInit,
  } = useApiQuery(() => api.initiatives.list(), []);

  const loading = loadingWs || loadingInit;
  const error = wsError ?? initError;

  function refreshAll(): void {
    refetchWs();
    refetchInit();
  }

  const active = useMemo(
    () =>
      (workstreams ?? [])
        .filter((w) => !w.archived_at)
        .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)),
    [workstreams],
  );
  const archived = useMemo(() => (workstreams ?? []).filter((w) => w.archived_at), [workstreams]);

  const statsById = useMemo(() => {
    const today = Date.now();
    const byWs = new Map<string, Initiative[]>();
    for (const i of initiatives ?? []) {
      const list = byWs.get(i.workstream_id) ?? [];
      list.push(i);
      byWs.set(i.workstream_id, list);
    }
    const map = new Map<string, WorkstreamStats>();
    for (const w of workstreams ?? []) map.set(w.id, buildStats(byWs.get(w.id) ?? [], today));
    return map;
  }, [workstreams, initiatives]);

  const totals = useMemo(() => {
    let initiativeCount = 0;
    let atRisk = 0;
    let decisions = 0;
    let stale = 0;
    for (const w of active) {
      const s = statsById.get(w.id);
      if (!s) continue;
      initiativeCount += s.initiatives.length;
      atRisk += s.counts.delayed_at_risk;
      decisions += s.decisions;
      if (isStale(s)) stale += 1;
    }
    return { initiativeCount, atRisk, decisions, stale };
  }, [active, statsById]);

  const needle = query.trim().toLowerCase();
  const visible = (tab === 'active' ? active : archived).filter((w) => w.name.toLowerCase().includes(needle));
  // Reordering only makes sense on the full, unfiltered active list.
  const canReorder = canManage && tab === 'active' && needle === '';

  function toggle(id: string): void {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /**
   * Moves a workstream one place up or down, then renumbers the active list
   * 1..n so display order stays unambiguous even if sort_order values had
   * gaps or ties. Only rows whose position actually changed are patched.
   */
  async function move(index: number, delta: -1 | 1): Promise<void> {
    const target = index + delta;
    if (target < 0 || target >= active.length) return;
    const order = [...active];
    [order[index], order[target]] = [order[target], order[index]];
    const changes = order
      .map((w, i) => ({ w, sort_order: i + 1 }))
      .filter(({ w, sort_order }) => w.sort_order !== sort_order);
    setReordering(true);
    try {
      await Promise.all(changes.map(({ w, sort_order }) => api.workstreams.update(w.id, { sort_order })));
      refetchWs();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not reorder workstreams.');
      refetchWs();
    } finally {
      setReordering(false);
    }
  }

  async function restore(ws: Workstream): Promise<void> {
    try {
      await api.workstreams.restore(ws.id);
      toast.success(`${ws.name} restored.`);
      refreshAll();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not restore the workstream.');
    }
  }

  function renderActions(ws: Workstream, index: number, activeCount: number): JSX.Element | null {
    if (!canManage) return null;
    if (ws.archived_at) {
      return (
        <Button variant="ghost" size="sm" className="h-8 text-muted-foreground" onClick={() => void restore(ws)}>
          <RotateCcw className="h-3.5 w-3.5" />
          Restore
        </Button>
      );
    }
    const iconBtn = 'h-8 w-8 text-muted-foreground hover:text-foreground';
    return (
      // Desktop: revealed on row hover/focus to keep the list calm. Touch
      // screens have no hover, so below lg they're always visible.
      <div className="flex items-center transition-opacity lg:opacity-0 lg:group-hover/row:opacity-100 lg:group-focus-within/row:opacity-100">
        {canReorder && (
          <>
            <Button
              variant="ghost"
              size="icon"
              className={iconBtn}
              disabled={reordering || index === 0}
              onClick={() => void move(index, -1)}
              aria-label={`Move ${ws.name} up`}
              title="Move up"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className={iconBtn}
              disabled={reordering || index === active.length - 1}
              onClick={() => void move(index, 1)}
              aria-label={`Move ${ws.name} down`}
              title="Move down"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </Button>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className={iconBtn} aria-label={`Manage ${ws.name}`}>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <WorkstreamFormDialog
              workstream={ws}
              trigger={
                <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                  <Pencil className="h-3.5 w-3.5" /> Rename
                </DropdownMenuItem>
              }
              onSaved={refreshAll}
            />
            <DropdownMenuItem asChild>
              <Link to={`/initiatives?workstream=${ws.id}`}>
                <ListChecks className="h-3.5 w-3.5" /> Open initiatives
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {activeCount > 0 ? (
              // The API refuses to archive a workstream with active
              // initiatives; say so up front rather than letting it fail.
              <DropdownMenuItem disabled className="items-start">
                <Archive className="mt-0.5 h-3.5 w-3.5" />
                <span>
                  Archive
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Has {activeCount} active initiative{activeCount === 1 ? '' : 's'}: move or archive{' '}
                    {activeCount === 1 ? 'it' : 'them'} first
                  </span>
                </span>
              </DropdownMenuItem>
            ) : (
              <ConfirmActionDialog
                trigger={
                  <DropdownMenuItem
                    onSelect={(e) => e.preventDefault()}
                    className="text-destructive focus:text-destructive"
                  >
                    <Archive className="h-3.5 w-3.5" /> Archive
                  </DropdownMenuItem>
                }
                title={`Archive ${ws.name}?`}
                description="It'll be hidden from lists but not deleted, and you can restore it later."
                confirmLabel="Archive"
                destructive
                successMessage="Workstream archived."
                onConfirm={() => api.workstreams.archive(ws.id)}
                onDone={refreshAll}
              />
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }

  function renderExpanded(ws: Workstream, stats: WorkstreamStats): JSX.Element {
    return (
      <div className="pb-4 pl-4 pr-4 sm:pl-[68px] sm:pr-6">
        {stats.initiatives.length === 0 ? (
          <p className="py-2 text-sm text-muted-foreground">No active initiatives in this workstream.</p>
        ) : (
          <ul className="overflow-hidden rounded-lg bg-muted/50">
            {stats.initiatives.map((i) => (
              <li key={i.id} className="border-b border-border/60 last:border-b-0">
                <Link
                  to={`/initiatives/${i.id}`}
                  className="group/item flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm transition-colors hover:bg-muted"
                >
                  <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', STATUS_DOT[i.status])} title={i.status} />
                  <span className="min-w-0 flex-1 text-foreground">{i.title}</span>
                  {i.decisions_needed?.trim() && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-amber-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                      Decision needed
                    </span>
                  )}
                  {i.l_gate_stage && (
                    <span className="w-6 text-xs tabular-nums text-muted-foreground">{i.l_gate_stage}</span>
                  )}
                  <span className="w-24 text-right text-xs tabular-nums text-muted-foreground">
                    {i.update_as_at ? formatDate(i.update_as_at) : 'No update'}
                  </span>
                  <span className={cn('w-28 text-right text-xs', STATUS_TEXT[i.status])}>{i.status}</span>
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50 transition-transform group-hover/item:translate-x-0.5 group-hover/item:text-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Link
          to={`/initiatives?workstream=${ws.id}`}
          className="mt-2.5 inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          Open in Initiatives <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
    );
  }

  const GRID = 'lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1.6fr)_110px_130px_112px]';

  return (
    <div className="space-y-8">
      <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
        How each workstream is tracking, what needs a decision, and who has gone quiet. Updates are due
        fortnightly; anything older than {STALE_AFTER_DAYS} days is flagged.
      </p>

      {error && <div className="rounded-md bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div>}

      <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.04)] lg:grid-cols-5 lg:divide-x lg:divide-border [&>*]:border-border max-lg:[&>*]:border-b max-lg:[&>*:nth-child(odd)]:border-r max-lg:[&>*:last-child]:col-span-2 max-lg:[&>*:last-child]:border-0">
        {loading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="px-5 py-4">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-2 h-7 w-10" />
              <Skeleton className="mt-2 h-3 w-24" />
            </div>
          ))
        ) : (
          <>
            <Stat
              value={active.length}
              label="Workstreams"
              hint={archived.length > 0 ? `${archived.length} archived` : 'all active'}
            />
            <Stat value={totals.initiativeCount} label="Initiatives" hint="in active workstreams" />
            <Stat value={totals.atRisk} label="Delayed / at risk" hint="initiatives" tone="risk" />
            <Stat value={totals.decisions} label="Decisions pending" hint="need TWG steer" tone="warn" />
            <Stat
              value={totals.stale}
              label="Overdue updates"
              hint={`none in ${STALE_AFTER_DAYS}+ days`}
              tone="warn"
            />
          </>
        )}
      </div>

      <section className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex self-start rounded-lg bg-muted p-1" role="tablist">
            {(['active', 'archived'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn(
                  'rounded-md px-3 py-1 text-sm transition-all',
                  tab === t
                    ? 'bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(16,24,40,0.08)]'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t === 'active' ? 'Active' : 'Archived'}
                <span className="ml-1.5 tabular-nums text-muted-foreground">
                  {t === 'active' ? active.length : archived.length}
                </span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <div className="relative w-full sm:w-60">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search"
                className="h-9 rounded-lg border-border/80 bg-card pl-8 text-sm shadow-none"
                aria-label="Search workstreams"
              />
            </div>
            {canManage && (
              <WorkstreamFormDialog
                trigger={
                  <Button size="sm" className="h-9 shrink-0 rounded-lg">
                    <Plus className="h-4 w-4" />
                    New workstream
                  </Button>
                }
                onSaved={refreshAll}
              />
            )}
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          <div
            className={cn(
              'hidden items-center gap-6 border-b border-border px-6 py-3 text-xs text-muted-foreground lg:grid',
              GRID,
            )}
          >
            <span className="pl-11">Workstream</span>
            <span>Status</span>
            <span>Decisions</span>
            <span>Last update</span>
            <span className="sr-only">Actions</span>
          </div>

          {loading &&
            Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 border-b border-border/60 px-6 py-5 last:border-b-0">
                <Skeleton className="h-4 w-6" />
                <Skeleton className="h-4 w-48" />
                <Skeleton className="ml-auto h-1.5 w-64" />
              </div>
            ))}

          {!loading && visible.length === 0 && (
            <div className="px-6 py-16 text-center text-sm text-muted-foreground">
              {needle
                ? `No ${tab} workstream matches “${query.trim()}”.`
                : tab === 'archived'
                  ? 'Nothing archived.'
                  : 'No workstreams yet.'}
            </div>
          )}

          {!loading &&
            visible.map((ws) => {
              const stats = statsById.get(ws.id) ?? buildStats([], Date.now());
              const isOpen = expanded.has(ws.id);
              const index = active.findIndex((w) => w.id === ws.id);
              const isArchived = ws.archived_at !== null;
              return (
                <div
                  key={ws.id}
                  className={cn(
                    'group/row border-b border-border/60 transition-colors last:border-b-0',
                    isOpen ? 'bg-muted/20' : 'hover:bg-muted/30',
                  )}
                >
                  <div
                    className={cn(
                      'grid grid-cols-1 items-center gap-3 px-4 py-4 sm:px-6 lg:gap-6',
                      GRID,
                      isArchived && 'opacity-70',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => toggle(ws.id)}
                      className="flex min-w-0 items-center gap-4 text-left"
                      aria-expanded={isOpen}
                    >
                      <span className="w-7 shrink-0 text-right font-display text-sm tabular-nums text-muted-foreground/70">
                        {isArchived ? <Archive className="ml-auto h-3.5 w-3.5" /> : String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[15px] font-medium leading-snug text-foreground">{ws.name}</span>
                        <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                          {stats.initiatives.length} initiative{stats.initiatives.length === 1 ? '' : 's'}
                          {isArchived && ws.archived_at && <> · archived {formatDate(ws.archived_at)}</>}
                          <ChevronDown
                            className={cn(
                              'h-3 w-3 text-muted-foreground/60 transition-transform duration-200',
                              isOpen && 'rotate-180',
                            )}
                          />
                        </span>
                      </span>
                    </button>

                    <div className="space-y-2 pl-11 lg:pl-0">
                      <StatusMixBar counts={stats.counts} className="h-1.5" />
                      <StatusLegend counts={stats.counts} />
                    </div>

                    <div className="flex items-center gap-2 pl-11 text-sm lg:pl-0">
                      <span className="text-xs text-muted-foreground lg:hidden">Decisions</span>
                      {stats.decisions > 0 ? (
                        <span className="inline-flex items-center gap-1.5 text-amber-700">
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                          <span className="tabular-nums">{stats.decisions}</span> pending
                        </span>
                      ) : (
                        <span className="text-muted-foreground/60">—</span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pl-11 lg:block lg:pl-0">
                      <span className="text-xs text-muted-foreground lg:hidden">Last update</span>
                      <LastUpdateCell stats={stats} />
                    </div>

                    <div className="flex justify-start pl-9 lg:justify-end lg:pl-0">{renderActions(ws, index, stats.initiatives.length)}</div>
                  </div>
                  {isOpen && renderExpanded(ws, stats)}
                </div>
              );
            })}
        </div>
      </section>
    </div>
  );
}
