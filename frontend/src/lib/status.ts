import type { RagStatus } from '@/types/api';

/** The app's quiet RAG treatment: a coloured dot plus coloured text, no pill. */
export const STATUS_DOT: Record<RagStatus, string> = {
  'Delayed/at risk': 'bg-rag-delayed',
  'In progress': 'bg-rag-in-progress',
  'Not started': 'bg-rag-not-started',
  Completed: 'bg-rag-completed',
};

export const STATUS_TEXT: Record<RagStatus, string> = {
  'Delayed/at risk': 'text-rag-delayed',
  'In progress': 'text-rag-in-progress',
  'Not started': 'text-muted-foreground',
  Completed: 'text-rag-completed',
};

/** Most urgent first. */
export const STATUS_RANK: Record<RagStatus, number> = {
  'Delayed/at risk': 0,
  'In progress': 1,
  'Not started': 2,
  Completed: 3,
};
