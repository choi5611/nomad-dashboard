-- 20261222130000_security_round2
--   1. 친구: 두 사람 사이 행은 방향과 상관없이 하나 (맞요청 금지, 운영 friendships_pair_undirected_uniq로 이미 됨 → 회귀 방지용)
--   2. 여행 기록: 공개(is_private_log = false)로 확인될 때만 남에게 보임. 프로필을 못 읽거나 값이 null이면 숨김
--   3. 닉네임: 대소문자만 다른 이름 금지, 가입 자동 닉네임도 대소문자 무시로 겹침 처리
--   4. 도시: 이름 길이·빈 이름·제어문자·좌표 범위 검사, 수정·삭제는 대시보드만
--   5. keep_alive: 비로그인은 핑 시각 갱신·읽기만
--   6. 트리거 전용 함수는 직접 실행 권한 없음 (트리거는 그대로 돎)
begin;

-------------------------------------------------------------------------------
-- 1. 친구 요청 맞요청
-------------------------------------------------------------------------------
select tests.create_user('fa'), tests.create_user('fb'), tests.create_user('fc');
create function pg_temp.req(a text, b text) returns text language sql as $$
  select format('insert into friendships (user_id, friend_id) values (%L, %L)', tests.id(a), tests.id(b))
$$;

-- 되어야 함: 처음 요청
select tests.login(tests.id('fa'));
select tests.expect_rows(pg_temp.req('fa', 'fb'), 1);
-- 막혀야 함: 같은 방향 다시 (기존 규칙)
select tests.expect_error(pg_temp.req('fa', 'fb'), '23505');
-- 막혀야 함: 자기 자신 (기존 규칙)
select tests.expect_error(pg_temp.req('fa', 'fa'), 'row-level security');
select tests.logout();

-- 막혀야 함: 받은 사람이 거꾸로 또 요청 (동시에 서로 누른 경우와 같은 결과)
select tests.login(tests.id('fb'));
select tests.expect_error(pg_temp.req('fb', 'fa'), '23505');
-- 되어야 함: 받은 요청 수락은 그대로
select tests.expect_rows(format('update friendships set status = %L where user_id = %L and friend_id = %L', 'accepted', tests.id('fa'), tests.id('fb')), 1);
-- 되어야 함: 다른 사람에게는 요청 가능
select tests.expect_rows(pg_temp.req('fb', 'fc'), 1);
select tests.logout();

-- 막혀야 함: 수락된 뒤에도 거꾸로 새 행 불가
select tests.login(tests.id('fb'));
select tests.expect_error(pg_temp.req('fb', 'fa'), '23505');
select tests.logout();
-- 서비스 키·대시보드(postgres)로도 중복 쌍 불가
select tests.expect_error(pg_temp.req('fc', 'fb'), '23505');

-- 되어야 함: 거절·친구 삭제(행 삭제) 뒤에는 반대쪽에서 새로 요청 가능
select tests.login(tests.id('fc'));
select tests.expect_rows(format('delete from friendships where user_id = %L and friend_id = %L', tests.id('fb'), tests.id('fc')), 1);
select tests.expect_rows(pg_temp.req('fc', 'fb'), 1);
select tests.logout();
select tests.ok((select count(*) from friendships where tests.id('fb') in (user_id, friend_id)) = 2, 'fb의 친구 행: fa 1개 + fc 1개');

-------------------------------------------------------------------------------
-- 2. 여행 기록 비공개
-------------------------------------------------------------------------------
-- va 공개, vb 비공개, vn 값이 null, vh 공개지만 프로필을 못 읽는 경우, vc 보는 사람
select tests.create_user('va'), tests.create_user('vb'), tests.create_user('vn'), tests.create_user('vh'), tests.create_user('vc');
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code)
  values ('testville', 'Testville', 10, 20, 'UTC', 'KR', 'KRW');
-- 방문 인증은 서버가 정한 나라의 도시만 (20261223100000)
update profiles set country_code = 'KR' where id in (tests.id('va'), tests.id('vb'), tests.id('vn'), tests.id('vh'));
create function pg_temp.visit(who text) returns void language plpgsql as $$
begin
  perform tests.login(tests.id(who));
  -- 앱(DashboardOverlay.tsx)과 같은 모양
  insert into visits (user_id, city_id) values (tests.id(who), 'testville');
  perform tests.logout();
end $$;
select pg_temp.visit('va'), pg_temp.visit('vb'), pg_temp.visit('vn'), pg_temp.visit('vh');
select tests.login(tests.id('vb'));
select tests.expect_rows(format('update profiles set is_private_log = true where id = %L', tests.id('vb')), 1);
select tests.logout();
select tests.login(tests.id('vn'));
select tests.expect_rows(format('update profiles set is_private_log = null where id = %L', tests.id('vn')), 1);
select tests.logout();

