-- 20261229000000_vpn_check_reported: 신고된 계정만 접속 IP의 VPN·프록시 등과 기기 시간대 나라를 확인 (IPLocate)
--   신고 → private.vpn_check_queue (7일 안에 확인했으면 안 넣음) → 그 사람의 refresh_my_country(시간대)가 IPLocate에 한 번 묻고 예/아니오만 남김
--   화면엔 profiles.country_uncertain만. 키(Vault)·확장 없음·실패·시간 초과·하루 900번이면 조용히 대기 그대로, 나라 갱신은 예전처럼
--   외부 조회(나라·IPLocate)와 Vault는 이 트랜잭션 안에서 가짜로 바꿔 네트워크 없이 시험
begin;

select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave');

-------------------------------------------------------------------------------
-- 구조·권한: 결과 표는 API로 안 보이고, 화면용 칸은 사용자가 못 씀, IP·시간대 문자열을 담을 칸이 없음
-------------------------------------------------------------------------------
select tests.ok((select bool_and(country_uncertain = false) from profiles), '새 칸 country_uncertain: 모두 false로 시작');
select tests.ok(not has_function_privilege('anon', 'public.refresh_my_country(text)', 'execute')
  and has_function_privilege('authenticated', 'public.refresh_my_country(text)', 'execute'), 'refresh_my_country(text): 로그인 사용자만 실행');
