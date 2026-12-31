-- 20261228210000_badges_and_test_accounts: QA 계정 표시(is_test)는 서버만, 검색·리더보드 목록(listed_profiles)에서 뺌 (todo2 D-82)
-- 뱃지는 서버 트리거만 지급, 중복 없음, 지워도 유지, 소급은 QA 계정 제외 (todo2 D-68)
begin;

create function pg_temp.badges(name text) returns jsonb language sql as $$ select coalesce(badges, '[]') from public.profiles where id = tests.id(name) $$;
create function pg_temp.qa() returns uuid language sql immutable as $$ select 'aaaaaaaa-0000-4000-8000-000000000001'::uuid $$;

-- 준비: QA 계정 하나 (20261222110000과 같은 고정 id·닉네임). CI는 그 마이그레이션을 적용된 것으로 기록만 해서 계정이 없음
-- → 여기서 만들고 운영에서 마이그레이션이 한 것처럼 서버(postgres)가 표시
insert into auth.users (id, email, raw_user_meta_data, created_at)
  values (pg_temp.qa(), 'qa1@example.com', '{"username":"qa_tester1"}', now() - interval '1 year');
update profiles set is_test = true where id = pg_temp.qa();
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave'), tests.create_user('eve'),
  tests.create_user('qa9', meta => '{"username":"qa_tester9"}');

-- 1. 표시 칸: 새 가입자는 false (닉네임이 qa_tester9여도), 사용자는 바꿀 수 없음
select tests.ok((select username = 'qa_tester9' and not is_test from profiles where id = tests.id('qa9')), '일반 사용자 qa_tester9는 표시 없음');
select tests.login(tests.id('qa9'));
select tests.expect_error($$update profiles set is_test = true where id = auth.uid()$$, 'permission denied');
select tests.expect_error($$update profiles set badges = '["first_step"]' where id = auth.uid()$$, 'permission denied');
select tests.expect_error($$insert into listed_profiles (id, username) values (md5('x')::uuid, 'xx')$$, 'permission denied');
select tests.expect_error($$update listed_profiles set xp = 1 where id = auth.uid()$$, 'permission denied');
select tests.expect_error($$select private.award_badges(auth.uid())$$, 'permission denied');
select tests.expect_error($$select private.backfill_badges()$$, 'permission denied');
select tests.logout();
select tests.login(pg_temp.qa());
select tests.expect_error($$update profiles set is_test = false where id = auth.uid()$$, 'permission denied');
select tests.logout();
select tests.login_anon();
select tests.expect_error($$update profiles set is_test = true$$, 'permission denied');
select tests.logout();
select tests.ok(not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname ~* 'badge'), '뱃지를 주는 함수가 API(public)에 없음');

-- 2. 검색·리더보드 (useUserSearch·useLeaderboard 모양): QA 계정은 빠지고 qa_tester9는 보임. 프로필 자체는 그대로 읽힘
update profiles set xp = 99999 where id = pg_temp.qa();
update profiles set xp = 500 where id = tests.id('qa9');
select tests.login_anon();
select tests.ok((select array_agg(username) from listed_profiles where username ilike '%qa\_tester%') = array['qa_tester9'], '비로그인 검색: QA 계정 빠짐, qa_tester9 보임');
select tests.ok((select username from listed_profiles order by xp desc nulls last limit 1) = 'qa_tester9', '비로그인 리더보드: XP가 더 많은 QA 계정 대신 qa_tester9가 1위');
select tests.ok((select count(*) from profiles where id = pg_temp.qa()) = 1, 'QA 계정 프로필(글 작성자 표시 등)은 그대로 읽힘');
select tests.logout();
select tests.login(tests.id('alice'));
select tests.ok((select array_agg(username) from listed_profiles where username ilike '%qa\_tester%') = array['qa_tester9'], '로그인 검색도 같음');
select tests.ok((select username from listed_profiles order by xp desc nulls last limit 1) = 'qa_tester9', '로그인 리더보드도 같음');
select tests.logout();

