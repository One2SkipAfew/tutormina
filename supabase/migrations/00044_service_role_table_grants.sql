-- Grant the backend service_role access to the core (non-schools) tables.
--
-- The AI API (FastAPI on Hugging Face) talks to Supabase with the service_role key to provision
-- video rooms, look up recipients for booking emails, send session reminders (/cron/tick), and
-- verify who is allowed to email whom. Supabase no longer auto-grants table privileges to API
-- roles for tables created by migrations, so on a database where these were never granted every
-- one of those calls fails with "permission denied for table bookings" (code 42501).
-- Migration 00040 already did this for the sch_* tables; this covers everything else.
--
-- Safe to run repeatedly, and a no-op where the privileges already exist. service_role bypasses
-- RLS by design and is only ever used server-side, never shipped to the browser.

grant usage on schema public to service_role;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- And for tables / sequences / functions created by later migrations.
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
