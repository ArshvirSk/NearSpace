-- Nearspace v6 Phase D migration: channel & DM chat history support + admin role
-- Run in Supabase SQL Editor AFTER 20261231000001_v2_schema.sql.
-- Does NOT modify earlier migrations. Preserves all existing offices, teams, members, and messages.

-- 1. Widen messages.area_id CHECK so channels ("ch-announcements", "ch-team-<slug>")
--    and direct messages ("dm:<userIdA>:<userIdB>") are stored cleanly alongside area chats.
alter table public.messages drop constraint if exists messages_area_id_check;
alter table public.messages
  add constraint messages_area_id_check
  check (area_id ~ '^[a-zA-Z0-9_:-]{1,128}$');

-- Composite index for fast per-channel / per-DM history queries ordered newest-first.
create index if not exists messages_office_area_created_idx
  on public.messages (office_id, area_id, created_at desc);

-- 2. Allow 'admin' role on office_members (for #announcements posting and Edit floor).
alter table public.office_members drop constraint if exists office_members_role_check;
alter table public.office_members
  add constraint office_members_role_check
  check (role in ('owner', 'admin', 'member'));

-- =============================================================================
-- ROLLBACK NOTES (run manually only if reverting v6 Phase D)
-- =============================================================================
-- update public.office_members set role = 'member' where role = 'admin';
-- alter table public.office_members drop constraint if exists office_members_role_check;
-- alter table public.office_members
--   add constraint office_members_role_check
--   check (role in ('owner', 'member'));
-- drop index if exists public.messages_office_area_created_idx;
-- delete from public.messages where area_id like 'dm:%' or area_id like 'ch-%';
-- alter table public.messages drop constraint if exists messages_area_id_check;
-- alter table public.messages
--   add constraint messages_area_id_check
--   check (area_id ~ '^[a-z0-9_-]{1,48}$');
