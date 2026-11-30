import type { JSX } from 'react';
import { History } from 'lucide-react';
import { StatusTransition } from '@/components/status-transition';
import { STATUS_DOT } from '@/lib/status';
import { MilestoneHistoryDialog } from '@/components/milestone-history-dialog';
import { formatDate, formatDateTime, roleLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { InitiativeUpdate, UpdateMilestoneEntry } from '@/types/api';

interface Annotated {
  update: InitiativeUpdate;
  /** True when a later submission on the same day replaced this one on the snapshot. */
  superseded: boolean;
  targetChanged: boolean;
  actualChanged: boolean;
}

/**
 * Works out, chronologically, which submissions were superseded and whether
 * target/actual actually moved. Null target/actual means "unchanged" (the
 * trigger coalesces), so a change is only a non-null value that differs from
 * the last non-null one.
 */
function annotate(updatesNewestFirst: InitiativeUpdate[]): Annotated[] {
  const chronological = [...updatesNewestFirst].reverse();
  let lastTarget: string | null = null;
  let lastActual: string | null = null;
  const annotated = chronological.map((update, i): Annotated => {
    const next = chronological[i + 1];
    const result: Annotated = {
      update,
      superseded: next !== undefined && next.update_date === update.update_date,
      targetChanged: update.target !== null && update.target !== lastTarget,
      actualChanged: update.actual !== null && update.actual !== lastActual,
    };
    lastTarget = update.target ?? lastTarget;
    lastActual = update.actual ?? lastActual;
    return result;
  });
  return annotated.reverse();
}

function MilestoneEntryRow({
  entry,
  initiativeId,
}: {
  entry: UpdateMilestoneEntry;
  initiativeId: string;
}): JSX.Element {
  return (
    <li className="px-3 py-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 text-sm text-foreground">
          {entry.milestone_title}
          {entry.is_current && <span className="ml-2 text-xs text-muted-foreground">current</span>}
        </div>
        <div className="flex items-center gap-1">
          <StatusTransition from={entry.previous_status} to={entry.status} />
          {entry.milestone_id && (
            <MilestoneHistoryDialog
              initiativeId={initiativeId}
              milestoneId={entry.milestone_id}
              title={entry.milestone_title}
              trigger={
                <button
                  type="button"
                  className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  title="Milestone history"
                >
                  <History className="h-3.5 w-3.5" />
                </button>
              }
            />
          )}
        </div>
      </div>
      {entry.note && <p className="mt-1 text-sm text-muted-foreground">{entry.note}</p>}
      {entry.challenges && (
        <p className="mt-1 text-xs text-muted-foreground">Challenges: {entry.challenges}</p>
      )}
    </li>
  );
}

function ValueChange({ label, value, changed }: { label: string; value: string; changed: boolean }): JSX.Element {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {label}
        {changed && <span className="rounded bg-muted px-1 py-px text-[10px] font-medium text-foreground">changed</span>}
      </div>
      <div className="mt-0.5 text-sm text-foreground">{value}</div>
    </div>
  );
}

export function UpdateTimeline({
  updates,
  initiativeId,
}: {
  updates: InitiativeUpdate[];
  initiativeId: string;
}): JSX.Element {
  return (
    <ol className="relative">
      {annotate(updates).map(({ update: u, superseded, targetChanged, actualChanged }, index, all) => (
        <li key={u.id} className={cn('relative pb-8 pl-8 last:pb-0', superseded && 'opacity-60')}>
          {index < all.length - 1 && (
            <span className="absolute bottom-0 left-[5px] top-4 w-px bg-border" aria-hidden="true" />
          )}
          <span
            className={cn(
              'absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full ring-4 ring-background',
              STATUS_DOT[u.status],
            )}
          />
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-medium text-foreground">{formatDate(u.update_date)}</span>
                {index === 0 && !superseded && (
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                    Latest
                  </span>
                )}
                {superseded && (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                    Superseded the same day
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {u.submitter ? `${u.submitter.full_name} · ${roleLabel(u.submitter.role)}` : 'Imported from TWG deck'}
                {u.submitter && <> · {formatDateTime(u.created_at)}</>}
              </div>
            </div>
            <StatusTransition from={u.previous_status} to={u.status} />
          </div>

          <div className="mt-3 rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
            <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">{u.latest_update}</p>

            {(u.target || u.actual) && (
              <div className="mt-4 grid grid-cols-1 gap-4 border-t border-border/60 pt-3 sm:grid-cols-2">
                {u.target && <ValueChange label="Target" value={u.target} changed={targetChanged} />}
                {u.actual && <ValueChange label="Actual" value={u.actual} changed={actualChanged} />}
              </div>
            )}

            {u.decisions_needed && (
              <div className="mt-4 flex gap-2.5 rounded-lg bg-amber-50 px-3 py-2.5 text-sm">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                <div>
                  <span className="font-medium text-amber-900">Decision needed</span>
                  <p className="mt-0.5 text-amber-900/90">{u.decisions_needed}</p>
                </div>
              </div>
            )}

            {u.milestones.length > 0 && (
              <div className="mt-4">
                <div className="mb-1.5 text-xs text-muted-foreground">Milestones reported ({u.milestones.length})</div>
                <ul className="divide-y divide-border/60 rounded-lg bg-muted/40">
                  {u.milestones.map((entry) => (
                    <MilestoneEntryRow key={entry.id} entry={entry} initiativeId={initiativeId} />
                  ))}
                </ul>
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
