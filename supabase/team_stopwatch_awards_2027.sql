-- Run this in Supabase SQL Editor for an existing ByteStorm database.
alter table public.teams
  add column if not exists team_timer_frozen_ms bigint,
  add column if not exists award_rank text;

do $$
begin
  alter table public.teams
    add constraint teams_award_rank_check
    check (award_rank is null or award_rank in ('winner', 'runner_up'));
exception when duplicate_object then null;
end $$;

create unique index if not exists teams_unique_domain_award
  on public.teams(domain, award_rank)
  where award_rank is not null;

alter table public.competition_control
  add column if not exists is_finished boolean not null default false;

grant select, insert, update, delete on public.teams to service_role;
grant select, insert, update, delete on public.competition_control to service_role;

-- Preserve the current shared stopwatch value for teams already marked complete.
update public.teams
set team_timer_frozen_ms = (
  select accumulated_ms + case
    when is_running and started_at is not null
      then greatest(0, floor(extract(epoch from (now() - started_at)) * 1000)::bigint)
    else 0
  end
  from public.competition_control where id = 1
)
where tasks = array[true, true, true]
  and team_timer_frozen_ms is null;