select tests.ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'public.refresh_my_country(text)'::regprocedure),
  'refresh_my_country: security definer · search_path ''''');
-- 같은 이름이 둘이면 PostgREST가 인자 없는 호출(예전 웹)을 못 고름
select tests.ok((select count(*) from pg_proc where proname = 'refresh_my_country') = 1, 'refresh_my_country는 하나뿐 (인자 없는 옛 함수 없음)');
select tests.ok(not has_table_privilege(r, t, p), r || ' ' || t || ' ' || p || ' 권한 없음')
  from unnest(array['anon', 'authenticated']) r, unnest(array['private.vpn_check_queue', 'private.vpn_check_usage']) t,
    unnest(array['select', 'insert', 'update', 'delete']) p;
select tests.ok(not has_function_privilege(r, f, 'execute'), r || ' ' || f || ' 실행 권한 없음')
  from unnest(array['anon', 'authenticated']) r,
    unnest(array['private.check_reported_ip(uuid, inet, text)', 'private.zone_country(text)', 'private.queue_vpn_check()']) f;
select tests.ok(not has_column_privilege(r, 'public.profiles', 'country_uncertain', p), r || ' country_uncertain ' || p || ' 권한 없음')
  from unnest(array['anon', 'authenticated']) r, unnest(array['update', 'insert']) p;
select tests.ok(has_column_privilege('anon', 'public.profiles', 'country_uncertain', 'select'), 'country_uncertain은 누구나 읽음 (국기 옆 안내)');
select tests.ok((select bool_and(data_type in ('uuid', 'timestamp with time zone', 'boolean', 'date', 'integer')) from information_schema.columns
  where table_schema = 'private' and table_name in ('vpn_check_queue', 'vpn_check_usage')), '결과 표에 IP(inet)·문자열 칸 없음');
select tests.ok((select data_type = 'boolean' from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'country_uncertain'),
  'profiles에 더한 칸은 예/아니오 하나');

-- 시간대 → 나라
select tests.ok(private.zone_country('Asia/Seoul') = 'KR' and private.zone_country('Asia/Shanghai') = 'CN' and private.zone_country('Asia/Bangkok') = 'TH'
  and private.zone_country('America/Argentina/Buenos_Aires') = 'AR', 'zone.tab 시간대 → 나라');
select tests.ok(private.zone_country('Asia/Calcutta') = 'IN' and private.zone_country('Asia/Kolkata') = 'IN' and private.zone_country('Asia/Saigon') = 'VN'
  and private.zone_country('Europe/Kiev') = 'UA' and private.zone_country('Europe/Kyiv') = 'UA', '브라우저가 돌려주는 옛 이름도 같은 나라');
select tests.ok(private.zone_country('UTC') is null and private.zone_country('Etc/GMT+9') is null and private.zone_country('Mars/Olympus') is null
  and private.zone_country('asia/seoul') is null and private.zone_country('') is null and private.zone_country(null) is null, '모르는 시간대·UTC·빈 값 → null');
select tests.ok((select count(*) from regexp_matches(pg_get_functiondef('private.zone_country(text)'::regprocedure), '\(''[^'']+'',''[A-Z]{2}''\)', 'g')) = 437,
  '시간대 437개 (zone.tab 418 + 옛 이름 19)');

-------------------------------------------------------------------------------
-- 가짜: 나라 조회(tests.fake_country), IPLocate(extensions.http_get), Vault
-------------------------------------------------------------------------------
create or replace function private.lookup_country(ip inet) returns text language plpgsql set search_path = '' as $$
begin
  return nullif(current_setting('tests.fake_country', true), '');
end $$;
-- IPLocate를 부른 횟수: 시퀀스 (시간 초과로 되돌려지는 블록 안에서도 남게. 설정값은 블록과 같이 되돌려짐)
create temp sequence http_calls;
create function pg_temp.calls() returns int language sql as $$
  select case when is_called then last_value::int else 0 end from pg_temp.http_calls
$$;
create function pg_temp.header(ip text) returns void language sql as $$
  select set_config('request.headers', json_build_object('cf-connecting-ip', ip)::text, true)
$$;
-- IPLocate 응답: 상태·본문 (status 'timeout'이면 시간 초과 오류)
create function pg_temp.iplocate(status text, body text default null) returns void language sql as $$
  select set_config('tests.http_status', status, true), set_config('tests.http_body', coalesce(body, ''), true)
$$;
create function pg_temp.res(country text, vpn boolean default false, proxy boolean default false, hosting boolean default false,
  tor boolean default false, anon boolean default false) returns text language sql as $$
  select json_build_object('ip', '203.0.113.7', 'country_code', country, 'time_zone', 'Asia/Bangkok',
    'privacy', json_build_object('is_vpn', vpn, 'is_proxy', proxy, 'is_hosting', hosting, 'is_tor', tor, 'is_anonymous', anon, 'is_abuser', false))::text
$$;
-- 시작 시각: 처리방침 개정 예고 7일 뒤(2027-01-05 0시 한국). 진짜 정의를 확인하고, 아래는 tests.vpn_start로 바꿔 끼움(기본: 이미 시행)
select tests.ok(private.vpn_check_starts_at() = timestamptz '2027-01-05 00:00:00+09', '시작 시각: 2027-01-05 0시(한국)');
create or replace function private.vpn_check_starts_at() returns timestamptz language sql volatile set search_path = '' as $$
  select current_setting('tests.vpn_start')::timestamptz
$$;
select set_config('tests.vpn_start', '-infinity', true);
-- 1시간 지난 것으로 (나라 조회 1시간 제한을 지나야 확인도 함. now()는 트랜잭션 안에서 고정)
create function pg_temp.hour_later(name text) returns void language sql as $$
  update private.country_lookups set looked_up_at = now() - interval '61 minutes' where user_id = tests.id(name)
$$;
-- name으로 로그인해 부르고 돌아와 돌려준 나라
create function pg_temp.refresh(name text, tz text default null) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.hour_later(name);
  perform tests.login(tests.id(name));
  v := public.refresh_my_country(tz);
  perform tests.logout();
  return v;
end $$;
-- 'pending' (확인 대기) / 'checked:suspicious,vpn,proxy,hosting,tz' (t·f·-) / 'none'
create function pg_temp.q(name text) returns text language sql as $$
  select coalesce((select case when q.checked_at is null or q.reported_at > q.checked_at then 'pending'
      else 'checked:' || concat_ws(',', coalesce(q.suspicious::text, '-'), coalesce(q.is_vpn::text, '-'), coalesce(q.is_proxy::text, '-'),
        coalesce(q.is_hosting::text, '-'), coalesce(q.tz_mismatch::text, '-')) end
    from private.vpn_check_queue q where q.user_id = tests.id(name)), 'none')
$$;
create function pg_temp.usage() returns int language sql as $$
  select coalesce((select count from private.vpn_check_usage where day = (now() at time zone 'utc')::date), 0)
$$;
create function pg_temp.uncertain(name text) returns boolean language sql as $$
  select country_uncertain from public.profiles where id = tests.id(name)
$$;
create function pg_temp.country(name text) returns text language sql as $$
  select country_code from public.profiles where id = tests.id(name)
$$;
-- 신고 (앱 모양: 칸 네 개만)
create function pg_temp.report(reporter text, target text) returns void language plpgsql as $$
begin
  perform tests.login(tests.id(reporter));
  insert into public.reports (target_type, target_id, reason) values ('user', tests.id(target), 'spam');
  perform tests.logout();
end $$;
-- 다시 확인 대기로 (시간대 경우를 차례로 보려고)
create function pg_temp.requeue(name text) returns void language sql as $$
  update private.vpn_check_queue set checked_at = null where user_id = tests.id(name)
$$;

select pg_temp.header('203.0.113.7'), set_config('tests.fake_country', 'TH', true);

-------------------------------------------------------------------------------
-- 신고 → 확인 대기
-------------------------------------------------------------------------------
select pg_temp.report('alice', 'bob');
select tests.ok(pg_temp.q('bob') = 'pending' and (select reported_at from private.vpn_check_queue where user_id = tests.id('bob')) = now(),
  '신고된 bob: 확인 대기, 신고 시각');
select tests.ok(pg_temp.q('alice') = 'none' and pg_temp.q('carol') = 'none', '신고한 사람·남은 대기 아님');
-- 확인 대기 중 또 신고되면 가장 이른 신고 시각 그대로
update private.vpn_check_queue set reported_at = now() - interval '2 days' where user_id = tests.id('bob');
select pg_temp.report('carol', 'bob');
select tests.ok((select count(*) from private.vpn_check_queue) = 1
  and (select reported_at from private.vpn_check_queue where user_id = tests.id('bob')) = now() - interval '2 days', '대기 중 다시 신고: 줄 하나, 가장 이른 시각 그대로');
-- 신고를 막지 않음: 서비스 키로 없는 사용자·작성자 없는 대상을 넣어도 신고는 들어가고 대기엔 안 넣음
insert into public.reports (target_type, target_id, target_user_id, reason) values ('user', tests.id('ghost'), tests.id('ghost'), 'spam');
insert into public.reports (target_type, target_id, reason) values ('post', tests.id('nopost'), 'spam');
select tests.ok((select count(*) from public.reports) = 4 and (select count(*) from private.vpn_check_queue) = 1, '없는 사용자·작성자 없는 신고: 신고만 저장, 대기 안 늘어남');

-------------------------------------------------------------------------------
-- 막혀야 함: 클라이언트는 대기·결과를 못 읽고 못 쓰고, 화면용 칸도 못 바꿈
-------------------------------------------------------------------------------
select tests.login_anon();
select tests.expect_error($$select public.refresh_my_country()$$, 'permission denied for function refresh_my_country');
select tests.expect_error($$select public.refresh_my_country('Asia/Seoul')$$, 'permission denied for function refresh_my_country');
select tests.expect_error($$select * from private.vpn_check_queue$$, 'permission denied for schema private');
select tests.logout();
select tests.login(tests.id('bob'));
select tests.expect_error($$select * from private.vpn_check_queue$$, 'permission denied for schema private');
select tests.expect_error($$update private.vpn_check_queue set checked_at = now()$$, 'permission denied for schema private');
select tests.expect_error($$delete from private.vpn_check_queue$$, 'permission denied for schema private');
select tests.expect_error($$insert into private.vpn_check_usage (day, count) values (current_date, 900)$$, 'permission denied for schema private');
select tests.expect_error($$select private.check_reported_ip(tests.id('bob'), '203.0.113.7', null)$$, 'permission denied for schema private');
select tests.expect_error($$update profiles set country_uncertain = true where id = tests.id('alice')$$, 'permission denied for table profiles');
select tests.expect_error($$update profiles set bio = 'x', country_uncertain = false where id = tests.id('bob')$$, 'permission denied for table profiles');
select tests.logout();
select tests.ok(pg_temp.q('bob') = 'pending' and not pg_temp.uncertain('alice') and not pg_temp.uncertain('bob'), '직접 쓰기 막힌 뒤 그대로');

-------------------------------------------------------------------------------
-- 막혀야 함 (오류 없이 건너뜀): Vault·키·http 확장이 없으면 확인 안 하고 대기 그대로, 나라는 예전처럼
-------------------------------------------------------------------------------
select tests.ok(not exists (select 1 from pg_namespace where nspname = 'vault'), '전제: 이 DB에는 Vault 없음');
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'TH' and pg_temp.country('bob') = 'TH', 'Vault 없음: 오류 없이 나라 TH');
select tests.ok(pg_temp.q('bob') = 'pending' and pg_temp.usage() = 0, 'Vault 없음: 대기 그대로, 횟수 안 씀');

create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
select set_config('tests.fake_country', 'JP', true);
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'JP' and pg_temp.country('bob') = 'JP', '키 없음: 나라 갱신은 그대로 (JP)');
select tests.ok(pg_temp.q('bob') = 'pending' and pg_temp.usage() = 0, '키 없음: 대기 그대로, 횟수 안 씀');
insert into vault.decrypted_secrets values ('iplocate_api_key', '');
select tests.ok(pg_temp.refresh('bob') = 'JP' and pg_temp.q('bob') = 'pending' and pg_temp.usage() = 0, '빈 키: 건너뜀');
update vault.decrypted_secrets set decrypted_secret = 'test-key-123';
-- 막혀야 함: 처리방침 개정 시행 전이면 키가 있어도 묻지 않음 (물으려 했다면 횟수가 1이 됨)
select set_config('tests.vpn_start', 'infinity', true);
select tests.ok(pg_temp.refresh('bob') = 'JP' and pg_temp.q('bob') = 'pending' and pg_temp.usage() = 0, '시행 전: 키가 있어도 묻지 않음, 대기 그대로, 횟수 안 씀');
select set_config('tests.vpn_start', '-infinity', true);

-- 엣지: http 확장 없음 (extensions.http_get 없음) → 대기 그대로, 횟수는 씀(물으려 했으므로)
select tests.ok(not exists (select 1 from pg_proc where proname = 'http_get'), '전제: http 확장 없음');
select set_config('tests.fake_country', 'TH', true);
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'TH', 'http 확장 없음: 오류 없이 나라 TH');
select tests.ok(pg_temp.q('bob') = 'pending' and not pg_temp.uncertain('bob') and pg_temp.usage() = 1, 'http 확장 없음: 대기 그대로, 횟수 1');

-- IPLocate 흉내: 부른 횟수·주소·시간 제한을 남기고 tests.http_status·http_body를 돌려줌
create function extensions.http_get(uri varchar) returns table (status int, content varchar) language plpgsql as $$
begin
  perform nextval('pg_temp.http_calls');
  perform set_config('tests.http_uri', uri, true);
  perform set_config('tests.http_timeout', current_setting('http.timeout_msec', true), true);
  if current_setting('tests.http_status') = 'timeout' then
    raise exception 'Operation timed out after 2000 milliseconds';
  end if;
  return query select current_setting('tests.http_status')::int, current_setting('tests.http_body')::varchar;
end $$;

-------------------------------------------------------------------------------
-- 막혀야 함 (오류 없이 대기 그대로): 오류 응답·시간 초과·깨진 응답. 횟수는 씀
-------------------------------------------------------------------------------
select pg_temp.iplocate('500', 'Internal Server Error');
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'TH' and pg_temp.q('bob') = 'pending' and pg_temp.calls() = 1 and pg_temp.usage() = 2, '500: 대기 그대로');
select pg_temp.iplocate('429', pg_temp.res('TH', vpn => true));
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'TH' and pg_temp.q('bob') = 'pending' and not pg_temp.uncertain('bob') and pg_temp.usage() = 3,
  '429(한도 초과): 본문에 결과가 있어도 대기 그대로');
select pg_temp.iplocate('timeout');
select set_config('tests.fake_country', 'JP', true);
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'JP' and pg_temp.country('bob') = 'JP', '시간 초과: 오류 없이 나라 갱신 (JP)');
select tests.ok(pg_temp.q('bob') = 'pending' and pg_temp.calls() = 3 and pg_temp.usage() = 4, '시간 초과: 대기 그대로, 횟수는 남음');
select set_config('tests.fake_country', 'TH', true);
select pg_temp.iplocate('200', '<html>오류</html>');
select tests.ok(pg_temp.refresh('bob') = 'TH' and pg_temp.q('bob') = 'pending' and pg_temp.usage() = 5, 'JSON 아님: 대기 그대로');
select pg_temp.iplocate('200', '{"error":"Invalid API key"}');
select tests.ok(pg_temp.refresh('bob') = 'TH' and pg_temp.q('bob') = 'pending' and pg_temp.usage() = 6, 'privacy 없음: 대기 그대로');
select pg_temp.iplocate('200', '{"country_code":"TH","privacy":{"is_vpn":"maybe"}}');
select tests.ok(pg_temp.refresh('bob') = 'TH' and pg_temp.q('bob') = 'pending' and pg_temp.usage() = 7, '이상한 값: 대기 그대로');

-- 막혀야 함: 오늘(UTC) 900번 썼으면 묻지 않음, 대기 그대로, 나라는 갱신
update private.vpn_check_usage set count = 900 where day = (now() at time zone 'utc')::date;
select pg_temp.iplocate('200', pg_temp.res('TH', vpn => true)), set_config('tests.fake_country', 'JP', true);
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'JP' and pg_temp.country('bob') = 'JP', '한도: 나라 갱신은 그대로 (JP)');
select tests.ok(pg_temp.q('bob') = 'pending' and pg_temp.calls() = 6 and pg_temp.usage() = 900, '한도: 묻지 않음, 대기 그대로, 횟수 900 그대로');
-- 날짜는 UTC: 어제 900번은 오늘을 막지 않음
update private.vpn_check_usage set day = day - 1 where day = (now() at time zone 'utc')::date;
select set_config('tests.fake_country', 'TH', true);

-- 1시간 안의 재호출은 나라 조회처럼 확인도 안 함 (실패가 이어질 때 연타로 한도를 쓰지 않게)
update private.country_lookups set looked_up_at = now() where user_id = tests.id('bob');
select tests.login(tests.id('bob'));
select tests.ok(public.refresh_my_country('Asia/Bangkok') = 'JP', '1시간 안: 지금 나라 (조회 안 함)');
select tests.logout();
select tests.ok(pg_temp.q('bob') = 'pending' and pg_temp.calls() = 6 and pg_temp.usage() = 0, '1시간 안: 묻지 않음');

-------------------------------------------------------------------------------
-- 되어야 함: 확인 대기인 사람이 부르면 IPLocate에 한 번, 결과 예/아니오만 남김
-------------------------------------------------------------------------------
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'TH', 'VPN 응답: 나라 TH');
select tests.ok(pg_temp.calls() = 7 and current_setting('tests.http_uri') = 'https://iplocate.io/api/lookup/203.0.113.7?apikey=test-key-123'
  and current_setting('tests.http_timeout') = '2000', 'IPLocate: 요청 IP·Vault 키로 한 번, 시간 제한 2초');
select tests.ok(pg_temp.q('bob') = 'checked:true,true,false,false,false' and pg_temp.usage() = 1 and pg_temp.uncertain('bob'),
  'VPN: 결과 저장(의심·VPN, 시간대 같은 나라), 오늘 1번, 화면 칸 true');
select tests.ok((select checked_at from private.vpn_check_queue where user_id = tests.id('bob')) = now(), '확인 시각');
select tests.ok(not pg_temp.uncertain('alice') and not pg_temp.uncertain('carol'), '남의 칸은 그대로');
-- 확인한 뒤엔 다시 묻지 않음
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'TH' and pg_temp.calls() = 7 and pg_temp.usage() = 1, '확인 끝: 다시 묻지 않음');
-- 신고 안 된 사람은 묻지 않음
select tests.ok(pg_temp.refresh('alice', 'Asia/Shanghai') = 'TH' and pg_temp.calls() = 7 and pg_temp.q('alice') = 'none' and not pg_temp.uncertain('alice'),
  '신고 안 된 alice: 묻지 않음');

-- 막혀야 함: 확인한 지 7일 안에 또 신고돼도 다시 대기에 안 넣음
select pg_temp.report('dave', 'bob');
select tests.ok(pg_temp.q('bob') = 'checked:true,true,false,false,false'
  and (select reported_at < checked_at from private.vpn_check_queue where user_id = tests.id('bob')), '7일 안 재신고: 대기 아님');
select tests.ok(pg_temp.refresh('bob') = 'TH' and pg_temp.calls() = 7, '7일 안 재신고 뒤에도 묻지 않음');
-- 되어야 함: 7일 지나서 신고되면 다시 대기 → 의심 없는 결과면 화면 칸 false
update private.vpn_check_queue set checked_at = now() - interval '8 days', reported_at = now() - interval '9 days' where user_id = tests.id('bob');
delete from public.reports where target_id = tests.id('bob') and reporter_id = tests.id('dave');
select pg_temp.report('dave', 'bob');
select tests.ok(pg_temp.q('bob') = 'pending' and (select reported_at from private.vpn_check_queue where user_id = tests.id('bob')) = now(), '8일 전 확인 뒤 신고: 다시 대기');
select pg_temp.iplocate('200', pg_temp.res('TH'));
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'TH' and pg_temp.q('bob') = 'checked:false,false,false,false,false'
  and not pg_temp.uncertain('bob') and pg_temp.calls() = 8 and pg_temp.usage() = 2, '다시 확인: 의심 없음 → 화면 칸 false');

-- 의심: 프록시·호스팅·Tor·익명도
select pg_temp.requeue('bob'), pg_temp.iplocate('200', pg_temp.res('TH', hosting => true));
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'TH' and pg_temp.q('bob') = 'checked:true,false,false,true,false' and pg_temp.uncertain('bob'), '호스팅 → 의심');
select pg_temp.requeue('bob'), pg_temp.iplocate('200', pg_temp.res('TH', tor => true));
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'TH' and pg_temp.q('bob') = 'checked:true,false,false,false,false', 'Tor → 의심 (칸은 없고 의심에만)');
select pg_temp.requeue('bob'), pg_temp.iplocate('200', pg_temp.res('TH', anon => true));
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'TH' and pg_temp.q('bob') = 'checked:true,false,false,false,false', '익명 → 의심');
select pg_temp.requeue('bob'), pg_temp.iplocate('200', pg_temp.res('TH', proxy => true));
select tests.ok(pg_temp.refresh('bob', 'Asia/Bangkok') = 'TH' and pg_temp.q('bob') = 'checked:true,false,true,false,false', '프록시 → 의심');

-------------------------------------------------------------------------------
-- 기기 시간대의 나라 ≠ IP의 나라 (IP의 나라는 IPLocate의 country_code)
-------------------------------------------------------------------------------
select pg_temp.requeue('bob'), pg_temp.iplocate('200', pg_temp.res('KR'));
select tests.ok(pg_temp.refresh('bob', 'Asia/Shanghai') = 'TH' and pg_temp.q('bob') = 'checked:true,false,false,false,true' and pg_temp.uncertain('bob'),
  'Asia/Shanghai + IP KR → 시간대 다름, 의심');
select pg_temp.requeue('bob');
select tests.ok(pg_temp.refresh('bob', 'Asia/Seoul') = 'TH' and pg_temp.q('bob') = 'checked:false,false,false,false,false' and not pg_temp.uncertain('bob'),
  'Asia/Seoul + IP KR → 같음');
select pg_temp.requeue('bob');
select tests.ok(pg_temp.refresh('bob', 'Mars/Olympus') = 'TH' and pg_temp.q('bob') = 'checked:false,false,false,false,-', '모르는 시간대 → null, 의심 아님');
select pg_temp.requeue('bob');
select tests.ok(pg_temp.refresh('bob', 'UTC') = 'TH' and pg_temp.q('bob') = 'checked:false,false,false,false,-', 'UTC → null');
select pg_temp.requeue('bob'), pg_temp.iplocate('200', pg_temp.res(null));
select tests.ok(pg_temp.refresh('bob', 'Asia/Seoul') = 'TH' and pg_temp.q('bob') = 'checked:false,false,false,false,-', 'IP 나라 모름 → null');
select pg_temp.requeue('bob'), pg_temp.iplocate('200', pg_temp.res('IN'));
select tests.ok(pg_temp.refresh('bob', 'Asia/Calcutta') = 'TH' and pg_temp.q('bob') = 'checked:false,false,false,false,false', '옛 이름 Asia/Calcutta + IP IN → 같음');

-- 인자 없는 호출(앱·예전 웹)도 그대로: 시간대 비교만 null
select pg_temp.requeue('bob'), pg_temp.iplocate('200', pg_temp.res('KR', vpn => true));
select pg_temp.hour_later('bob');
select tests.login(tests.id('bob'));
select tests.ok(public.refresh_my_country() = 'TH', '인자 없는 호출: 나라 TH');
select tests.logout();
select tests.ok(pg_temp.q('bob') = 'checked:true,true,false,false,-' and pg_temp.uncertain('bob'), '인자 없는 호출: VPN 확인, 시간대는 null');

-- IPv6도 주소만
select pg_temp.requeue('bob'), pg_temp.header('2001:db8::7');
select tests.ok(pg_temp.refresh('bob') = 'TH' and current_setting('tests.http_uri') = 'https://iplocate.io/api/lookup/2001:db8::7?apikey=test-key-123', 'IPv6');

-------------------------------------------------------------------------------
-- IP는 어디에도 남지 않음, 탈퇴하면 대기·결과도 지워짐
-------------------------------------------------------------------------------
select tests.ok(not exists (select 1 from private.vpn_check_queue q where q::text ~ '203\.0\.113|2001:db8')
  and not exists (select 1 from private.vpn_check_usage u where u::text ~ '203\.0\.113|2001:db8')
  and not exists (select 1 from private.country_lookups l where l::text ~ '203\.0\.113|2001:db8')
  and not exists (select 1 from public.profiles p where p::text ~ '203\.0\.113|2001:db8|Asia/'), 'IP·시간대 문자열이 어디에도 없음');
delete from auth.users where id = tests.id('bob');
select tests.ok(pg_temp.q('bob') = 'none', '탈퇴(auth.users 삭제) → 대기·결과도 삭제');

rollback;
