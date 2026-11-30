import type { JSX } from 'react';
import { cn } from '@/lib/utils';
import { STATUS_DOT, STATUS_TEXT } from '@/lib/status';
import type { RagStatus } from '@/types/api';

/** The app's quiet RAG treatment: a coloured dot plus coloured text, no pill. */
export function StatusLabel({ status, className }: { status: RagStatus; className?: string }): JSX.Element {
  return (
    <span className={cn('inline-flex items-center gap-2 text-sm', STATUS_TEXT[status], className)}>
      <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', STATUS_DOT[status])} />
      {status}
    </span>
  );
}
