-- 핀이 없는 도시에도 다시 글·채팅을 쓸 수 있게 (사용자 01-01: "되는 곳은 그대로 게시글 작성 가능하게"). 건의는 지도의 회색 작은 지명만
--   20270101010000이 사용자의 도시 등록을 통째로 없애 강릉·속초까지 "핀 건의"가 됐음 → 화면이 첫 글·채팅·방문 인증 직전에 이 함수로 등록
--   직접 INSERT는 그대로 막힘. 경험치·개척자 칭호도 없음(트래블러 그대로). 글·채팅의 "등록된 도시만"(20270101050000)도 그대로
--   하루 3곳, 정지 중이면 안 됨. 이미 있으면 조용히 끝남(둘이 같이 처음 써도 됨)
-- 되돌리기: drop function public.register_city(text, float8, float8, text, text, text); drop trigger trg_guard_suspended on public.cities;
create function public.register_city(p_name text, p_lat float8, p_lng float8, p_country_code text, p_timezone text, p_currency_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if exists (select 1 from public.cities c where lower(c.display_name) = lower(p_name) and c.country_code = p_country_code) then
    return;
  end if;
  -- 글·채팅은 이름으로 이어짐: 다른 나라의 같은 이름이면 그 도시에 섞이므로 안 됨
  if exists (select 1 from public.cities c where lower(c.display_name) = lower(p_name)) then
    raise exception 'city_name_taken' using errcode = 'P0001';
  end if;
  -- 15km 안은 한 도시 (화면 selectFoundCity와 같은 기준, 채팅방이 갈리지 않게)
  if exists (select 1 from public.cities c where private.same_place(c.lat, c.lng, p_lat, p_lng)) then
    raise exception 'city_exists' using errcode = 'P0001';
  end if;
  -- shortcut: 같은 순간에 여러 번 부르면 한두 곳 넘을 수 있음, 장난이 생기면 사람마다 잠글 것
  if (select count(*) from public.cities c where c.discoverer_id = v_uid and c.created_at > now() - interval '1 day') >= 3 then
    raise exception 'city_limit' using errcode = 'P0001';
  end if;
  if p_country_code !~ '^[A-Z]{2}$' or p_currency_code !~ '^[A-Z]{3}$' then
    raise exception 'invalid city' using errcode = '22023';
  end if;
  perform now() at time zone p_timezone; -- 모르는 시간대면 오류 (시계가 깨지지 않게)
  insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code, priority, is_official, discoverer_id)
    values (regexp_replace(lower(p_name), '\s+', '-', 'g'), p_name, p_lat, p_lng, p_timezone, p_country_code, p_currency_code, 3, false, v_uid)
    on conflict (name) do nothing;
end $$;
revoke all on function public.register_city(text, float8, float8, text, text, text) from public, anon;
grant execute on function public.register_city(text, float8, float8, text, text, text) to authenticated;
create trigger trg_guard_suspended before insert on public.cities for each row execute function private.guard_suspended();
