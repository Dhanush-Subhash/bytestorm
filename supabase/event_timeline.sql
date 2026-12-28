-- Run this after schema.sql in Supabase Dashboard → SQL Editor.
create table if not exists public.event_timeline (
  id smallint primary key default 1 check (id = 1),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  updated_at timestamptz not null default now()
);

alter table public.event_timeline enable row level security;
revoke all on public.event_timeline from anon, authenticated;
grant select, insert, update, delete on public.event_timeline to service_role;

insert into public.event_timeline (id, items)
values (1, '[
  {"id":"arrival","time":"Check-in","title":"Team arrival","detail":"Collect badges, meet your team, and get settled."},
  {"id":"briefing","time":"Opening briefing","title":"The challenge is revealed","detail":"Organisers explain the problem statement, rules, and judging criteria."},
  {"id":"build","time":"Build sprint","title":"Design and build","detail":"Teams develop their MATLAB and Simulink solution."},
  {"id":"presentations","time":"Final presentations","title":"Show the work","detail":"Teams demonstrate their solutions and answer judges’ questions."},
  {"id":"awards","time":"Closing","title":"Results and awards","detail":"The organisers announce the results and close the event."}
] '::jsonb)
on conflict (id) do nothing;