create function pg_temp.seen(who text) returns text language sql as $$
  select format('select 1 from visits where user_id = %L', tests.id(who))
$$;
-- 다른 로그인 사용자
select tests.login(tests.id('vc'));
select tests.expect_rows(pg_temp.seen('va'), 1);   -- 공개
select tests.expect_rows(pg_temp.seen('vb'), 0);   -- 비공개
select tests.expect_rows(pg_temp.seen('vn'), 0);   -- null은 닫힘
select tests.logout();
-- 비로그인
select tests.login_anon();
select tests.expect_rows(pg_temp.seen('va'), 1);
select tests.expect_rows(pg_temp.seen('vb'), 0);
select tests.expect_rows(pg_temp.seen('vn'), 0);
select tests.logout();
-- 본인은 항상 봄
select tests.login(tests.id('vb'));
select tests.expect_rows(pg_temp.seen('vb'), 1);
select tests.logout();
select tests.login(tests.id('vn'));
select tests.expect_rows(pg_temp.seen('vn'), 1);
select tests.logout();

-- 프로필 정책이 나중에 일부 행을 숨기게 되면 그 사람의 기록도 숨겨져야 함 (열리면 안 됨)
create policy test_hide_vh on profiles as restrictive for select using (id <> tests.id('vh'));
select tests.login(tests.id('vc'));
select tests.expect_rows(pg_temp.seen('vh'), 0);
select tests.expect_rows(pg_temp.seen('va'), 1);
select tests.logout();
select tests.login(tests.id('vh'));
select tests.expect_rows(pg_temp.seen('vh'), 1);   -- 본인은 그대로
select tests.logout();
drop policy test_hide_vh on profiles;

-- 막혀야 함: 방문 기록 수정·삭제 (앱이 안 씀, 지금도 정책이 없어 0행이던 것)
select tests.login(tests.id('va'));
select tests.expect_error(format('update visits set city_id = %L where user_id = %L', 'seoul', tests.id('va')), 'permission denied');
select tests.expect_error(format('delete from visits where user_id = %L', tests.id('va')), 'permission denied');
-- 막혀야 함: 없는 도시 방문 인증 (기존 트리거가 그대로 돎)
select tests.expect_error(format('insert into visits (user_id, city_id) values (%L, %L)', tests.id('va'), 'atlantis'), '23503');
select tests.logout();
select tests.login_anon();
select tests.expect_error('delete from visits', 'permission denied');
select tests.logout();

-------------------------------------------------------------------------------
-- 3. 대소문자만 다른 닉네임
-------------------------------------------------------------------------------
select tests.create_user('u1'), tests.create_user('u2'), tests.create_user('u3'), tests.create_user('u4'), tests.create_user('casetest');
create function pg_temp.rename(who text, uname text) returns text language sql as $$
  select format('update profiles set username = %L, username_updated_at = now() where id = %L', uname, tests.id(who))
$$;
select tests.login(tests.id('u1'));
select tests.expect_rows(pg_temp.rename('u1', 'Minho'), 1);
select tests.logout();
-- 막혀야 함: 대소문자만 다름
select tests.login(tests.id('u2'));
select tests.expect_error(pg_temp.rename('u2', 'minho'), '23505');
select tests.expect_error(pg_temp.rename('u2', 'MINHO'), '23505');
select tests.expect_error(pg_temp.rename('u2', 'mInHo'), '23505');
-- 되어야 함: 실패는 30일 제한을 걸지 않고, 다른 이름은 됨
select tests.expect_rows(pg_temp.rename('u2', 'Minho2'), 1);
select tests.logout();
-- 한글·숫자·밑줄은 대소문자가 없어 그대로 비교
select tests.login(tests.id('u3'));
select tests.expect_rows(pg_temp.rename('u3', '민호_1'), 1);
select tests.logout();
select tests.login(tests.id('u4'));
select tests.expect_error(pg_temp.rename('u4', '민호_1'), '23505');
select tests.logout();
-- 되어야 함: 내 이름의 대소문자만 바꾸기 (자기 자신과는 안 겹침)
select tests.login(tests.id('casetest'));
select tests.expect_rows(pg_temp.rename('casetest', 'CaseTest'), 1);
select tests.logout();
-- 막혀야 함: 대시보드(postgres)로도
select tests.expect_error(format('update profiles set username = %L where id = %L', 'MINHO', tests.id('u4')), '23505');

