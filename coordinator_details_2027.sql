-- Run once in Supabase Dashboard → SQL Editor.
alter table public.coordinators
  add column if not exists details text not null default '',
  add column if not exists phone text not null default '',
  add column if not exists email text not null default '';
