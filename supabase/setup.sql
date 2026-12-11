-- SplitMate: paste this whole file into Supabase > SQL Editor > New query, then Run.
-- Safe to run more than once.

create extension if not exists pgcrypto;

create table if not exists public.ledgers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  join_code text unique not null default substr(encode(gen_random_bytes(6), 'hex'), 1, 8),
  created_by uuid default auth.uid(),
  created_at timestamptz default now()
);

create table if not exists public.ledger_members (
  ledger_id uuid references public.ledgers on delete cascade,
  user_id uuid references auth.users on delete cascade,
  joined_at timestamptz default now(),
  primary key (ledger_id, user_id)
);

create table if not exists public.records (
  ledger_id uuid references public.ledgers on delete cascade,
  collection text not null,
  id text not null,
  data jsonb not null,
  updated_at bigint not null,
  server_at timestamptz not null default clock_timestamp(),
  primary key (ledger_id, collection, id)
);
create index if not exists records_pull on public.records (ledger_id, server_at);

create or replace function public.is_member(l uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ledger_members where ledger_id = l and user_id = auth.uid());
$$;

alter table public.ledgers enable row level security;
alter table public.ledger_members enable row level security;
alter table public.records enable row level security;

drop policy if exists "members read ledgers" on public.ledgers;
create policy "members read ledgers" on public.ledgers for select using (public.is_member(id));
drop policy if exists "members read members" on public.ledger_members;
create policy "members read members" on public.ledger_members for select using (public.is_member(ledger_id));
drop policy if exists "members read records" on public.records;
create policy "members read records" on public.records for select using (public.is_member(ledger_id));

create or replace function public.create_ledger(lname text) returns setof public.ledgers
language plpgsql security definer set search_path = public as $$
declare l ledgers;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into ledgers (name, created_by) values (lname, auth.uid()) returning * into l;
  insert into ledger_members (ledger_id, user_id) values (l.id, auth.uid());
  return next l;
end $$;

create or replace function public.join_ledger(code text) returns setof public.ledgers
language plpgsql security definer set search_path = public as $$
declare l ledgers;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into l from ledgers where join_code = lower(trim(code));
  if l.id is null then raise exception 'No group found for that invite code'; end if;
  insert into ledger_members (ledger_id, user_id) values (l.id, auth.uid()) on conflict do nothing;
  return next l;
end $$;

-- Upload changes; the newest edit of each record wins.
create or replace function public.push_records(l uuid, recs jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(l) then raise exception 'not a member'; end if;
  insert into records (ledger_id, collection, id, data, updated_at, server_at)
  select l, r->>'collection', r->>'id', r->'data', (r->>'updated_at')::bigint, clock_timestamp()
  from jsonb_array_elements(recs) r
  on conflict (ledger_id, collection, id) do update
    set data = excluded.data, updated_at = excluded.updated_at, server_at = clock_timestamp()
    where records.updated_at < excluded.updated_at;
end $$;

-- Newer Supabase projects don't grant table access to signed-in users by default.
-- Row level security above still limits each person to their own shared space.
grant usage on schema public to authenticated;
grant select on public.ledgers, public.ledger_members, public.records to authenticated;

grant execute on function public.create_ledger(text), public.join_ledger(text), public.push_records(uuid, jsonb) to authenticated;

-- live updates
do $$ begin
  alter publication supabase_realtime add table public.records;
exception when duplicate_object then null; end $$;
