-- Add elapsed stage times and a shared admin stopwatch for the live race map.
alter table public.teams
  add column if not exists task_elapsed_ms bigint[]
    not null default array[null::bigint, null::bigint, null::bigint];

create table if not exists public.competition_control (
  id smallint primary key default 1 check (id = 1),
  is_running boolean not null default false,
  started_at timestamptz,
  accumulated_ms bigint not null default 0 check (accumulated_ms >= 0),
  updated_at timestamptz not null default now()
);

alter table public.competition_control enable row level security;
revoke all on public.competition_control from anon, authenticated;
grant select, insert, update, delete on public.teams to service_role;
grant select, insert, update, delete on public.competition_control to service_role;

insert into public.competition_control (id) values (1) on conflict (id) do nothing;
