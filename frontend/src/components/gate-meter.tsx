import type { JSX } from 'react';
import { cn } from '@/lib/utils';
import { L_GATES, type LGate } from '@/types/api';

/** L0–L5 as a row of six pips, filled up to the current gate. */
export function GateMeter({ gate, size = 'sm' }: { gate: LGate | null; size?: 'sm' | 'md' }): JSX.Element {
  if (!gate) return <span className="text-sm text-muted-foreground/60">—</span>;
  const reached = L_GATES.indexOf(gate);
  return (
    <div className="flex items-center gap-2" title={`L-gate stage ${gate} of L5`}>
      <span className={cn('tabular-nums text-foreground', size === 'md' ? 'w-6 text-sm font-medium' : 'w-5 text-xs')}>
        {gate}
      </span>
      <span className={cn('flex', size === 'md' ? 'gap-1' : 'gap-0.5')} aria-hidden="true">
        {L_GATES.map((g, i) => (
          <span
            key={g}
            className={cn(
              'rounded-full',
              size === 'md' ? 'h-3.5 w-1.5' : 'h-2.5 w-1',
              i <= reached ? 'bg-foreground/70' : 'bg-border',
            )}
          />
        ))}
      </span>
    </div>
  );
}
