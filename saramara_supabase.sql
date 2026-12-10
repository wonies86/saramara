-- ============================================================
-- 사라마라 + 캠핑 플래너 · Supabase 스키마
-- supabase.com → New project → 왼쪽 SQL Editor 에 통째로 붙여넣고 Run (한 번만)
-- ============================================================

create table if not exists public.saramara_polls (
  id            text primary key,
  product_name  text not null default '',
  price         integer,
  list_price    integer,
  ship_memo     text,
  link          text,
  image_url     text,
  pros          jsonb not null default '[]'::jsonb,
  cons          jsonb not null default '[]'::jsonb,
  verdict       text,
  author_token  text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.saramara_votes (
  poll_id     text not null references public.saramara_polls(id) on delete cascade,
  voter_token text not null,
  choice      text check (choice is null or choice in ('sara','mara')),
  nickname    text,
  reason      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (poll_id, voter_token)
);

create table if not exists public.camping_plans (
  id             text primary key,
  title          text,
  campground     text,
  start_date     date,
  end_date       date,
  checkin_time   text,
  checkout_time  text,
  tent_memo      text,
  sites          jsonb not null default '[]'::jsonb,
  meals          jsonb not null default '[]'::jsonb,
  checklist      jsonb not null default '[]'::jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists saramara_polls_created_idx on public.saramara_polls (created_at desc);
create index if not exists saramara_votes_poll_idx     on public.saramara_votes (poll_id);

-- 권한 (익명 접속 = anon key 로 읽기/쓰기)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.saramara_polls, public.saramara_votes, public.camping_plans to anon, authenticated;

-- RLS: 링크를 아는 사람만 쓰는 지인용 앱이라 anon 전체 허용
alter table public.saramara_polls  enable row level security;
alter table public.saramara_votes  enable row level security;
alter table public.camping_plans   enable row level security;

drop policy if exists saramara_polls_read   on public.saramara_polls;
drop policy if exists saramara_polls_write  on public.saramara_polls;
drop policy if exists saramara_polls_edit   on public.saramara_polls;
drop policy if exists saramara_polls_delete on public.saramara_polls;
create policy saramara_polls_read   on public.saramara_polls for select to anon, authenticated using (true);
create policy saramara_polls_write  on public.saramara_polls for insert to anon, authenticated with check (true);
create policy saramara_polls_edit   on public.saramara_polls for update to anon, authenticated using (true) with check (true);
create policy saramara_polls_delete on public.saramara_polls for delete to anon, authenticated using (true);

drop policy if exists saramara_votes_read   on public.saramara_votes;
drop policy if exists saramara_votes_write  on public.saramara_votes;
drop policy if exists saramara_votes_edit   on public.saramara_votes;
drop policy if exists saramara_votes_delete on public.saramara_votes;
create policy saramara_votes_read   on public.saramara_votes for select to anon, authenticated using (true);
create policy saramara_votes_write  on public.saramara_votes for insert to anon, authenticated with check (true);
create policy saramara_votes_edit   on public.saramara_votes for update to anon, authenticated using (true) with check (true);
create policy saramara_votes_delete on public.saramara_votes for delete to anon, authenticated using (true);

drop policy if exists camping_plans_read   on public.camping_plans;
drop policy if exists camping_plans_write  on public.camping_plans;
drop policy if exists camping_plans_edit   on public.camping_plans;
drop policy if exists camping_plans_delete on public.camping_plans;
create policy camping_plans_read   on public.camping_plans for select to anon, authenticated using (true);
create policy camping_plans_write  on public.camping_plans for insert to anon, authenticated with check (true);
create policy camping_plans_edit   on public.camping_plans for update to anon, authenticated using (true) with check (true);
create policy camping_plans_delete on public.camping_plans for delete to anon, authenticated using (true);

-- Realtime (선택 · 앱은 5초 주기 동기화도 함께 씀)
do $$
begin
  begin
    alter publication supabase_realtime add table public.saramara_polls;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.saramara_votes;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.camping_plans;
  exception when duplicate_object then null;
  end;
end $$;
