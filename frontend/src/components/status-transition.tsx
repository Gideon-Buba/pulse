import type { JSX } from 'react';
import { ArrowRight } from 'lucide-react';
import { StatusLabel } from '@/components/status-label';
import type { RagStatus } from '@/types/api';

/** "In progress → Delayed/at risk" when the status moved; a single label when it didn't. */
export function StatusTransition({
  from,
  to,
}: {
  from: RagStatus | null;
  to: RagStatus;
}): JSX.Element {
  if (!from || from === to) return <StatusLabel status={to} />;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <StatusLabel status={from} className="opacity-55" />
      <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-label="changed to" />
      <StatusLabel status={to} />
    </span>
  );
}
