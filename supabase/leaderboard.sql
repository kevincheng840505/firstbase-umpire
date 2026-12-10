-- SAFE or OUT 一壘審挑戰 — shared nickname leaderboard (Supabase / Postgres)
-- Apply once in the Supabase SQL editor (or as a migration). Safe to re-run.
--
-- The browser never touches the tables directly: RLS is on with no policies and
-- anon/authenticated have no table grants. Everything goes through three RPCs:
--   start_game(p_mode)                                  -> uuid ticket for one game
--   submit_score(p_game, p_nickname, p_score, p_correct, p_avg_rt) -> {ok, rank, best, ...}
--   leaderboard(p_mode, p_period, p_limit)              -> best score per nickname
--
-- Anti-abuse: one-shot game tickets issued by the server (a score needs a real
-- ticket that is >= 30 s old), score bounded by the game's own maximum per
-- correct call, nickname length / charset / blocklist, per-IP rate limits.
-- `mode` lets other bases (2B / 3B / home) get their own boards later.

create table if not exists public.lb_games (
  id         uuid primary key default gen_random_uuid(),
  mode       text not null default '1b',
  ip         text,
  started_at timestamptz not null default now(),
  used_at    timestamptz
);
create index if not exists lb_games_ip_time on public.lb_games (ip, started_at);

create table if not exists public.lb_scores (
  id           bigint generated always as identity primary key,
  mode         text not null default '1b',
  nickname     text not null,
  nickname_key text not null,
  score        int  not null check (score between 0 and 50000),
  correct      int  not null check (correct between 0 and 100),
  avg_rt       real,
  game_id      uuid unique references public.lb_games (id) on delete set null,
  ip           text,
  created_at   timestamptz not null default now()
);
create index if not exists lb_scores_board on public.lb_scores (mode, score desc, created_at);
create index if not exists lb_scores_ip_time on public.lb_scores (ip, created_at);

alter table public.lb_games  enable row level security;
alter table public.lb_scores enable row level security;
revoke all on public.lb_games, public.lb_scores from anon, authenticated;

-- caller IP as seen by the Supabase API gateway
create or replace function public.lb_client_ip() returns text
language sql stable set search_path = '' as $$
  select coalesce(
    nullif(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1), ''),
    current_setting('request.headers', true)::json ->> 'cf-connecting-ip',
    'unknown');
$$;
revoke all on function public.lb_client_ip() from public, anon, authenticated;

-- per-mode rules: plays per game, max points per correct call, shortest real game
create or replace function public.lb_mode_rules(p_mode text, out plays int, out max_per_correct int, out min_seconds int)
language sql immutable set search_path = '' as $$
  select case p_mode when '1b' then 10 end, case p_mode when '1b' then 2100 end, case p_mode when '1b' then 40 end;
$$;
revoke all on function public.lb_mode_rules(text) from public, anon, authenticated;

create or replace function public.start_game(p_mode text default '1b') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_ip text := public.lb_client_ip(); v_id uuid;
begin
  if (public.lb_mode_rules(p_mode)).plays is null then raise exception 'unknown mode'; end if;
  if (select count(*) from public.lb_games where ip = v_ip and started_at > now() - interval '10 minutes') >= 40 then
    raise exception 'rate limited';
  end if;
  delete from public.lb_games where started_at < now() - interval '2 days';  -- housekeeping
  insert into public.lb_games (mode, ip) values (p_mode, v_ip) returning id into v_id;
  return v_id;
end $$;

create or replace function public.submit_score(p_game uuid, p_nickname text, p_score int, p_correct int, p_avg_rt real default null)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_ip   text := public.lb_client_ip();
  v_game public.lb_games%rowtype;
  v_r    record;
  v_nick text;
  v_key  text;
  v_best int;
  v_rank int;
  v_bad  text[] := array['fuck','shit','bitch','cunt','nigger','nigga','faggot','dick','pussy','asshole',
                         '幹你','幹妳','操你','肏','屌你','雞掰','機掰','鸡巴','靠北','靠杯','林北','恁娘','你娘','妳娘','老母','王八','智障','白癡','白痴','去死','傻逼','傻b','sb'];
  w text;
