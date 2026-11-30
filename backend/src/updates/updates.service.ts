import {
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import { InitiativesService } from '../initiatives/initiatives.service';
import { SupabaseService } from '../supabase/supabase.service';
import {
  Database,
  InitiativeUpdate,
  InitiativeUpdateMilestone,
  RagStatus,
  SubmitterName,
} from '../types/database';
import { SubmitUpdateDto } from './dto/submit-update.dto';

/** Postgres SQLSTATE for an RLS `WITH CHECK` failure. */
const RLS_VIOLATION_CODE = '42501';

type Client = SupabaseClient<Database>;

/**
 * An update row enriched for the history view — the shape `InitiativeUpdateDto`
 * documents. The `meeting_date` column is exposed as `update_date` (migration
 * 008): the day the update came in, or the TWG meeting date for imported history.
 */
export type InitiativeUpdateView = Omit<InitiativeUpdate, 'meeting_date'> & {
  update_date: string;
  submitter: SubmitterName | null;
  previous_status: RagStatus | null;
  milestones: InitiativeUpdateMilestone[];
};

export type MilestoneHistoryEntryView = InitiativeUpdateMilestone & {
  update_date: string;
  submitter: SubmitterName | null;
};

/** Chronological order the trigger uses: update date, then submission time (last wins). */
function compareChronologically(a: InitiativeUpdate, b: InitiativeUpdate): number {
  if (a.meeting_date !== b.meeting_date) return a.meeting_date < b.meeting_date ? -1 : 1;
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
  return 0;
}

function throwQueryError(error: PostgrestError): never {
  throw new InternalServerErrorException(error.message);
}

@Injectable()
export class UpdatesService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly initiativesService: InitiativesService,
  ) {}

  async findAllForInitiative(
    accessToken: string,
    initiativeId: string,
  ): Promise<InitiativeUpdateView[]> {
    await this.initiativesService.findOne(accessToken, initiativeId);
    const client = this.supabase.getClientForToken(accessToken);

    const { data, error } = await client
      .from('initiative_updates')
      .select('*')
      .eq('initiative_id', initiativeId);
    if (error) throwQueryError(error);

    // enrich() preserves order, so sort the raw rows newest first.
    return this.enrich(
      client,
      [...data].sort((a, b) => compareChronologically(b, a)),
    );
  }

  /**
   * Inserts via the `submit_initiative_update` RPC — never writes to
   * `initiatives` directly; the 001 trigger promotes the newest update onto
   * the snapshot. The update is dated by the database (today, Lagos time),
   * not by the request. The RPC runs as the caller, so RLS is the enforcement
   * of record (and `submitted_by` comes from `auth.uid()`, not the request);
   * `WorkstreamScopeGuard` has already given a fast 403 for the common case.
   */
  async submit(
    accessToken: string,
    initiativeId: string,
    dto: SubmitUpdateDto,
  ): Promise<InitiativeUpdateView> {
    const client = this.supabase.getClientForToken(accessToken);
    const { data: updateId, error } = await client.rpc('submit_initiative_update', {
      p_initiative_id: initiativeId,
      p_status: dto.status,
      p_latest_update: dto.latest_update,
      p_target: dto.target ?? null,
      p_actual: dto.actual ?? null,
      p_decisions_needed: dto.decisions_needed ?? null,
    });

    if (error) {
      if (error.code === RLS_VIOLATION_CODE) {
        throw new ForbiddenException(
          'You are not permitted to submit updates for this initiative.',
        );
      }
      throwQueryError(error);
    }

    // Return the new row in the same enriched shape the history list uses,
    // so the client can drop it straight into the timeline.
    const history = await this.findAllForInitiative(accessToken, initiativeId);
    const created = history.find((u) => u.id === updateId);
    if (!created)
      throw new InternalServerErrorException('Update was saved but could not be read back.');
    return created;
  }

  async findMilestoneHistory(
    accessToken: string,
    initiativeId: string,
    milestoneId: string,
  ): Promise<MilestoneHistoryEntryView[]> {
    const client = this.supabase.getClientForToken(accessToken);

    const { data: milestone, error: milestoneError } = await client
      .from('milestones')
      .select('id')
      .eq('id', milestoneId)
      .eq('initiative_id', initiativeId)
      .maybeSingle();
    if (milestoneError) throwQueryError(milestoneError);
    if (!milestone) {
      throw new NotFoundException(
        `Milestone ${milestoneId} not found under initiative ${initiativeId}.`,
      );
    }

    const { data: entries, error } = await client
      .from('initiative_update_milestones')
      .select('*')
      .eq('milestone_id', milestoneId);
    if (error) throwQueryError(error);
    if (entries.length === 0) return [];

    const { data: updates, error: updatesError } = await client
      .from('initiative_updates')
      .select('*')
      .in(
        'id',
        entries.map((e) => e.update_id),
      );
    if (updatesError) throwQueryError(updatesError);

    const updateById = new Map(updates.map((u) => [u.id, u]));
    const submitters = await this.fetchSubmitters(client, updates);

    return entries
      .flatMap((entry): MilestoneHistoryEntryView[] => {
        const update = updateById.get(entry.update_id);
        if (!update) return [];
        return [
          {
            ...entry,
            update_date: update.meeting_date,
            submitter: update.submitted_by ? (submitters.get(update.submitted_by) ?? null) : null,
          },
        ];
      })
      .sort((a, b) =>
        a.update_date !== b.update_date
          ? b.update_date.localeCompare(a.update_date)
          : b.created_at.localeCompare(a.created_at),
      );
  }

  /**
   * Attaches submitter, milestone entries (history filed before migration
   * 008) and previous_status to an initiative's full update history, and
   * exposes `meeting_date` as `update_date`.
   */
  private async enrich(client: Client, rows: InitiativeUpdate[]): Promise<InitiativeUpdateView[]> {
    if (rows.length === 0) return [];

    const [entriesResult, submitters] = await Promise.all([
      client
        .from('initiative_update_milestones')
        .select('*')
        .in(
          'update_id',
          rows.map((r) => r.id),
        )
        .order('is_current', { ascending: false })
        .order('created_at'),
      this.fetchSubmitters(client, rows),
    ]);
    if (entriesResult.error) throwQueryError(entriesResult.error);

    const entriesByUpdate = new Map<string, InitiativeUpdateMilestone[]>();
    for (const entry of entriesResult.data) {
      const list = entriesByUpdate.get(entry.update_id) ?? [];
      list.push(entry);
      entriesByUpdate.set(entry.update_id, list);
    }

    const previousStatusById = new Map<string, RagStatus | null>();
    const chronological = [...rows].sort(compareChronologically);
    chronological.forEach((update, i) =>
      previousStatusById.set(update.id, chronological[i - 1]?.status ?? null),
    );

    return rows.map(({ meeting_date, ...row }) => ({
      ...row,
      update_date: meeting_date,
      submitter: row.submitted_by ? (submitters.get(row.submitted_by) ?? null) : null,
      previous_status: previousStatusById.get(row.id) ?? null,
      milestones: entriesByUpdate.get(row.id) ?? [],
    }));
  }

  private async fetchSubmitters(
    client: Client,
    rows: InitiativeUpdate[],
  ): Promise<Map<string, SubmitterName>> {
    const ids = [...new Set(rows.flatMap((r) => (r.submitted_by ? [r.submitted_by] : [])))];
    if (ids.length === 0) return new Map();

    const { data, error } = await client.rpc('get_submitter_names', { p_ids: ids });
    if (error) throwQueryError(error);
    return new Map(data.map((s) => [s.id, s]));
  }
}
