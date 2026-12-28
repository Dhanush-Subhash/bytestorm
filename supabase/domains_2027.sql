-- Run after the Hardware / Software domain switch.
update public.teams
set domain = ''
where domain in ('AI in Agriculture', 'AI in Disaster Management');
