-- couchnotes: Letterboxd auto-picks
-- Run this once in Supabase > SQL Editor, after schema.sql.
-- Every hour it reads your public Letterboxd RSS feed and adds anything you
-- rated at or above lb_min_rating to her TV. Change the settings at the bottom.

create extension if not exists http with schema extensions;
create extension if not exists pg_cron;

-- New columns on picks
alter table public.recs add column if not exists origin  text not null default 'manual';
alter table public.recs add column if not exists rating  numeric(2,1);
alter table public.recs add column if not exists hidden  boolean not null default false;
alter table public.recs add column if not exists tmdb_id text;
do $$ begin
  alter table public.recs add constraint recs_origin_check check (origin in ('manual', 'letterboxd'));
exception when duplicate_object then null; end $$;
create unique index if not exists recs_letterboxd_source on public.recs(source_id) where origin = 'letterboxd';

-- Settings
alter table public.app_settings add column if not exists lb_username        text;
alter table public.app_settings add column if not exists lb_min_rating      numeric(2,1) not null default 3.5;
alter table public.app_settings add column if not exists lb_include_reviews boolean not null default true;
alter table public.app_settings add column if not exists lb_last_sync       timestamptz;
alter table public.app_settings add column if not exists lb_last_result     text;

-- Turns one RSS document into picks. Kept separate from the download so it can be tested.
create or replace function public.lb_ingest(feed text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  s app_settings;
  r record;
  v_rating numeric;
  v_kind text;
  v_src text;
  v_review text;
  v_poster text;
  v_inserted boolean;
  n_new int := 0;
  n_kept int := 0;
begin
  select * into s from app_settings where id = 1;

  for r in
    select * from xmltable(
      xmlnamespaces('https://letterboxd.com' as letterboxd, 'https://themoviedb.org' as tmdb),
      '/rss/channel/item' passing xmlparse(document feed)
      columns guid     text path 'guid',
              pub      text path 'pubDate',
              title    text path 'letterboxd:filmTitle',
              year     text path 'letterboxd:filmYear',
              rating   text path 'letterboxd:memberRating',
              movie_id text path 'tmdb:movieId',
              tv_id    text path 'tmdb:tvId',
              descr    text path 'description')
  loop
    continue when r.title is null or nullif(r.rating, '') is null;
    v_rating := r.rating::numeric;
    continue when v_rating < s.lb_min_rating;
    n_kept := n_kept + 1;

    v_kind := case when r.tv_id is not null then 'show' else 'movie' end;
    v_src := 'lb:' || coalesce('tv' || r.tv_id, 'm' || r.movie_id, r.guid);
    v_poster := substring(r.descr from '<img src="([^"]+)"');

    -- Review text: drop the poster, tags and entities; skip "Watched on ..." and spoiler reviews.
    v_review := regexp_replace(coalesce(r.descr, ''), '<p><img[^>]*/?></p>', '', 'g');
    v_review := regexp_replace(v_review, '</p>\s*<p>', E'\n', 'g');
    v_review := regexp_replace(v_review, '<[^>]+>', '', 'g');
    v_review := replace(replace(replace(replace(replace(replace(v_review,
                  '&amp;', '&'), '&#39;', ''''), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '&nbsp;', ' ');
    v_review := btrim(v_review, E' \n\t');
    if v_review = '' or v_review ~* '^watched on ' or v_review ~* 'may contain spoilers' or not s.lb_include_reviews then
      v_review := null;
    end if;

    insert into recs (kind, title, year, poster_url, note, source_id, origin, rating, tmdb_id, created_at)
    values (v_kind, left(r.title, 200), r.year, v_poster, left(v_review, 480), v_src, 'letterboxd', v_rating,
            coalesce(r.tv_id, r.movie_id), coalesce(r.pub::timestamptz, now()))
    on conflict (source_id) where origin = 'letterboxd' do update
      set rating = excluded.rating,
          note = case when s.lb_include_reviews then coalesce(excluded.note, recs.note) else null end,
          poster_url = coalesce(recs.poster_url, excluded.poster_url)
    returning (xmax = 0) into v_inserted;

    if v_inserted then n_new := n_new + 1; end if;
  end loop;

  return format('%s new, %s rated %s+ in feed', n_new, n_kept, s.lb_min_rating);
end;
$$;

-- Downloads the feed and ingests it. Runs hourly, and from the "Sync now" button.
create or replace function public.sync_letterboxd()
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  s app_settings;
  resp extensions.http_response;
  result text;
begin
  select * into s from app_settings where id = 1;
  if s.lb_username is null or s.lb_username = '' then
    return 'No Letterboxd username set';
  end if;
  begin
    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '20');
    select * into resp from extensions.http((
      'GET',
      'https://letterboxd.com/' || s.lb_username || '/rss/',
      array[extensions.http_header('User-Agent', 'Mozilla/5.0 (couchnotes; personal RSS reader)')],
      null, null
    )::extensions.http_request);
    if resp.status <> 200 then
      result := format('Letterboxd answered %s', resp.status);
    else
      result := lb_ingest(resp.content);
    end if;
  exception when others then
    result := 'Sync failed: ' || sqlerrm;
  end;
  update app_settings set lb_last_sync = now(), lb_last_result = result where id = 1;
  return result;
end;
$$;

-- Status for the send page
create or replace function public.lb_status()
returns table (username text, min_rating numeric, include_reviews boolean, last_sync timestamptz, last_result text)
language sql
security definer
set search_path = public
as $$
  select lb_username, lb_min_rating, lb_include_reviews, lb_last_sync, lb_last_result from app_settings where id = 1;
$$;

revoke all on function public.lb_ingest(text) from public, anon, authenticated;
revoke all on function public.sync_letterboxd() from public, anon;
revoke all on function public.lb_status() from public, anon;
grant execute on function public.sync_letterboxd() to authenticated;
grant execute on function public.lb_status() to authenticated;

-- The TV now also gets origin and rating, and never sees hidden picks.
drop function if exists public.tv_get_recs(text);
create function public.tv_get_recs(k text)
returns table (
  id uuid, created_at timestamptz, kind text, title text, subtitle text, year text,
  genre text, poster_url text, backdrop_url text, provider text, note text,
  voice_url text, origin text, rating numeric, verdict text, reacted_at timestamptz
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
           r.origin, r.rating, lr.verdict, lr.created_at
    from recs r
    left join lateral (
      select x.verdict, x.created_at from reactions x
      where x.rec_id = r.id order by x.created_at desc limit 1
    ) lr on true
    where not r.hidden
    order by r.created_at desc
    limit 300;
end;
$$;
revoke all on function public.tv_get_recs(text) from public;
grant execute on function public.tv_get_recs(text) to anon, authenticated;

-- Hourly sync
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'couchnotes-letterboxd';
end $$;
select cron.schedule('couchnotes-letterboxd', '23 * * * *', $cron$select public.sync_letterboxd()$cron$);

-- Your settings (edit and re-run these lines any time)
update public.app_settings
set lb_username = 'YOUR_LETTERBOXD_USERNAME',
    lb_min_rating = 3.5,
    lb_include_reviews = true
where id = 1;

-- First sync right now
select public.sync_letterboxd() as letterboxd_sync;