-- 3. first_step: 첫 글에 한 번, 둘째 글로 중복 없음, 다 지워도 유지, XP는 글 XP만
update profiles set xp = 0 where id = tests.id('alice');
select tests.login(tests.id('alice'));
insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'tip', 'alice 첫 글');
select tests.ok(pg_temp.badges('alice') = '["first_step"]', '첫 글 → first_step');
insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'tip', 'alice 둘째 글');
select tests.ok(pg_temp.badges('alice') = '["first_step"]', '둘째 글로 중복 안 생김');
select tests.expect_rows($$delete from posts where author_id = auth.uid()$$, 2);
select tests.logout();
select tests.ok(pg_temp.badges('alice') = '["first_step"]', '글을 다 지워도 유지');
select tests.ok((select xp from profiles where id = tests.id('alice')) = 0, '뱃지는 XP를 주지 않음 (글 +10 두 번, 지우며 회수)');
-- 엣지: badges가 비어 있는(null) 예전 행도 받음
update profiles set badges = null where id = tests.id('eve');
select tests.login(tests.id('eve'));
insert into posts (author_id, city_id, category, content) values (tests.id('eve'), 'seoul', 'tip', 'eve 글');
select tests.logout();
select tests.ok((select badges from profiles where id = tests.id('eve')) = '["first_step"]', 'badges가 null이어도 받음');

-- 4. pioneer: 도시 발견 한 번, 두 번째 도시로 중복 없음, 공식 도시(발견자 없음)는 아무도 안 받음, 도시가 지워져도 유지
update profiles set country_code = 'KR' where id in (tests.id('bob'), tests.id('eve')); -- 새 도시는 그 나라에 있을 때만 (20270101000000)
select tests.login(tests.id('bob'));
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('Badgeville', 'Badgeville', 1, 1, 'UTC', 'KR', 'KRW');
select tests.ok(pg_temp.badges('bob') = '["pioneer"]', '도시 발견 → pioneer');
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('Badgeville2', 'Badgeville2', 1, 1, 'UTC', 'KR', 'KRW');
select tests.ok(pg_temp.badges('bob') = '["pioneer"]', '두 번째 도시로 중복 없음');
select tests.logout();
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('Officialville', 'Officialville', 1, 1, 'UTC', 'KR', 'KRW');
select tests.ok((select count(*) from profiles where badges ? 'pioneer') = 1, '대시보드가 넣은 공식 도시로는 아무도 안 받음');
delete from cities where discoverer_id = tests.id('bob');
select tests.ok(pg_temp.badges('bob') = '["pioneer"]', '발견한 도시가 지워져도 유지');
-- 글이 남아 있는 eve가 도시를 발견: 새 뱃지만 붙고 이미 있는 first_step은 다시 붙지 않음
select tests.login(tests.id('eve'));
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('Eveville', 'Eveville', 1, 1, 'UTC', 'KR', 'KRW');
select tests.logout();
select tests.ok(pg_temp.badges('eve') = '["first_step", "pioneer"]', '새 뱃지만 덧붙음 (있던 뱃지 중복 없음)');

-- 5. connector: 방만 열면 아직, 다른 사람이 들어오면 방장이 받음(들어온 사람은 아님), 중복 없음, 방을 지워도 유지
select tests.login(tests.id('carol'));
select public.create_chat_room('carol 라운지', null, null, true);
select tests.logout();
select tests.ok(pg_temp.badges('carol') = '[]', '방을 열고 혼자면 아직 없음');
select tests.login(tests.id('bob'));
insert into room_members (room_id, user_id) values (tests.room('carol 라운지'), tests.id('bob'));
select tests.logout();
select tests.ok(pg_temp.badges('carol') = '["connector"]', '다른 사람이 들어오면 방장이 connector');
select tests.ok(pg_temp.badges('bob') = '["pioneer"]', '들어온 사람은 connector를 받지 않음');
select tests.login(tests.id('alice'));
insert into room_members (room_id, user_id) values (tests.room('carol 라운지'), tests.id('alice'));
select tests.logout();
select tests.ok(pg_temp.badges('carol') = '["connector"]', '두 번째 사람으로 중복 없음');
select tests.login(tests.id('carol'));
select public.delete_room(tests.room('carol 라운지'));
select tests.logout();
select tests.ok(pg_temp.badges('carol') = '["connector"]', '방을 지워도 유지');

