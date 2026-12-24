-- 가입 국가(signup_country): 서버가 처음 판정한 접속 국가, 한 번 채우면 바뀌지 않음. country_changes: 접속 국가가 바뀐 횟수
--  - 둘 다 refresh_my_country()만 씀. profiles는 테이블 단위 INSERT·UPDATE 권한 없이 컬럼 grant만 있어 새 컬럼은 사용자가 원래 못 씀
--  - 기존 사용자는 따로 채우지 않음: 다음 판정 때 이미 판정된 나라(가입에 더 가까움)가 있으면 그 나라, 없으면 새로 판정한 나라
--
-- 되돌리기:
--   alter table public.profiles drop column signup_country, drop column country_changes;
--   refresh_my_country()는 20261223100000 본문으로 create or replace

alter table public.profiles
  add column signup_country text check (signup_country ~ '^[A-Z]{2}$'),
  add column country_changes int not null default 0;

-- 20261223100000 본문에서 마지막 UPDATE만 바뀜 (create or replace라 실행 권한은 그대로)
create or replace function public.refresh_my_country() returns text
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
  -- 가입 국가는 비어 있을 때만 채움(SET 안의 country_code는 바꾸기 전 값), 횟수는 이전 나라가 있고 다를 때만 (첫 판정은 0)
  update public.profiles set
    country_code = v_new,
    country_since = case when country_code is distinct from v_new then now() else country_since end,
    signup_country = coalesce(signup_country, country_code, v_new),
    country_changes = case when country_code <> v_new then country_changes + 1 else country_changes end
  where id = v_uid and (country_code is distinct from v_new or signup_country is null);
  return v_new;
end $$;
