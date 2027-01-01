-- 도시 등록은 됐는데 글·채팅 저장이 실패하면 빈 도시가 남고 하루 3곳을 깎던 것: 다음 도시를 등록할 때 내 빈 도시를 먼저 치움
--   남이 등록한 도시, 글·메시지·방문이 하나라도 있는 도시(남의 것이라도), 운영자가 만든 핀은 안 지움. 나머지는 20270101190000과 같음
-- 되돌리기: 20270101190000_register_city.sql의 public.register_city 정의를 create or replace로 다시 실행
create or replace function public.register_city(p_name text, p_lat float8, p_lng float8, p_country_code text, p_timezone text, p_currency_code text)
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
  -- 등록만 되고 글 저장이 실패해 빈 채 남은 내 도시를 치움 (하루 3곳을 깎지 않게). 1분 안의 것은 지금 첫 글을 쓰는 중일 수 있어 둠
  -- 방문 기록은 본인도 못 지워, 인증한 도시를 비우고 다시 등록해 XP를 되풀이해 받을 수는 없음
  -- shortcut: 글이 아주 많아지면 posts(city_id) 색인이 필요 (내가 등록한 도시가 있을 때만 훑음)
  delete from public.cities c
    where c.discoverer_id = v_uid and c.priority = 3 and not c.is_official and c.created_at < now() - interval '1 minute'
      and not exists (select 1 from public.posts p where p.city_id = lower(c.display_name))
      and not exists (select 1 from public.messages m where m.city_id = lower(c.display_name))
      and not exists (select 1 from public.visits v where v.city_id = lower(c.display_name));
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
