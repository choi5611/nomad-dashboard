-- 국기(profiles.country_code)를 서버가 요청 IP로 정한다. 예전엔 브라우저가 알아낸 나라를 직접 저장해 아무 나라나 넣을 수 있었음
--  - refresh_my_country(): 로그인 사용자가 부르면 요청 IP(cf-connecting-ip, Supabase가 넣는 헤더)의 나라를 저장. 외부 조회는 사람마다 1시간에 한 번
--  - country_since: 이 나라에서 접속하기 시작한 때 (나라가 바뀔 때만 갱신)
--  - 방문 인증: 그 도시의 나라가 서버가 정한 내 나라와 같아야 함 (20261101090005 주석의 한계 중 "클라이언트가 채운 나라" 부분이 풀림)
-- shortcut: IP 기준 나라라 실제 위치와 다를 수 있고 1시간 안의 이동은 늦게 반영됨, 더 정확한 위치 확인이 필요해지면 그때 바꿀 것
--
-- 되돌리기:
--   drop function public.refresh_my_country(), private.lookup_country(inet); drop table private.country_lookups;
--   alter table public.profiles drop column country_since, alter column country_code set default 'KR';
--   grant update (country_code) on public.profiles to authenticated;
--   check_visit_city()는 20261101090005 본문으로 create or replace

-- http 확장은 있을 때만 (운영에는 있고, CI의 빈 postgres에는 없음 → 그때 lookup_country는 null)
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'http') then
    create extension if not exists http with schema extensions;
  end if;
end $$;

alter table public.profiles add column country_since timestamptz;
-- 예전 값은 브라우저가 넣은 것이라 믿지 않음 (다음 로그인 때 서버가 채움). 새 가입자도 서버가 정하기 전에는 나라 없음
alter table public.profiles alter column country_code drop default;
update public.profiles set country_code = null where country_code is not null;
-- 사용자는 나라를 직접 못 바꿈 (country_since는 새 컬럼이라 원래 UPDATE 권한 없음)
revoke update (country_code) on public.profiles from authenticated;

-- 마지막 외부 조회 시각 (API로 안 보이는 private 스키마)
create table private.country_lookups (
  user_id uuid primary key references auth.users (id) on delete cascade,
  looked_up_at timestamptz not null
);

-- IP → 두 글자 나라 코드. 모르면 null (api.country.is: 키 없음·무료, 상업 사용 가능)
create function private.lookup_country(ip inet) returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  c_url constant text := 'https://api.country.is/';
  v_status int;
  v_body text;
  v_code text;
begin
  perform set_config('http.timeout_msec', '2000', true);
  select r.status, r.content into v_status, v_body from extensions.http_get(c_url || host(ip)) r;
  if v_status = 200 then
    v_code := v_body::json ->> 'country';
  end if;
  return case when v_code ~ '^[A-Z]{2}$' then v_code end;
exception when others then
  -- 나라를 몰라도 로그인·앱은 그대로여야 함 (확장 없음·시간 초과·깨진 응답 모두 "모름")
  return null;
end $$;
revoke all on function private.lookup_country(inet) from public, anon, authenticated;

-- 내 접속 국가를 요청 IP로 갱신하고 돌려준다 (헤더가 없거나 조회 실패·1시간 안이면 지금 값 그대로)
create function public.refresh_my_country() returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_current text;
  v_ip inet;
  v_new text;
begin
  if v_uid is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  select p.country_code into v_current from public.profiles p where p.id = v_uid;

  begin
    v_ip := (current_setting('request.headers', true)::json ->> 'cf-connecting-ip')::inet;
  exception when invalid_text_representation then
    return v_current;
  end;
  if v_ip is null then
    return v_current;
  end if;

  -- 외부 조회는 사람마다 1시간에 한 번 (조회가 실패해도 시각은 남김: 무료 한도를 연타로 쓰지 않게)
  insert into private.country_lookups as l (user_id, looked_up_at) values (v_uid, now())
  on conflict (user_id) do update set looked_up_at = excluded.looked_up_at
    where l.looked_up_at <= now() - interval '1 hour';
  if not found then
    return v_current;
  end if;

  v_new := private.lookup_country(v_ip);
  if v_new is null then
    return v_current;
  end if;
  update public.profiles set country_code = v_new, country_since = now()
    where id = v_uid and country_code is distinct from v_new;
  return v_new;
end $$;
revoke all on function public.refresh_my_country() from public, anon;
grant execute on function public.refresh_my_country() to authenticated;

-- 방문 인증: 그 도시의 나라가 넣는 사람의 서버 판정 나라와 같아야 함 (나라를 모르면 거부)
-- 같은 이름 도시가 여럿이면 공식 도시의 나라 (사용자가 만든 같은 이름 도시로 나라가 바뀌지 않게)
create or replace function public.check_visit_city()
returns trigger language plpgsql set search_path = public as $$
declare
  v_city_country text;
begin
  select country_code into v_city_country from cities where lower(display_name) = new.city_id
    order by is_official desc nulls last, created_at limit 1;
  if not found then
    raise exception 'unknown city: %', new.city_id using errcode = '23503';
  end if;
  -- 대시보드·서비스 키(auth.uid() 없음)로 넣는 기록은 나라 조건 없음
  if auth.uid() is not null
     and v_city_country is distinct from (select country_code from profiles where id = auth.uid()) then
    raise exception 'visit_country_mismatch' using errcode = 'P0001';
  end if;
  return new;
end $$;
