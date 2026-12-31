-- Nearspace Phase 4 schema: offices, messages, blocked_users
-- Run in Supabase SQL Editor (or via `supabase db push`).
-- All tables live in `public` with Row Level Security enabled.

create extension if not exists pgcrypto;

-- 1. Offices (managed by non-anonymous owners)
create table if not exists public.offices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  invite_code text not null unique check (invite_code ~ '^[A-Za-z0-9_-]{4,64}$'),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  constraint offices_owner_required_unless_demo check (is_demo or owner_id is not null)
);

create index if not exists offices_owner_id_idx on public.offices (owner_id);

alter table public.offices enable row level security;

revoke all on table public.offices from anon, authenticated;
grant select, insert, update, delete on table public.offices to authenticated;
grant select, insert, update, delete on table public.offices to service_role;

-- Only permanent (non-anonymous) authenticated owners can manage their own offices.
-- Anonymous guests carry the `authenticated` Postgres role with JWT claim `is_anonymous = true`.
create policy "owners_select_own_offices"
  on public.offices
  for select
  to authenticated
  using (
    coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and (select auth.uid()) = owner_id
  );

create policy "owners_insert_own_offices"
  on public.offices
  for insert
  to authenticated
  with check (
    coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and (select auth.uid()) = owner_id
    and is_demo = false
  );

create policy "owners_update_own_offices"
  on public.offices
  for update
  to authenticated
  using (
    coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and (select auth.uid()) = owner_id
  )
  with check (
    coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and (select auth.uid()) = owner_id
    and is_demo = false
  );

create policy "owners_delete_own_offices"
  on public.offices
  for delete
  to authenticated
  using (
    coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and (select auth.uid()) = owner_id
    and is_demo = false
  );

-- 2. Chat messages (accessed exclusively by the realtime server via service_role)
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  office_id uuid not null references public.offices (id) on delete cascade,
  area_id text not null check (area_id in ('office', 'open', 'room-a', 'room-b')),
  user_id uuid not null,
  display_name text not null check (char_length(trim(display_name)) between 1 and 24),
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists messages_office_area_created_idx
  on public.messages (office_id, area_id, created_at desc);

alter table public.messages enable row level security;

-- No client policies: realtime server validates membership/area and uses service_role.
revoke all on table public.messages from anon, authenticated;
grant select, insert, update, delete on table public.messages to service_role;

-- 3. Blocked users (accessed exclusively by the realtime server via service_role)
create table if not exists public.blocked_users (
  office_id uuid not null references public.offices (id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (office_id, user_id)
);

alter table public.blocked_users enable row level security;

revoke all on table public.blocked_users from anon, authenticated;
grant select, insert, update, delete on table public.blocked_users to service_role;

-- Seed the public demo office idempotently (Phase 6 adds the local bot + landing page flow).
insert into public.offices (name, invite_code, is_demo)
values ('Nearspace Demo', 'demo', true)
on conflict (invite_code) do nothing;
