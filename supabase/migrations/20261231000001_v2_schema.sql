-- Nearspace v2 Phase A migration: teams, office_members, office template fields
-- Run in Supabase SQL Editor AFTER 20261231000000_init_nearspace.sql.
-- Does NOT modify v1 migration. Preserves all existing offices, invite codes, and messages.

-- 1. Extend offices with template, floor theme, capacity cap, and layout slot overrides.
alter table public.offices
  add column if not exists template_id text not null default 'company',
  add column if not exists floor_theme text not null default 'warm',
  add column if not exists max_people integer not null default 30,
  add column if not exists layout_config jsonb not null default '{}'::jsonb;

-- Ensure constraints exist (idempotent).
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'offices_template_id_check'
  ) then
    alter table public.offices
      add constraint offices_template_id_check
      check (template_id in ('studio', 'company', 'campus'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'offices_floor_theme_check'
  ) then
    alter table public.offices
      add constraint offices_floor_theme_check
      check (floor_theme in ('warm', 'slate', 'studio'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'offices_max_people_check'
  ) then
    alter table public.offices
      add constraint offices_max_people_check
      check (max_people between 1 and 40);
  end if;
end $$;

-- Migrate all existing v1 offices (including demo) to the `company` template (up to 30 people).
update public.offices
set template_id = 'company',
    max_people = 30
where template_id is null
   or template_id not in ('studio', 'company', 'campus')
   or max_people < 30;

-- 2. Relax messages.area_id CHECK so dynamic team/slot IDs work while keeping slugs safe.
alter table public.messages drop constraint if exists messages_area_id_check;
alter table public.messages
  add constraint messages_area_id_check
  check (area_id ~ '^[a-z0-9_-]{1,48}$');

-- 3. Teams inside an office.
-- Slugs stay fixed after renames. `invite_token` is a separate secret required to join
-- a `team_only` team (never exposed to non-owners).
create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  office_id uuid not null references public.offices (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 40),
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  color text not null default '#2f6fed' check (color ~ '^#[0-9a-fA-F]{6}$'),
  is_closed boolean not null default false,
  access_mode text not null default 'everyone' check (access_mode in ('everyone', 'team_only')),
  invite_token text unique check (invite_token is null or invite_token ~ '^[A-Za-z0-9_-]{12,64}$'),
  created_at timestamptz not null default now(),
  unique (office_id, slug)
);

create index if not exists teams_office_id_idx on public.teams (office_id);

alter table public.teams enable row level security;

revoke all on table public.teams from anon, authenticated;
grant select, insert, update, delete on table public.teams to authenticated;
grant select, insert, update, delete on table public.teams to service_role;

-- Only permanent (non-anonymous) owners can manage teams directly (keeps invite_token private).
create policy "owners_select_own_teams"
  on public.teams
  for select
  to authenticated
  using (
    coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and exists (
      select 1 from public.offices o
      where o.id = teams.office_id
        and o.owner_id = (select auth.uid())
    )
  );

create policy "owners_insert_own_teams"
  on public.teams
  for insert
  to authenticated
  with check (
    coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and exists (
      select 1 from public.offices o
      where o.id = teams.office_id
        and o.owner_id = (select auth.uid())
    )
  );

create policy "owners_update_own_teams"
  on public.teams
  for update
  to authenticated
  using (
    coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and exists (
      select 1 from public.offices o
      where o.id = teams.office_id
        and o.owner_id = (select auth.uid())
    )
  )
  with check (
    coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and exists (
      select 1 from public.offices o
      where o.id = teams.office_id
        and o.owner_id = (select auth.uid())
    )
  );

create policy "owners_delete_own_teams"
  on public.teams
  for delete
  to authenticated
  using (
    coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and exists (
      select 1 from public.offices o
      where o.id = teams.office_id
        and o.owner_id = (select auth.uid())
    )
  );

-- 4. Remembered office members (per user per office).
create table if not exists public.office_members (
  office_id uuid not null references public.offices (id) on delete cascade,
  user_id uuid not null,
  display_name text not null check (char_length(trim(display_name)) between 1 and 24),
  avatar_id integer not null default 0 check (avatar_id between 0 and 31),
  team_id uuid references public.teams (id) on delete set null,
  role text not null default 'member' check (role in ('owner', 'member')),
  last_seen timestamptz not null default now(),
  primary key (office_id, user_id)
);

create index if not exists office_members_user_id_idx on public.office_members (user_id);
create index if not exists office_members_team_id_idx on public.office_members (team_id);

alter table public.office_members enable row level security;

-- All writes go through the realtime server (service_role) so blocked_users, roles,
-- and team_only invite tokens cannot be bypassed from a modified client.
revoke all on table public.office_members from anon, authenticated;
grant select on table public.office_members to authenticated;
grant select, insert, update, delete on table public.office_members to service_role;

-- Members may read their own remembered profile ONLY if they are not blocked.
create policy "members_select_self_if_not_blocked"
  on public.office_members
  for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    and not exists (
      select 1 from public.blocked_users b
      where b.office_id = office_members.office_id
        and b.user_id = office_members.user_id
    )
  );

-- Permanent office owners may read all members of their offices.
create policy "owners_select_office_members"
  on public.office_members
  for select
  to authenticated
  using (
    coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and exists (
      select 1 from public.offices o
      where o.id = office_members.office_id
        and o.owner_id = (select auth.uid())
    )
  );

-- Seed default teams idempotently for existing offices that have none yet.
insert into public.teams (office_id, name, slug, color, is_closed, access_mode)
select o.id, t.name, t.slug, t.color, false, 'everyone'
from public.offices o
cross join (
  values
    ('Engineering', 'engineering', '#2f6fed'),
    ('Design', 'design', '#8b5cf6'),
    ('Product', 'product', '#14b8a6'),
    ('Operations', 'operations', '#f59e0b')
) as t(name, slug, color)
where not exists (
  select 1 from public.teams existing where existing.office_id = o.id
)
on conflict (office_id, slug) do nothing;

-- =============================================================================
-- ROLLBACK NOTES (run manually only if reverting Phase A)
-- =============================================================================
-- drop table if exists public.office_members;
-- drop table if exists public.teams;
-- alter table public.messages drop constraint if exists messages_area_id_check;
-- alter table public.messages
--   add constraint messages_area_id_check
--   check (area_id in ('office', 'open', 'room-a', 'room-b'));
-- alter table public.offices
--   drop constraint if exists offices_template_id_check,
--   drop constraint if exists offices_floor_theme_check,
--   drop constraint if exists offices_max_people_check,
--   drop column if exists template_id,
--   drop column if exists floor_theme,
--   drop column if exists max_people,
--   drop column if exists layout_config;