begin
  -- nickname: trim, collapse spaces, 1-12 chars, letters/digits/CJK/kana/hangul and a few symbols
  v_nick := regexp_replace(btrim(coalesce(p_nickname, '')), '\s+', ' ', 'g');
  if char_length(v_nick) < 1 or char_length(v_nick) > 12 then
    return json_build_object('ok', false, 'error', 'nickname_length');
  end if;
  if v_nick !~ '^[A-Za-z0-9 _.\-·぀-ヿ㐀-鿿가-힯０-９Ａ-Ｚａ-ｚ]+$' then
    return json_build_object('ok', false, 'error', 'nickname_chars');
  end if;
  v_key := lower(replace(replace(replace(v_nick, ' ', ''), '_', ''), '.', ''));
  foreach w in array v_bad loop
    if (w = 'sb' and v_key = 'sb') or (w <> 'sb' and position(w in v_key) > 0) then
      return json_build_object('ok', false, 'error', 'nickname_blocked');
    end if;
  end loop;

  if (select count(*) from public.lb_scores where ip = v_ip and created_at > now() - interval '10 minutes') >= 15 then
    return json_build_object('ok', false, 'error', 'rate_limited');
  end if;

  select * into v_game from public.lb_games where id = p_game for update;
  if not found then return json_build_object('ok', false, 'error', 'no_game'); end if;
  if v_game.used_at is not null then return json_build_object('ok', false, 'error', 'already_submitted'); end if;
  v_r := public.lb_mode_rules(v_game.mode);
  if now() - v_game.started_at < make_interval(secs => v_r.min_seconds) or now() - v_game.started_at > interval '6 hours' then
    return json_build_object('ok', false, 'error', 'bad_timing');
  end if;
  if p_correct is null or p_score is null or p_correct < 0 or p_correct > v_r.plays
     or p_score < 0 or p_score > p_correct * v_r.max_per_correct
     or (p_correct > 0 and p_score < p_correct * 300)              -- every correct call is worth >= 300
     or (p_avg_rt is not null and (p_avg_rt < 0 or p_avg_rt > 5)) then
    return json_build_object('ok', false, 'error', 'bad_score');
  end if;

  update public.lb_games set used_at = now() where id = v_game.id;
  insert into public.lb_scores (mode, nickname, nickname_key, score, correct, avg_rt, game_id, ip)
  values (v_game.mode, v_nick, v_key, p_score, p_correct, p_avg_rt, v_game.id, v_ip);

  select max(score) into v_best from public.lb_scores where mode = v_game.mode and nickname_key = v_key;
  select count(*) + 1 into v_rank from (
    select max(score) s from public.lb_scores where mode = v_game.mode group by nickname_key
  ) b where b.s > v_best;
  return json_build_object('ok', true, 'nickname', v_nick, 'score', p_score, 'best', v_best, 'rank', v_rank,
                           'personal_best', p_score >= v_best);
end $$;

-- best run per nickname; p_period: 'all' | 'week' | 'day'
create or replace function public.leaderboard(p_mode text default '1b', p_period text default 'all', p_limit int default 50)
returns table (rank int, nickname text, score int, correct int, avg_rt real, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with f as (
    select s.* from public.lb_scores s
    where s.mode = p_mode
      and s.created_at > case p_period when 'week' then now() - interval '7 days'
                                       when 'day'  then now() - interval '1 day'
                                       else '-infinity'::timestamptz end
  ), b as (
    select distinct on (f.nickname_key) f.nickname, f.score, f.correct, f.avg_rt, f.created_at
    from f order by f.nickname_key, f.score desc, f.created_at asc
  )
  select (rank() over (order by b.score desc))::int, b.nickname, b.score, b.correct, b.avg_rt, b.created_at
  from b order by b.score desc, b.created_at asc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

revoke all on function public.start_game(text), public.submit_score(uuid, text, int, int, real), public.leaderboard(text, text, int) from public;
grant execute on function public.start_game(text), public.submit_score(uuid, text, int, int, real), public.leaderboard(text, text, int) to anon, authenticated;
