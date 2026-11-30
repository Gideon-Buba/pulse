-- ============================================================================
-- 008: Updates are initiative-level and dated by when they came in
-- ============================================================================
-- Why: in practice a lead reports on the initiative as a whole, not per
-- milestone, and doesn't pick "which TWG meeting" an update is for. What
-- matters is the update itself and the day it came in. So:
--
--   1. initiative_updates.meeting_date now defaults to today's date in
--      Lagos time, so a submission no longer supplies it. The column keeps
--      its name, because 001's apply_initiative_update and 006's milestone
--      trigger both read it by that name, and renaming it would mean
--      rewriting both. Its meaning widens to "the date this update is for":
--      the submission day for new rows, and the real TWG meeting date for the
--      history imported from the decks (001-003), which is left untouched.
--      The API exposes it as `update_date`.
--   2. submit_initiative_update loses p_meeting_date and p_milestones. Leads
--      no longer report per milestone; admins/SMO edit a milestone's status
--      on the milestone directly (existing PATCH route, RLS already allows
--      it). The milestone entries filed under 006 stay in
--      initiative_update_milestones as read-only history. Nothing is dropped.
--
-- Deploy note: the old 8-argument function is dropped, so run this together
-- with the API release that stops sending meeting_date/milestones. An older
-- API build left running against this schema can still read, but submitting
-- an update fails until the new build is deployed.
--
-- Run after 001-007.
-- ============================================================================

alter table initiative_updates
  alter column meeting_date set default ((now() at time zone 'Africa/Lagos')::date);

comment on column initiative_updates.meeting_date is
  'The date this update is for: the day it was submitted (Lagos time, set by default) for '
  'updates filed in Pulse; the TWG meeting date for history imported from the TWG decks. '
  'Exposed by the API as update_date.';

drop function if exists submit_initiative_update(uuid, date, rag_status, text, text, text, text, jsonb);

create function submit_initiative_update(
  p_initiative_id    uuid,
  p_status           rag_status,
  p_latest_update    text,
  p_target           text default null,
  p_actual           text default null,
  p_decisions_needed text default null
)
returns uuid
language sql
security invoker
set search_path = public
as $$
  -- meeting_date is omitted so its default (today, Lagos time) applies.
  -- submitted_by comes from the caller's JWT, never from the request.
  insert into initiative_updates (
    initiative_id, submitted_by, status, target, actual, latest_update, decisions_needed
  )
  values (
    p_initiative_id, auth.uid(), p_status, p_target, p_actual, p_latest_update, p_decisions_needed
  )
  returning id;
$$;

comment on function submit_initiative_update is
  'Submits one initiative-level update, dated today (Lagos time). Runs as the caller, so the '
  'initiative_updates insert RLS policy applies; submitted_by is taken from auth.uid().';

revoke execute on function submit_initiative_update(uuid, rag_status, text, text, text, text) from public, anon;
grant execute on function submit_initiative_update(uuid, rag_status, text, text, text, text) to authenticated;