-- 가입 자동 닉네임: 대소문자만 다른 이름이 있으면 _ + id 앞 4자 (가입은 성공)
select tests.create_user('s1', 's1@a.com', '{"username": "minho"}');
select tests.create_user('s2', 's2@a.com', '{"full_name": "MINHO"}');
select tests.create_user('s3', 'CASETEST@a.com');
select tests.ok((select username from profiles where id = tests.id('s1')) = 'minho_' || left(tests.id('s1')::text, 4), '가입: minho → minho_xxxx');
select tests.ok((select username from profiles where id = tests.id('s2')) = 'MINHO_' || left(tests.id('s2')::text, 4), '가입: MINHO → MINHO_xxxx');
select tests.ok((select username from profiles where id = tests.id('s3')) = 'CASETEST_' || left(tests.id('s3')::text, 4), '가입: 이메일 앞부분도 대소문자 무시');
-- 겹치지 않으면 그대로
select tests.create_user('s4', 's4@a.com', '{"username": "Unique_Name"}');
select tests.ok((select username from profiles where id = tests.id('s4')) = 'Unique_Nam', '가입: 안 겹치면 10자 그대로');
select tests.ok(not exists (select lower(username) from profiles group by 1 having count(*) > 1), '대소문자 무시 중복 없음');

-------------------------------------------------------------------------------
-- 4. 사용자가 발견한 도시
-------------------------------------------------------------------------------
select tests.create_user('c1'), tests.create_user('c2'), tests.create_user('c3');
update profiles set country_code = 'KR' where id in (tests.id('c1'), tests.id('c2'), tests.id('c3')); -- 새 도시는 그 나라에 있을 때만 (20270101000000)
-- 앱(useStore.ts registerCity)과 같은 모양
create function pg_temp.city(dname text, lat float8 default 1, lng float8 default 1, slug text default null) returns text language sql as $$
  select format('insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority) values (%L, %L, %L, %L, %L, %L, %L, 3)',
    coalesce(slug, lower(regexp_replace(dname, '\s+', '-', 'g'))), dname, lat, lng, 'KR', 'Asia/Seoul', 'KRW')
$$;
select tests.login(tests.id('c1'));
-- 막혀야 함 (실패한 시도는 하루 3개에 안 들어감)
select tests.expect_error(pg_temp.city(repeat('b', 61), 1, 1, 'long'), 'cities_display_name_check');   -- 61자
select tests.expect_error(pg_temp.city('', 1, 1, 'empty'), 'cities_display_name_check');  -- 빈 이름
select tests.expect_error(pg_temp.city('   ', 1, 1, 'blank'), 'cities_display_name_check'); -- 공백만
select tests.expect_error(pg_temp.city(E'Bad\nCity', 1, 1, 'bad-city'), 'cities_display_name_check'); -- 줄바꿈
select tests.expect_error(pg_temp.city(E'Bad\tCity', 1, 1, 'bad-city2'), 'cities_display_name_check'); -- 탭
select tests.expect_error(pg_temp.city('Okay', 1, 1, repeat('x', 61)), 'cities_name_check');          -- 주소용 이름 61자
select tests.expect_error(pg_temp.city('Okay', 1, 1, ''), 'cities_name_check');
select tests.expect_error(pg_temp.city('North', 90.5, 0), 'cities_coords_check');
select tests.expect_error(pg_temp.city('West', 0, -180.5), 'cities_coords_check');
select tests.expect_error(pg_temp.city('Nan', 'NaN'::float8, 0), 'cities_coords_check');
select tests.expect_error(pg_temp.city('Inf', 0, 'Infinity'::float8), 'cities_coords_check');
-- 되어야 함
select tests.expect_rows(pg_temp.city('New City'), 1);
select tests.expect_rows(pg_temp.city(repeat('a', 60)), 1);                         -- 60자
select tests.expect_rows(pg_temp.city(repeat('가', 60), -90, 180), 1);              -- 한글 60자, 좌표 끝값
-- 하루 3개 제한은 그대로
select tests.expect_error(pg_temp.city('Fourth'), 'daily city discovery limit');
select tests.logout();
-- 발견자·우선순위는 서버가 정함 (트리거가 실행 권한 회수 뒤에도 돎)
select tests.ok((select bool_and(discoverer_id = tests.id('c1') and not is_official and priority = 3) from cities where name = 'new-city'), '발견자 c1, 비공식, priority 3');

