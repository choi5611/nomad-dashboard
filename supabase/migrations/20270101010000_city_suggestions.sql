-- 핀(도시)은 운영자만 만듦, 사용자는 건의 (사용자 2027-01-01 결정). 개척자 칭호는 없애고 트래블러(첫 방문 인증)로.
--   건의에는 지도·검색에서 고른 장소 정보와 건의한 사람만. 운영자가 처리하면(핀 생성·거절) 그 건의는 지움
--   거주지 기능이 생기면 트래블러에서 사는 도시를 뺄 것
--
-- 되돌리기: drop function public.suggest_city(text, float8, float8, text, text, text, jsonb), public.admin_city_suggestions(),
--   public.admin_handle_city_suggestion(uuid, boolean, text, text); drop table public.city_suggestions;
--   20261101090005의 guard_city_discovery·20261101000000의 award_xp_on_city와 트리거·정책·INSERT 권한을 다시 만들기

-- 1) 사용자가 도시를 직접 넣는 길을 없앰 (글쓰기 → 등록 → 개척자·+100 XP)
drop policy if exists "Authenticated users can discover cities" on public.cities;
revoke insert on public.cities from anon, authenticated; -- 칸별 INSERT 권한도 함께 회수됨
drop trigger if exists trg_city_discovery_guard on public.cities;
drop trigger if exists trg_xp_city_insert on public.cities; -- 운영자가 핀을 만들어도 XP 없음
drop trigger if exists trg_badges_city on public.cities;
drop trigger if exists trg_guard_suspended on public.cities; -- 정지 확인은 건의 표에서
drop function if exists public.guard_city_discovery();
drop function if exists public.award_xp_on_city();

-- 2) 개척자 → 트래블러: 서버가 나라를 확인한 첫 방문 인증 (확인 전인 2026-12-24 이전 방문은 안 셈, globe_trotter와 같은 기준)
CREATE OR REPLACE FUNCTION private.award_badges(p_uid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_earned text[];
begin
  v_earned := array_remove(array[
    case when exists (select 1 from public.posts x where x.author_id = p_uid) then 'first_step' end,
    case when exists (select 1 from public.visits v where v.user_id = p_uid and v.created_at >= timestamptz '2026-12-24 00:00:00+09') then 'traveler' end,
    case when exists (select 1 from public.chat_rooms r join public.room_members m on m.room_id = r.id
                      where r.created_by = p_uid and m.user_id <> p_uid) then 'connector' end,
    case when (select count(distinct c.country_code) from public.visits v
               cross join lateral (select x.country_code from public.cities x where lower(x.display_name) = v.city_id
                                   order by x.is_official desc nulls last, x.created_at limit 1) c
               where v.user_id = p_uid and v.created_at >= timestamptz '2026-12-24 00:00:00+09') >= 3 then 'globe_trotter' end
  ], null);
  -- 동시에 두 번 불려도 행 잠금 뒤 다시 확인하는 WHERE·SET이 지금 badges를 보므로 중복이 생기지 않음
  update public.profiles p
    set badges = coalesce(p.badges, '[]') || (select jsonb_agg(b) from unnest(v_earned) b where not coalesce(p.badges, '[]') ? b)
    where p.id = p_uid and not coalesce(p.badges, '[]') ?& v_earned;
end $function$;
update public.profiles set badges = badges - 'pioneer' where badges ? 'pioneer';
select private.backfill_badges();

-- 3) 건의
create table public.city_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  display_name text not null check (btrim(display_name) <> '' and char_length(display_name) <= 60 and display_name !~ '[[:cntrl:]]'),
  names jsonb not null default '{}',
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  timezone text not null,
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now(),
  unique (user_id, display_name)
);
-- 정책 없음 = 아래 함수로만 읽고 씀
alter table public.city_suggestions enable row level security;
revoke all on public.city_suggestions from public, anon, authenticated;
create trigger trg_guard_suspended before insert on public.city_suggestions
  for each row execute function private.guard_suspended();

-- 같은 곳(약 15km 안, 화면 selectFoundCity와 같은 기준)
create function private.same_place(a_lat float8, a_lng float8, b_lat float8, b_lng float8) returns boolean
language sql immutable set search_path = '' as $$ select abs(a_lat - b_lat) < 0.15 and abs(a_lng - b_lng) < 0.15 $$;
revoke all on function private.same_place(float8, float8, float8, float8) from public, anon, authenticated;

