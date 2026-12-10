-- ============================================================================
-- Cyber Christmas "Tap-to-Unlock" — Supabase Schema & Realtime Setup
-- Run this entire script in the Supabase SQL Editor.
-- ============================================================================

-- 1. Sessions table
create table if not exists public.sessions (
  id text primary key,
  required_phones integer not null default 5 check (required_phones >= 1),
  mode text not null default 'fill' check (mode in ('fill', 'countdown')),
  status text not null default 'lobby' check (status in ('lobby', 'armed', 'unlocked')),
  countdown_ends_at timestamptz,
  unlocked_at timestamptz,
  created_at timestamptz not null default now()
);

-- 2. Participants table
create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  session_id text not null references public.sessions(id) on delete cascade,
  nickname text not null default 'anon',
  tapped boolean not null default false,
  joined_at timestamptz not null default now()
);

create index if not exists idx_participants_session_id
  on public.participants (session_id);

-- 3. Replica identity FULL so Realtime DELETE events include old row fields
alter table public.sessions replica identity full;
alter table public.participants replica identity full;

-- 4. Enable Realtime publication for both tables
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'sessions'
  ) then
    alter publication supabase_realtime add table public.sessions;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'participants'
  ) then
    alter publication supabase_realtime add table public.participants;
  end if;
end $$;

-- 5. Row Level Security (open classroom policies for anonymous QR-code joining)
alter table public.sessions enable row level security;
alter table public.participants enable row level security;

drop policy if exists "Public read sessions" on public.sessions;
drop policy if exists "Public insert sessions" on public.sessions;
drop policy if exists "Public update sessions" on public.sessions;
drop policy if exists "Public delete sessions" on public.sessions;

create policy "Public read sessions"
  on public.sessions for select
  using (true);

create policy "Public insert sessions"
  on public.sessions for insert
  with check (true);

create policy "Public update sessions"
  on public.sessions for update
  using (true)
  with check (true);

create policy "Public delete sessions"
  on public.sessions for delete
  using (true);

drop policy if exists "Public read participants" on public.participants;
drop policy if exists "Public insert participants" on public.participants;
drop policy if exists "Public update participants" on public.participants;
drop policy if exists "Public delete participants" on public.participants;

create policy "Public read participants"
  on public.participants for select
  using (true);

create policy "Public insert participants"
  on public.participants for insert
  with check (true);

create policy "Public update participants"
  on public.participants for update
  using (true)
  with check (true);

create policy "Public delete participants"
  on public.participants for delete
  using (true);