-- 6. globe_trotter: 서버가 접속 국가로 확인한 방문의 나라 3곳. 같은 나라 두 도시는 1곳, 확인 전(2026-12-24 이전) 방문은 안 셈
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code) values
  ('Trot KR', 'Trot KR', 1, 1, 'UTC', 'KR', 'KRW'), ('Trot JP', 'Trot JP', 1, 1, 'UTC', 'JP', 'JPY'),
  ('Trot JP2', 'Trot JP2', 1, 1, 'UTC', 'JP', 'JPY'), ('Trot TH', 'Trot TH', 1, 1, 'UTC', 'TH', 'THB'),
  ('Trot VN', 'Trot VN', 1, 1, 'UTC', 'VN', 'VND');
-- 접속 국가는 서버(refresh_my_country)만 정하므로 postgres로 바꿔 가며 방문 (useVisits 모양)
update profiles set country_code = 'KR' where id = tests.id('alice');
select tests.login(tests.id('alice'));
insert into visits (user_id, city_id) values (tests.id('alice'), 'trot kr');
select tests.logout();
update profiles set country_code = 'JP' where id = tests.id('alice');
select tests.login(tests.id('alice'));
insert into visits (user_id, city_id) values (tests.id('alice'), 'trot jp');
insert into visits (user_id, city_id) values (tests.id('alice'), 'trot jp2');
-- 막혀야 함(기존 규칙): 접속 국가와 다른 나라 도시
select tests.expect_error($$insert into visits (user_id, city_id) values (md5('alice')::uuid, 'trot th')$$, 'visit_country_mismatch');
select tests.logout();
select tests.ok(not pg_temp.badges('alice') ? 'globe_trotter', '2개국(같은 나라 도시 2곳 포함)은 아직 없음');
-- 나라 확인 전의 방문 기록 (브라우저가 정한 나라)은 안 셈
insert into visits (user_id, city_id, created_at) values (tests.id('alice'), 'trot th', '2026-12-20 12:00+09');
select tests.ok(not pg_temp.badges('alice') ? 'globe_trotter', '나라 확인 전 방문은 셈하지 않음');
update profiles set country_code = 'VN' where id = tests.id('alice');
select tests.login(tests.id('alice'));
insert into visits (user_id, city_id) values (tests.id('alice'), 'trot vn');
select tests.logout();
select tests.ok(pg_temp.badges('alice') = '["first_step", "globe_trotter"]', '확인된 3개국 → globe_trotter (기존 뱃지 유지)');
delete from visits where user_id = tests.id('alice');
select tests.ok(pg_temp.badges('alice') = '["first_step", "globe_trotter"]', '방문 기록이 지워져도 유지');

-- 7. 소급: 마이그레이션 전부터 조건을 채운 사람처럼 뱃지를 비우고 다시 돌림 → 일반 사용자만, QA 계정 제외, 이미 있는 뱃지는 중복 없음
insert into posts (author_id, city_id, category, content) values (tests.id('dave'), 'seoul', 'tip', 'dave 글'), (pg_temp.qa(), 'seoul', 'tip', 'qa 글');
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code, discoverer_id) values
  ('Daveville', 'Daveville', 1, 1, 'UTC', 'KR', 'KRW', tests.id('dave')), ('Qaville', 'Qaville', 1, 1, 'UTC', 'KR', 'KRW', pg_temp.qa());
update profiles set badges = '[]' where id in (tests.id('dave'), pg_temp.qa());
insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'tip', 'alice 소급 전 글');
select private.backfill_badges();
select tests.ok(pg_temp.badges('dave') @> '["first_step", "pioneer"]' and jsonb_array_length(pg_temp.badges('dave')) = 2, '소급: 조건을 채운 일반 사용자는 받음');
select tests.ok((select badges from profiles where id = pg_temp.qa()) = '[]', '소급: QA 계정은 받지 않음');
select tests.ok(pg_temp.badges('alice') = '["first_step", "globe_trotter"]', '소급: 이미 있는 뱃지는 중복 없음 (지워진 방문의 뱃지도 유지)');
select tests.ok(pg_temp.badges('qa9') = '[]', '소급: 조건이 없는 사람은 그대로');

-- 8. QA 계정도 앞으로의 활동으로는 받음 (지급을 실제로 확인하는 데 씀)
select tests.login(pg_temp.qa());
insert into posts (author_id, city_id, category, content) values (pg_temp.qa(), 'seoul', 'tip', 'qa 확인 글');
select tests.logout();
select tests.ok((select badges from profiles where id = pg_temp.qa()) @> '["first_step"]', 'QA 계정도 활동하면 받음');

rollback;
