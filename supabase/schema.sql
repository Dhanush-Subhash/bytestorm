-- Run this once in Supabase Dashboard → SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 32),
  code text not null unique check (char_length(code) = 6),
  domain text not null default '',
  problem text not null default '',
  participation_status text not null default 'pending' check (participation_status in ('pending', 'passed', 'rejected')),
  status_updated_at timestamptz,
  tasks boolean[] not null default array[false, false, false],
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  email text not null,
  role text not null check (role in ('Leader', 'Member')),
  joined_at timestamptz not null default now(),
  last_login_at timestamptz not null default now(),
  login_count integer not null default 1,
  unique (team_id, email),
  unique (email)
);

create index if not exists members_team_id_idx on public.members(team_id);

-- All database access goes through the Vercel function, which checks a signed
-- team or admin session before using the private Supabase key.
alter table public.teams enable row level security;
alter table public.members enable row level security;
revoke all on public.teams from anon, authenticated;
revoke all on public.members from anon, authenticated;
grant select, insert, update, delete on public.teams to service_role;
grant select, insert, update, delete on public.members to service_role;