create function public.suggest_city(p_name text, p_lat float8, p_lng float8, p_country_code text, p_timezone text, p_currency_code text, p_names jsonb default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_names jsonb;
begin
  if v_uid is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if exists (select 1 from public.cities c where private.same_place(c.lat, c.lng, p_lat, p_lng) or lower(c.display_name) = lower(p_name)) then
    raise exception 'city_exists' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.city_suggestions s where s.user_id = v_uid and (s.display_name = p_name or private.same_place(s.lat, s.lng, p_lat, p_lng))) then
    raise exception 'already_suggested' using errcode = 'P0001';
  end if;
  -- shortcut: 처리된 건의는 지워져 세지 않음, 장난이 많아지면 횟수를 따로 셀 것
  if (select count(*) from public.city_suggestions s where s.user_id = v_uid and s.created_at > now() - interval '1 day') >= 3 then
    raise exception 'suggestion_limit' using errcode = 'P0001';
  end if;
  perform now() at time zone p_timezone; -- 모르는 시간대면 오류 (시계가 깨지지 않게)
  -- 보일 이름은 한국어·영어만, 60자까지 (운영자가 핀을 만들 때 고침)
  select coalesce(jsonb_object_agg(e.key, left(btrim(e.value #>> '{}'), 60)), '{}') into v_names
    from jsonb_each(case when jsonb_typeof(p_names) = 'object' then p_names else '{}' end) e
    where e.key in ('ko', 'en') and jsonb_typeof(e.value) = 'string' and btrim(e.value #>> '{}') <> '';
  insert into public.city_suggestions (user_id, display_name, names, lat, lng, country_code, timezone, currency_code)
    values (v_uid, p_name, v_names, p_lat, p_lng, p_country_code, p_timezone, p_currency_code);
end $$;

-- 운영자: 같은 이름·나라끼리 묶어 많이 건의한 순. 누가 건의했는지는 내보내지 않음 (판단에 필요 없음)
create function public.admin_city_suggestions() returns table (
  id uuid, display_name text, names jsonb, lat float8, lng float8, country_code text, timezone text, currency_code text, suggest_count int, first_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  return query
    select x.id, x.display_name, x.names, x.lat, x.lng, x.country_code, x.timezone, x.currency_code, x.n, x.first_at
    from (
      select distinct on (s.display_name, s.country_code) s.*,
        count(*) over w::int as n, min(s.created_at) over w as first_at
      from public.city_suggestions s
      window w as (partition by s.display_name, s.country_code)
      order by s.display_name, s.country_code, s.created_at
    ) x
    order by x.n desc, x.first_at
    limit 100;
end $$;

-- 운영자: 승인이면 핀 생성(보일 이름은 다듬은 값), 거절이면 지우기만. 같은 곳의 건의를 함께 지움
create function public.admin_handle_city_suggestion(p_id uuid, p_approve boolean, p_name_en text default null, p_name_ko text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.city_suggestions;
begin
  if not private.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  select * into s from public.city_suggestions x where x.id = p_id for update;
  if not found then
    raise exception 'already_handled' using errcode = 'P0001';
  end if;
  if p_approve then
    if coalesce(btrim(p_name_en), '') = '' or coalesce(btrim(p_name_ko), '') = '' or char_length(p_name_en) > 60 or char_length(p_name_ko) > 60 then
      raise exception 'name_required' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.cities c where private.same_place(c.lat, c.lng, s.lat, s.lng) or lower(c.display_name) = lower(s.display_name)) then
      raise exception 'city_exists' using errcode = 'P0001';
    end if;
    -- display_name은 글·채팅방을 잇는 이름이라 건의된 그대로 (채팅방이 갈라지지 않게), 화면에는 names가 보임
    insert into public.cities (name, display_name, names, lat, lng, timezone, country_code, currency_code, priority, is_official)
      values (regexp_replace(lower(s.display_name), '\s+', '-', 'g'), s.display_name,
        jsonb_build_object('en', btrim(p_name_en), 'ko', btrim(p_name_ko)), s.lat, s.lng, s.timezone, s.country_code, s.currency_code, 2, true);
  end if;
  delete from public.city_suggestions x
    where x.id = s.id or (x.country_code = s.country_code and (x.display_name = s.display_name or private.same_place(x.lat, x.lng, s.lat, s.lng)));
end $$;

revoke all on function public.suggest_city(text, float8, float8, text, text, text, jsonb), public.admin_city_suggestions(),
  public.admin_handle_city_suggestion(uuid, boolean, text, text) from public, anon;
grant execute on function public.suggest_city(text, float8, float8, text, text, text, jsonb), public.admin_city_suggestions(),
  public.admin_handle_city_suggestion(uuid, boolean, text, text) to authenticated;

-- 4) 내 데이터 내보내기에 건의를 넣음 (나머지는 20261228130000과 같음)
CREATE OR REPLACE FUNCTION public.export_my_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'exported_at', now(),
    'account', (select jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at, 'provider', u.raw_app_meta_data ->> 'provider')
                from auth.users u where u.id = v_uid),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = v_uid),
    'posts', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.posts x where x.author_id = v_uid),
    'comments', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.comments x where x.author_id = v_uid),
    'likes', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.likes x where x.user_id = v_uid),
    'visits', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.visits x where x.user_id = v_uid),
    'friendships', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.friendships x
                    where v_uid in (x.user_id, x.friend_id)),
    'city_messages', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.messages x where x.author_id = v_uid),
    'direct_messages', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.direct_messages x
                        where x.sender_id = v_uid or (x.room_id is null and x.receiver_id = v_uid)
                           or x.id in (select a.message_id from public.anonymous_message_senders a where a.sender_id = v_uid)),
    'rooms_created', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.chat_rooms x where x.created_by = v_uid),
    'room_memberships', (select coalesce(jsonb_agg(to_jsonb(x) order by x.joined_at), '[]') from public.room_members x where x.user_id = v_uid),
    'lounge_nicknames', (select coalesce(jsonb_agg(jsonb_build_object('room_id', x.room_id, 'nickname', private.lounge_nickname_text(x.adj, x.noun, x.n),
                           'created_at', x.created_at) order by x.created_at), '[]') from private.lounge_nicknames x where x.user_id = v_uid),
    'hidden_chats', (select coalesce(jsonb_agg(jsonb_build_object('partner_id', x.partner_id, 'hidden_at', x.hidden_at) order by x.hidden_at), '[]')
                     from public.hidden_chats x where x.user_id = v_uid),
    'blocks', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.user_blocks x where x.blocker_id = v_uid),
    'reports', (select coalesce(jsonb_agg(to_jsonb(x) - 'snapshot' - 'target_user_id' order by x.created_at), '[]') from public.reports x where x.reporter_id = v_uid),
    'notifications', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.notifications x where x.receiver_id = v_uid),
    'city_suggestions', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.city_suggestions x where x.user_id = v_uid),
    'discovered_cities', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'created_at', x.created_at) order by x.created_at), '[]')
                          from public.cities x where x.discoverer_id = v_uid)
  );
end $function$;
