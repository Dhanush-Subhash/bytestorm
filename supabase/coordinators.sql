-- Run once in Supabase Dashboard → SQL Editor.
create table if not exists public.coordinators (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('faculty', 'student')),
  domain text not null default 'Hardware' check (domain in ('Hardware', 'Software')),
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);

alter table public.coordinators enable row level security;
revoke all on public.coordinators from anon, authenticated;
grant select, insert, update, delete on public.coordinators to service_role;
