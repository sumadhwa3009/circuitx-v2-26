-- PROD FIXES, STEP B (tightening). Run ONLY AFTER the new code is deployed and working.
-- The old code reads notes from participant_teams.notes and payments straight from fee_payments; this step removes both.

-- participants can no longer read payments directly (they use my_payments())
drop policy if exists fp_member_select on public.fee_payments;

-- notes now live only in participant_team_notes (admin-only)
alter table public.participant_teams drop column if exists notes;
