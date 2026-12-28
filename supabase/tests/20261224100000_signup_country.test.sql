-- 20261224100000_signup_country: 가입 국가(signup_country)는 처음 판정한 나라로 한 번만, country_changes는 나라가 바뀔 때만 +1
--   외부 조회는 20261223100000_server_country 테스트처럼 가짜 함수로 바꿔 네트워크 없이 시험
begin;

select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave');

-------------------------------------------------------------------------------
-- 구조: 새 가입자는 비어 있음, 권한
-------------------------------------------------------------------------------
select tests.ok((select bool_and(signup_country is null and country_changes = 0) from profiles), '새 가입자: 가입 국가 없음, 횟수 0');
-- 새 컬럼이 테이블 단위 grant로 열리지 않음 (profiles는 컬럼 grant만)
select tests.ok(not has_table_privilege('authenticated', 'public.profiles', 'update') and not has_table_privilege('authenticated', 'public.profiles', 'insert')
  and not has_table_privilege('anon', 'public.profiles', 'update') and not has_table_privilege('anon', 'public.profiles', 'insert'),
  'profiles 테이블 단위 INSERT·UPDATE 권한 없음');
select tests.ok(not has_column_privilege(r, 'public.profiles', c, p), r || ' ' || c || ' ' || p || ' 권한 없음')
  from unnest(array['anon', 'authenticated']) r, unnest(array['signup_country', 'country_changes']) c, unnest(array['update', 'insert']) p;
select tests.ok(not has_function_privilege('anon', 'public.refresh_my_country(text)', 'execute')
  and has_function_privilege('authenticated', 'public.refresh_my_country(text)', 'execute'), 'refresh_my_country: 로그인 사용자만 실행 (교체 뒤에도)');