-- 막혀야 함: 발견자도 수정·삭제 불가 (공식 도시로 바꾸기 등)
select tests.login(tests.id('c1'));
select tests.expect_error(format('update cities set is_official = true where discoverer_id = %L', tests.id('c1')), 'permission denied');
select tests.expect_error(format('update cities set display_name = %L where name = %L', 'Spam', 'new-city'), 'permission denied');
select tests.expect_error(format('delete from cities where discoverer_id = %L', tests.id('c1')), 'permission denied');
-- 읽기는 그대로
select tests.ok((select count(*) from cities where discoverer_id = tests.id('c1')) = 3, '도시 목록은 읽힘');
select tests.logout();
select tests.login_anon();
select tests.expect_error('update cities set priority = 1', 'permission denied');
select tests.expect_error('delete from cities', 'permission denied');
select tests.expect_error(pg_temp.city('Anon City'), 'permission denied');
select tests.ok((select count(*) from cities where name = 'testville') = 1, '비로그인도 도시 목록은 읽힘');
select tests.logout();
-- 대시보드(postgres)는 수정·삭제 가능
select tests.expect_rows($$update cities set is_official = true where name = 'new-city'$$, 1);
select tests.expect_rows($$delete from cities where name = 'new-city'$$, 1);
select tests.ok((select bool_and(convalidated) from pg_constraint where conname in ('cities_display_name_check', 'cities_name_check', 'cities_coords_check')), '도시 제약 3개 검증됨');

-------------------------------------------------------------------------------
-- 5. keep_alive (휴면 방지 워크플로)
-------------------------------------------------------------------------------
insert into keep_alive (id, pinged_at) values (1, now() - interval '1 day') on conflict (id) do nothing;
-- 되어야 함: 워크플로(ping-supabase.yml)와 같은 요청 = 비로그인 PATCH keep_alive?id=eq.1 {"pinged_at": ...}
select tests.login_anon();
select tests.expect_rows($$update keep_alive set pinged_at = '2026-12-22T00:00:00Z' where id = 1$$, 1);
select tests.expect_rows('select pinged_at from keep_alive', 1);
-- 막혀야 함: 다른 쓰기
select tests.expect_error('insert into keep_alive (id) values (2)', 'permission denied');
select tests.expect_error('delete from keep_alive', 'permission denied');
select tests.expect_error('update keep_alive set id = 1 where id = 1', 'permission denied');
select tests.logout();
select tests.ok((select pinged_at = '2026-12-22T00:00:00Z' from keep_alive where id = 1), '핑 시각 갱신됨');
-- 막혀야 함: 로그인 사용자는 쓸 일 없음
select tests.login(tests.id('c2'));
select tests.expect_error('update keep_alive set pinged_at = now() where id = 1', 'permission denied');
select tests.expect_error('delete from keep_alive', 'permission denied');
select tests.logout();

-------------------------------------------------------------------------------
-- 6. 함수 권한
-------------------------------------------------------------------------------
select tests.ok(not exists (
  select 1 from pg_proc p, unnest(array['anon', 'authenticated']) r
  where p.oid in ('public.enforce_rate_limit()'::regprocedure, 'public.guard_city_discovery()'::regprocedure,
                  'public.enforce_username_cooldown()'::regprocedure, 'public.block_system_prefix()'::regprocedure,
                  'public.check_visit_city()'::regprocedure)
    and has_function_privilege(r, p.oid, 'execute')), '트리거 전용 함수 5개: anon·authenticated 실행 권한 없음');
-- security definer 함수는 모두 search_path가 고정됨
select tests.ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')), 'security definer 함수에 search_path 없음 0개');

-- 회수 뒤에도 트리거는 그대로 돎
insert into friendships (user_id, friend_id, status) values (tests.id('u1'), tests.id('u2'), 'accepted'); -- 1:1 DM은 친구끼리 (20261224130000)
select tests.login(tests.id('u1'));
select tests.expect_error(pg_temp.rename('u1', 'Minho3'), 'once every 30 days');            -- enforce_username_cooldown
select tests.expect_error(format('insert into direct_messages (sender_id, receiver_id, content) values (%L, %L, %L)',
  tests.id('u1'), tests.id('u2'), '[SYSTEM] 공지'), 'reserved prefix');                       -- block_system_prefix
select tests.expect_rows(format('insert into direct_messages (sender_id, receiver_id, content) values (%L, %L, %L)',
  tests.id('u1'), tests.id('u2'), '안녕'), 1);
select tests.logout();
-- enforce_rate_limit: 도시 채팅 연속 전송 한도가 그대로 걸림 (한도 숫자는 운영 트리거 인자)
select tests.login(tests.id('u3'));
do $$
begin
  for i in 1..100 loop
    -- 메시지마다 다른 채널: 한 방에 몰면 붐비는 방 느린 모드(20261228230000)가 먼저 막음
    insert into messages (author_id, city_id, content, channel) values (tests.id('u3'), 'testville', 'm' || i, i % 50 + 1);
  end loop;
  raise exception 'FAIL 도시 채팅 속도 제한이 안 걸림';
exception when others then
  if sqlerrm !~ 'rate_limited' then raise; end if;
end $$;
select tests.logout();

rollback;
