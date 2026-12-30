-- Run once for an existing coordinators table. Existing entries start under
-- Hardware; admins can move each person to Software from the organiser page.
alter table public.coordinators
  add column if not exists domain text not null default 'Hardware';

alter table public.coordinators
  drop constraint if exists coordinators_domain_check;

alter table public.coordinators
  add constraint coordinators_domain_check check (domain in ('Hardware', 'Software'));

grant select, insert, update, delete on public.coordinators to service_role;