select tests.ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'public.refresh_my_country(text)'::regprocedure),
  'refresh_my_country: security definer · search_path '''' (교체 뒤에도)');

-- 막혀야 함: 두 글자 대문자가 아닌 가입 국가, 빈 횟수 (서비스 키·대시보드로 넣어도)
select tests.expect_error($$update profiles set signup_country = 'kr' where id = tests.id('dave')$$, '23514');
select tests.expect_error($$update profiles set signup_country = 'KOR' where id = tests.id('dave')$$, '23514');
select tests.expect_error($$update profiles set signup_country = 'K1' where id = tests.id('dave')$$, '23514');
select tests.expect_error($$update profiles set signup_country = '' where id = tests.id('dave')$$, '23514');
select tests.expect_error($$update profiles set country_changes = null where id = tests.id('dave')$$, '23502');
select tests.expect_rows($$update profiles set signup_country = 'KR' where id = tests.id('dave')$$, 1);
update profiles set signup_country = null where id = tests.id('dave');

-- 가짜 조회: tests.fake_country(빈 값이면 실패 = null)를 돌려주고 호출 수를 남김
create or replace function private.lookup_country(ip inet) returns text language plpgsql set search_path = '' as $$
begin
  perform set_config('tests.lookups', (coalesce(nullif(current_setting('tests.lookups', true), ''), '0')::int + 1)::text, true);
  return nullif(current_setting('tests.fake_country', true), '');
end $$;
create function pg_temp.lookups() returns int language sql as $$
  select coalesce(nullif(current_setting('tests.lookups', true), ''), '0')::int
$$;
create function pg_temp.fake(code text) returns void language sql as $$
  select set_config('tests.fake_country', coalesce(code, ''), true)
$$;
-- 1시간 지난 것으로 (now()는 트랜잭션 안에서 고정이라 시각을 옮겨서 시험)
create function pg_temp.hour_later(name text) returns void language sql as $$
  update private.country_lookups set looked_up_at = now() - interval '61 minutes' where user_id = tests.id(name)
$$;
-- 'TH/JP/2' (나라 / 가입 국가 / 횟수, 없으면 -)
create function pg_temp.state(name text) returns text language sql as $$
  select coalesce(country_code, '-') || '/' || coalesce(signup_country, '-') || '/' || country_changes from public.profiles where id = tests.id(name)
$$;
-- name으로 로그인해 부르고 돌아와 '돌려준 나라 그 뒤 상태'로 (예: 'TH TH/TH/0')
create function pg_temp.refresh(name text) returns text language plpgsql as $$
declare v text;
begin
  perform tests.login(tests.id(name));
  v := coalesce(public.refresh_my_country(), '-');
  perform tests.logout();
  return v || ' ' || pg_temp.state(name);
end $$;
create function pg_temp.since(name text) returns timestamptz language sql as $$
  select country_since from public.profiles where id = tests.id(name)
$$;
select set_config('request.headers', json_build_object('cf-connecting-ip', '203.0.113.7')::text, true), pg_temp.fake('TH');

-------------------------------------------------------------------------------
-- 막혀야 함: 비로그인 호출, 직접 쓰기 (42501)
-------------------------------------------------------------------------------
select tests.login_anon();
select tests.expect_error($$select public.refresh_my_country()$$, '42501');
select tests.expect_error($$update profiles set signup_country = 'KR' where id = tests.id('alice')$$, '42501');
select tests.logout();
select tests.ok(pg_temp.lookups() = 0 and pg_temp.state('alice') = '-/-/0', '비로그인: 조회·저장 없음');

select tests.login(tests.id('alice'));
select tests.expect_error($$update profiles set signup_country = 'KR' where id = tests.id('alice')$$, '42501');
select tests.expect_error($$update profiles set country_changes = 0 where id = tests.id('alice')$$, '42501');
select tests.expect_error($$update profiles set bio = '안녕', signup_country = 'KR' where id = tests.id('alice')$$, '42501');
select tests.expect_error($$update profiles set signup_country = null, country_changes = 0 where id = tests.id('bob')$$, '42501');
select tests.expect_error($$insert into profiles (id, username, signup_country, country_changes) values (tests.id('alice'), 'alice2', 'KR', 0)$$, '42501');
-- 다른 칸은 여전히 고칠 수 있음
select tests.expect_rows($$update profiles set bio = '안녕' where id = tests.id('alice')$$, 1);
select tests.logout();
select tests.ok(pg_temp.state('alice') = '-/-/0', '직접 쓰기 막힌 뒤 그대로');

-------------------------------------------------------------------------------
-- 되어야 함: 첫 판정에 가입 국가 채움(횟수 0), 그 뒤로 가입 국가는 그대로, 나라가 바뀔 때만 +1
-------------------------------------------------------------------------------
select tests.ok(pg_temp.refresh('alice') = 'TH TH/TH/0', '첫 판정: 가입 국가 TH, 횟수 0');
select tests.ok(pg_temp.state('bob') = '-/-/0', '남(bob)은 그대로');

-- 1시간 뒤 같은 나라: 그대로
select pg_temp.hour_later('alice');
select tests.ok(pg_temp.refresh('alice') = 'TH TH/TH/0', '같은 나라 재판정: 횟수 그대로 0');

-- 1시간 뒤 다른 나라: 나라만 바뀌고 가입 국가는 TH, 횟수 1
select pg_temp.hour_later('alice'), pg_temp.fake('JP');
select tests.ok(pg_temp.refresh('alice') = 'JP JP/TH/1', '다른 나라 JP: 가입 국가 TH 그대로, 횟수 1');

-- 막혀야 함: 1시간 안에 다른 나라로 다시 불러도 바뀌지 않음
select pg_temp.fake('KR');
select tests.ok(pg_temp.refresh('alice') = 'JP JP/TH/1', '1시간 안: 그대로');

-- 처음 가입한 나라로 돌아와도 바뀐 것은 바뀐 것: 횟수 2, 가입 국가 TH
select pg_temp.hour_later('alice'), pg_temp.fake('TH');
select tests.ok(pg_temp.refresh('alice') = 'TH TH/TH/2', '가입 국가로 돌아옴: 횟수 2');

-- 막혀야 함: 판정 실패면 아무것도 안 바뀜
select pg_temp.hour_later('alice'), pg_temp.fake(null);
select tests.ok(pg_temp.refresh('alice') = 'TH TH/TH/2', '판정 실패: 그대로');
select tests.ok(pg_temp.lookups() = 5, 'alice 조회 5번 (1시간 안 재호출은 조회 안 함)');

-------------------------------------------------------------------------------
-- 엣지: 첫 판정이 실패하면 비어 있는 그대로, 다음 성공 때 채움 (첫 판정이라 횟수 0)
-------------------------------------------------------------------------------
select tests.ok(pg_temp.refresh('bob') = '- -/-/0', '첫 판정 실패: 가입 국가 없음, 횟수 0');
select pg_temp.hour_later('bob'), pg_temp.fake('KR');
select tests.ok(pg_temp.refresh('bob') = 'KR KR/KR/0', '다음 성공: 가입 국가 KR, 횟수 0');
select tests.ok(pg_temp.state('alice') = 'TH/TH/2', 'bob이 불러도 alice는 그대로');

-------------------------------------------------------------------------------
-- 엣지: 이 마이그레이션 전에 나라가 정해진 기존 사용자 (가입 국가 없음)
-------------------------------------------------------------------------------
update profiles set country_code = 'CN', country_since = '2026-12-01T00:00:00Z' where id in (tests.id('carol'), tests.id('dave'));
-- 같은 나라로 판정돼도 가입 국가는 채움 (나라는 안 바뀌었으니 시작 시각·횟수 그대로)
select pg_temp.fake('CN');
select tests.ok(pg_temp.refresh('carol') = 'CN CN/CN/0', '기존 사용자 같은 나라: 가입 국가 CN, 횟수 0');
select tests.ok(pg_temp.since('carol') = '2026-12-01T00:00:00Z', '기존 사용자 같은 나라: 시작 시각 그대로');
-- 다른 나라로 판정돼도 가입 국가는 먼저 판정돼 있던 나라(가입에 더 가까움), 나라가 바뀌었으니 횟수 1
select pg_temp.fake('KR');
select tests.ok(pg_temp.refresh('dave') = 'KR KR/CN/1', '기존 사용자 다른 나라: 가입 국가는 이전 나라 CN, 횟수 1');
select tests.ok(pg_temp.since('dave') = now(), '기존 사용자 다른 나라: 시작 시각 지금');

rollback;
