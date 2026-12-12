-- From Zach: database setup
-- Paste this whole file into Supabase > SQL Editor > New query, then click Run.
-- It makes a random TV key for you and shows it at the end. Copy that key into
-- your GitHub repo secret TV_KEY. The TV app uses it to read your picks.

create extension if not exists pgcrypto;

-- Picks you send
create table if not exists public.recs (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  kind         text not null check (kind in ('show', 'movie', 'book')),
  title        text not null check (char_length(title) between 1 and 200),
  subtitle     text,              -- "4 seasons", "2h 10m", or a book's author
  year         text,
  genre        text,
  poster_url   text,
  backdrop_url text,
  provider     text,              -- "Hulu", "Netflix", ... (empty for books)
  note         text check (note is null or char_length(note) <= 500),
  voice_url    text,
  source_id    text               -- TMDB id or Open Library key
);

-- Her reactions
create table if not exists public.reactions (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  rec_id     uuid not null references public.recs(id) on delete cascade,
  verdict    text not null check (verdict in ('watched', 'obsessed', 'nope'))
);
create index if not exists reactions_rec_idx on public.reactions(rec_id, created_at desc);

-- One row holding the TV key. Nobody can read this table directly.
create table if not exists public.app_settings (
  id     int primary key default 1 check (id = 1),
  tv_key text not null check (char_length(tv_key) >= 24)
);

-- Explicit table access for your signed-in account (the TV never touches tables directly).
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.recs to authenticated;
grant select, delete on public.reactions to authenticated;
revoke all on public.recs, public.reactions, public.app_settings from anon;
revoke all on public.app_settings from authenticated;

alter table public.recs         enable row level security;
alter table public.reactions    enable row level security;
alter table public.app_settings enable row level security;

-- Only signed-in users (just you, once sign-ups are turned off) can touch picks and see reactions.
drop policy if exists "owner manages recs" on public.recs;
create policy "owner manages recs" on public.recs
  for all to authenticated using (true) with check (true);

drop policy if exists "owner reads reactions" on public.reactions;
create policy "owner reads reactions" on public.reactions
  for select to authenticated using (true);

drop policy if exists "owner clears reactions" on public.reactions;
create policy "owner clears reactions" on public.reactions
  for delete to authenticated using (true);

-- The TV calls these two functions with its key. They run with elevated rights,
-- so the key check inside them is the only door.
create or replace function public.tv_get_recs(k text)
returns table (
  id uuid, created_at timestamptz, kind text, title text, subtitle text, year text,
  genre text, poster_url text, backdrop_url text, provider text, note text,
  voice_url text, verdict text, reacted_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from app_settings s where s.tv_key = k) then
    raise exception 'bad tv key' using errcode = '28000';
  end if;
  return query
    select r.id, r.created_at, r.kind, r.title, r.subtitle, r.year, r.genre,
           r.poster_url, r.backdrop_url, r.provider, r.note, r.voice_url,
           lr.verdict, lr.created_at
    from recs r
    left join lateral (
      select x.verdict, x.created_at from reactions x
      where x.rec_id = r.id order by x.created_at desc limit 1
    ) lr on true
    order by r.created_at desc
    limit 200;
end;
$$;

create or replace function public.tv_react(k text, rec uuid, v text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from app_settings s where s.tv_key = k) then
    raise exception 'bad tv key' using errcode = '28000';
  end if;
  if v not in ('watched', 'obsessed', 'nope') then
    raise exception 'bad verdict';
  end if;
  if not exists (select 1 from recs where id = rec) then
    raise exception 'no such pick';
  end if;
  -- simple flood guard: at most 30 reactions a minute
  if (select count(*) from reactions where created_at > now() - interval '1 minute') >= 30 then
    raise exception 'slow down';
  end if;
  insert into reactions (rec_id, verdict) values (rec, v);
end;
$$;

revoke all on function public.tv_get_recs(text) from public;
revoke all on function public.tv_react(text, uuid, text) from public;
grant execute on function public.tv_get_recs(text) to anon, authenticated;
grant execute on function public.tv_react(text, uuid, text) to anon, authenticated;

-- Voice notes: anyone with the (random) link can play one; only you can upload.
insert into storage.buckets (id, name, public)
values ('voice', 'voice', true)
on conflict (id) do nothing;

drop policy if exists "owner uploads voice" on storage.objects;
create policy "owner uploads voice" on storage.objects
  for insert to authenticated with check (bucket_id = 'voice');

drop policy if exists "owner deletes voice" on storage.objects;
create policy "owner deletes voice" on storage.objects
  for delete to authenticated using (bucket_id = 'voice');

-- Make the TV key (kept if it already exists) and show it
insert into public.app_settings (id, tv_key)
values (1, encode(gen_random_bytes(18), 'hex'))
on conflict (id) do nothing;

select tv_key as "your_tv_key_copy_into_github_secret_TV_KEY" from public.app_settings;
