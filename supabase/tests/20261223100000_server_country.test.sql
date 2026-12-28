-- 20261223100000_server_country: 국기(접속 국가)는 서버가 요청 IP로 정하고, 방문 인증은 그 나라의 도시만
--   refresh_my_country()는 cf-connecting-ip 헤더 → private.lookup_country(외부 조회) → profiles.country_code·country_since
--   외부 조회는 아래에서 가짜 함수로 바꿔 네트워크 없이 시험 (호출 수·받은 IP를 기록)
begin;

select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code) values
  ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'),
  ('tokyo', 'Tokyo', 35.6762, 139.6503, 'Asia/Tokyo', 'JP', 'JPY');

-------------------------------------------------------------------------------
-- 구조: 새 가입자는 나라 없음, 함수·표 권한
-------------------------------------------------------------------------------
select tests.ok((select bool_and(country_code is null and country_since is null) from profiles), '새 가입자는 나라·시작 시각 없음 (예전 기본값 KR 아님)');
select tests.ok(not has_function_privilege('anon', 'public.refresh_my_country(text)', 'execute')
  and has_function_privilege('authenticated', 'public.refresh_my_country(text)', 'execute'), 'refresh_my_country: 로그인 사용자만 실행');
select tests.ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'public.refresh_my_country(text)'::regprocedure),
  'refresh_my_country: security definer · search_path ''''');
select tests.ok(not has_schema_privilege('anon', 'private', 'usage') and not has_schema_privilege('authenticated', 'private', 'usage')
  and not has_table_privilege('authenticated', 'private.country_lookups', 'select')
  and not has_function_privilege('authenticated', 'private.lookup_country(inet)', 'execute'), '조회 시각·조회 함수는 API로 안 보임');
select tests.ok(not has_column_privilege('authenticated', 'public.profiles', 'country_code', 'update')
  and not has_column_privilege('authenticated', 'public.profiles', 'country_since', 'update'), '나라·시작 시각 UPDATE 권한 없음');
-- 엣지: http 확장이 없으면(CI의 빈 postgres) 진짜 조회 함수는 오류 없이 null
select tests.ok(not exists (select 1 from pg_extension where extname = 'http'), '전제: 이 DB에는 http 확장 없음 (아래에서 http_get을 흉내 냄)');
select tests.ok(private.lookup_country('203.0.113.7') is null, '확장 없음 → 조회 함수 null');

-- 진짜 조회 함수의 응답 처리: http_get을 흉내 내 받은 주소·시간 제한을 남기고 tests.http_status·http_body를 돌려줌
create function extensions.http_get(uri varchar) returns table (status int, content varchar) language plpgsql as $$
begin
  perform set_config('tests.http_uri', uri, true);
  perform set_config('tests.http_timeout', current_setting('http.timeout_msec', true), true);
  return query select current_setting('tests.http_status')::int, current_setting('tests.http_body')::varchar;
end $$;
create function pg_temp.http(status int, body text, ip inet default '203.0.113.7') returns text language sql as $$
  select set_config('tests.http_status', status::text, true), set_config('tests.http_body', body, true);
  select private.lookup_country(ip);
$$;
select tests.ok(pg_temp.http(200, '{"ip":"203.0.113.7","country":"TH"}') = 'TH', '200 + 두 글자 대문자 → TH');
select tests.ok(current_setting('tests.http_uri') = 'https://api.country.is/203.0.113.7' and current_setting('tests.http_timeout') = '2000',
  '주소는 api.country.is/<IP>, 시간 제한 2초');
select tests.ok(pg_temp.http(200, '{"country":"JP"}', '2001:db8::7/64') = 'JP' and current_setting('tests.http_uri') = 'https://api.country.is/2001:db8::7',
  'IPv6 (마스크는 빼고 주소만)');
-- 막혀야 함: 오류 응답·이상한 값·깨진 응답은 모두 null (예외 없이)
select tests.ok(pg_temp.http(404, '{"error":{"code":404}}') is null, '404 → null');
select tests.ok(pg_temp.http(429, '{"country":"TH"}') is null, '429(한도 초과)면 본문에 나라가 있어도 null');
select tests.ok(pg_temp.http(200, '{"country":"th"}') is null, '소문자 → null');
select tests.ok(pg_temp.http(200, '{"country":"THA"}') is null, '세 글자 → null');
select tests.ok(pg_temp.http(200, '{"country":null}') is null, '나라 없음 → null');
select tests.ok(pg_temp.http(200, '{"country":"T1"}') is null, '숫자 섞임 → null');
select tests.ok(pg_temp.http(200, '<html>오류</html>') is null, 'JSON 아님 → null');
select tests.ok(pg_temp.http(200, '') is null, '빈 본문 → null');

-- 가짜 조회: tests.fake_country(빈 값이면 실패 = null)를 돌려주고, 호출 수·받은 IP를 남김
create or replace function private.lookup_country(ip inet) returns text language plpgsql set search_path = '' as $$
begin
  perform set_config('tests.lookups', (coalesce(nullif(current_setting('tests.lookups', true), ''), '0')::int + 1)::text, true);
  perform set_config('tests.last_ip', host(ip), true);
  return nullif(current_setting('tests.fake_country', true), '');
end $$;
create function pg_temp.lookups() returns int language sql as $$
  select coalesce(nullif(current_setting('tests.lookups', true), ''), '0')::int
$$;
create function pg_temp.header(ip text) returns void language sql as $$
  select set_config('request.headers', case when ip is null then '{}' else json_build_object('cf-connecting-ip', ip)::text end, true)
$$;
create function pg_temp.fake(code text) returns void language sql as $$
  select set_config('tests.fake_country', coalesce(code, ''), true)
$$;
-- 1시간 지난 것으로 (now()는 트랜잭션 안에서 고정이라 시각을 옮겨서 시험)
create function pg_temp.hour_later(name text) returns void language sql as $$
  update private.country_lookups set looked_up_at = now() - interval '61 minutes' where user_id = tests.id(name)
$$;
create function pg_temp.country(name text) returns text language sql as $$
  select country_code from public.profiles where id = tests.id(name)
$$;
create function pg_temp.since(name text) returns timestamptz language sql as $$
  select country_since from public.profiles where id = tests.id(name)
$$;

-------------------------------------------------------------------------------
-- 막혀야 함: 로그인 안 한 사람, 나라 직접 쓰기, 남의 프로필
-------------------------------------------------------------------------------
select pg_temp.header('203.0.113.7'), pg_temp.fake('TH');
select tests.login_anon();
select tests.expect_error($$select public.refresh_my_country()$$, 'permission denied for function refresh_my_country');
select tests.logout();
select tests.ok(pg_temp.lookups() = 0, '비로그인: 조회 안 함');

select tests.login(tests.id('alice'));
select tests.expect_error($$update profiles set country_code = 'TH' where id = tests.id('alice')$$, 'permission denied for table profiles');
select tests.expect_error($$update profiles set country_since = now() - interval '1 year' where id = tests.id('alice')$$, 'permission denied for table profiles');
select tests.expect_error($$update profiles set bio = '안녕', country_code = 'TH' where id = tests.id('alice')$$, 'permission denied for table profiles');
select tests.expect_error($$update profiles set country_code = 'TH' where id = tests.id('bob')$$, 'permission denied for table profiles');
select tests.expect_error($$insert into private.country_lookups (user_id, looked_up_at) values (tests.id('alice'), now() - interval '1 day')$$, 'permission denied for schema private');
select tests.expect_error($$select private.lookup_country('203.0.113.7')$$, 'permission denied for schema private');
-- 나라 말고 다른 칸은 여전히 고칠 수 있음
select tests.expect_rows($$update profiles set bio = '안녕' where id = tests.id('alice')$$, 1);
select tests.logout();
select tests.ok(pg_temp.country('alice') is null and pg_temp.country('bob') is null and pg_temp.lookups() = 0, '직접 쓰기 막힌 뒤 나라 그대로 없음');

-------------------------------------------------------------------------------
-- 막혀야 함: 헤더 없음·깨진 IP면 조회도 저장도 안 함 (1시간 제한 시각도 안 남김)
-------------------------------------------------------------------------------
select tests.login(tests.id('alice'));
select set_config('request.headers', '', true);
select tests.ok(public.refresh_my_country() is null, '헤더 설정이 빈 값 → 지금 값(null)');
select pg_temp.header(null);
select tests.ok(public.refresh_my_country() is null, 'cf-connecting-ip 없음 → 지금 값(null)');
select pg_temp.header('not-an-ip');
select tests.ok(public.refresh_my_country() is null, '깨진 IP → 지금 값(null)');
select pg_temp.header('');
select tests.ok(public.refresh_my_country() is null, '빈 IP → 지금 값(null)');
select tests.logout();
select tests.ok(pg_temp.lookups() = 0 and pg_temp.country('alice') is null and not exists (select 1 from private.country_lookups),
  '헤더가 없거나 깨지면 조회 0번, 나라·조회 시각 안 남음');

-------------------------------------------------------------------------------
-- 되어야 함: 헤더의 IP로 나라 저장, 시작 시각 채움
-------------------------------------------------------------------------------
select pg_temp.header('203.0.113.7'), pg_temp.fake('TH');
select tests.login(tests.id('alice'));
select tests.ok(public.refresh_my_country() = 'TH', '돌려준 값 TH');
select tests.logout();
select tests.ok(pg_temp.country('alice') = 'TH' and pg_temp.since('alice') = now(), 'alice 나라 TH, 시작 시각 지금');
select tests.ok(pg_temp.lookups() = 1 and current_setting('tests.last_ip') = '203.0.113.7', '조회 1번, 헤더의 IP로');
select tests.ok(pg_temp.country('bob') is null, '남(bob)의 나라는 그대로');

-- 막혀야 함: 1시간 안에 다시 부르면 외부 조회 없이 지금 값 (다른 나라를 돌려줄 상황이어도)
select pg_temp.fake('JP');
select tests.login(tests.id('alice'));
select tests.ok(public.refresh_my_country() = 'TH', '1시간 안: 지금 값 TH');
select tests.ok(public.refresh_my_country() = 'TH', '1시간 안 연타: 지금 값 TH');
select tests.logout();
select tests.ok(pg_temp.lookups() = 1 and pg_temp.country('alice') = 'TH', '1시간 안 재호출은 조회 안 함');

-- 엣지: 1시간 뒤 같은 나라로 다시 판정되면 시작 시각은 그대로
update profiles set country_since = '2026-12-01T00:00:00Z' where id = tests.id('alice');
select pg_temp.hour_later('alice'), pg_temp.fake('TH');
select tests.login(tests.id('alice'));
select tests.ok(public.refresh_my_country() = 'TH', '1시간 뒤 같은 나라 TH');
select tests.logout();
select tests.ok(pg_temp.lookups() = 2 and pg_temp.country('alice') = 'TH' and pg_temp.since('alice') = '2026-12-01T00:00:00Z',
  '같은 나라면 시작 시각 그대로');

-- 1시간 뒤 다른 나라면 나라·시작 시각 모두 바뀜
select pg_temp.hour_later('alice'), pg_temp.fake('JP'), pg_temp.header('2001:db8::7');
select tests.login(tests.id('alice'));
select tests.ok(public.refresh_my_country() = 'JP', '다른 나라 JP');
select tests.logout();
select tests.ok(pg_temp.lookups() = 3 and pg_temp.country('alice') = 'JP' and pg_temp.since('alice') = now()
  and current_setting('tests.last_ip') = '2001:db8::7', '나라 JP·시작 시각 지금 (IPv6 헤더)');

-- 막혀야 함: 조회 실패(null)면 기존 값 유지
update profiles set country_since = '2026-12-01T00:00:00Z' where id = tests.id('alice');
select pg_temp.hour_later('alice'), pg_temp.fake(null);
select tests.login(tests.id('alice'));
select tests.ok(public.refresh_my_country() = 'JP', '조회 실패: 지금 값 JP');
select tests.logout();
select tests.ok(pg_temp.lookups() = 4 and pg_temp.country('alice') = 'JP' and pg_temp.since('alice') = '2026-12-01T00:00:00Z',
  '조회 실패면 나라·시작 시각 그대로');
-- 실패한 조회도 시각을 남겨 1시간 안에는 다시 조회하지 않음
select pg_temp.fake('TH');
select tests.login(tests.id('alice'));
select tests.ok(public.refresh_my_country() = 'JP', '실패 직후 재호출: 지금 값');
select tests.logout();
select tests.ok(pg_temp.lookups() = 4, '실패 직후 재호출도 조회 안 함');

-- bob이 불러도 bob 것만 바뀜 (1시간 제한도 사람마다)
select pg_temp.header('198.51.100.9'), pg_temp.fake('KR');
select tests.login(tests.id('bob'));
select tests.ok(public.refresh_my_country() = 'KR', 'bob KR');
select tests.logout();
select tests.ok(pg_temp.lookups() = 5 and pg_temp.country('bob') = 'KR' and pg_temp.country('alice') = 'JP', 'bob만 KR, alice는 JP 그대로');

-------------------------------------------------------------------------------
-- 방문 인증: 서버가 정한 내 나라의 도시만 (DashboardOverlay.tsx 모양)
-------------------------------------------------------------------------------
select tests.login(tests.id('alice')); -- JP
select tests.expect_error($$insert into visits (user_id, city_id) values (tests.id('alice'), 'seoul')$$, 'visit_country_mismatch');
select tests.expect_rows($$insert into visits (user_id, city_id) values (tests.id('alice'), 'tokyo')$$, 1);
select tests.login(tests.id('carol')); -- 나라 없음
select tests.expect_error($$insert into visits (user_id, city_id) values (tests.id('carol'), 'seoul')$$, 'visit_country_mismatch');
select tests.expect_error($$insert into visits (user_id, city_id) values (tests.id('carol'), 'tokyo')$$, 'visit_country_mismatch');
-- 없는 도시는 예전처럼 unknown city
select tests.expect_error($$insert into visits (user_id, city_id) values (tests.id('carol'), 'atlantis')$$, 'unknown city');
select tests.logout();

-- 막혀야 함: 같은 이름의 사용자 도시가 있어도 공식 도시의 나라로 판정
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code, priority, is_official)
  values ('tokyo-kr', 'Tokyo', 37.4, 127.1, 'Asia/Seoul', 'KR', 'KRW', 3, false);
select tests.login(tests.id('bob')); -- KR
select tests.expect_error($$insert into visits (user_id, city_id) values (tests.id('bob'), 'tokyo')$$, 'visit_country_mismatch');
select tests.expect_rows($$insert into visits (user_id, city_id) values (tests.id('bob'), 'seoul')$$, 1);
select tests.logout();

-- 대시보드·서비스 키(auth.uid() 없음)로 넣는 기록은 나라 조건 없음
select tests.expect_rows($$insert into visits (user_id, city_id) values (tests.id('carol'), 'seoul')$$, 1);
select tests.ok((select count(*) from visits) = 3 and (select xp from profiles where id = tests.id('alice')) = 50
  and (select xp from profiles where id = tests.id('bob')) = 50, '허용된 방문 3개, 방문 XP +50 그대로');

rollback;
