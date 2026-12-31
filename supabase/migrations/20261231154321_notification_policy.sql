-- SELECT is governed by own_notifications; writes remain denied by RLS and grants.
drop policy if exists api_only on public.notifications;
