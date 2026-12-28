-- Run once to add zonal-round outcomes to existing teams.
alter table public.teams
  add column if not exists participation_status text not null default 'pending',
  add column if not exists status_updated_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'teams_participation_status_check'
      and conrelid = 'public.teams'::regclass
  ) then
    alter table public.teams
      add constraint teams_participation_status_check
      check (participation_status in ('pending', 'passed', 'rejected'));
  end if;
end $$;

-- Backend access for zonal-result saves and manual team removal.
grant select, insert, update, delete on public.teams to service_role;
grant select, insert, update, delete on public.members to service_role;
grant select, insert, update, delete on public.event_timeline to service_role;
