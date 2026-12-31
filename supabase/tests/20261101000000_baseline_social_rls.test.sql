-- 기존 규칙: 가입 프로필(handle_new_user), 프로필 수정(본인만, 닉네임 30일 제한), 친구 요청 RLS, 방문 기록 공개 범위(여행 기록 숨기기),
--   도시 목록, 방 멤버 확인(is_room_member). 닉네임 글자 규칙은 20261222120000, 자동 닉네임은 20261221223000 테스트에 있음
begin;
-- 마이그레이션이 넣은 QA 계정(아직 운영에 없는 것)이 있으면 프로필 수가 달라져서 비우고 시작 (rollback으로 되돌려짐)
delete from auth.users;

create function pg_temp.blocked(sql text) returns void language plpgsql as $$
declare n int;
begin
  begin
    execute sql;
    get diagnostics n = row_count;
  exception when insufficient_privilege then
    return;
  end;
  if n <> 0 then
    raise exception 'FAIL 막혀야 하는데 %행  <- %', n, sql;
  end if;
end $$;

-------------------------------------------------------------------------------
-- 가입: auth.users에 들어오면 프로필이 생김 (XP 0, 뱃지 없음, 공개)
-------------------------------------------------------------------------------
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
select tests.create_user('dave', 'dave@test.local', '{"avatar_url": "https://avatars.githubusercontent.com/u/1?v=4"}');
select tests.ok((select count(*) from profiles) = 4, '가입한 4명 모두 프로필 생김');
select tests.ok((select bool_and(xp = 0 and badges = '[]' and not is_private_log and not is_stealth_mode and username_updated_at is null) from profiles),
  '새 프로필: XP 0, 뱃지 없음, 기록 공개, 닉네임 변경 기록 없음');
select tests.ok((select avatar_url from profiles where id = tests.id('dave')) = 'https://avatars.githubusercontent.com/u/1?v=4', '소셜 로그인 아바타를 씀');
select tests.ok((select avatar_url from profiles where id = tests.id('alice')) is null, '아바타가 없으면 null (기본 그림은 화면이 만듦, 20261229010000)');

-------------------------------------------------------------------------------
-- 프로필: 누구나 읽음, 본인만 수정 (useProfileUpdate.ts·useAvatarCrop.ts 모양, 나라는 서버만: 20261223100000 테스트)
-------------------------------------------------------------------------------
select tests.login_anon();
select tests.expect_rows($$select id from profiles$$, 4);
select tests.login(tests.id('alice'));
select tests.expect_rows(format('update profiles set bio = %L, avatar_url = %L where id = %L', '안녕', 'https://yoqfswdtfhnrdktgndvk.supabase.co/storage/v1/object/public/avatars/' || tests.id('alice') || '/a.webp', tests.id('alice')), 1);
select tests.expect_rows($$update profiles set is_stealth_mode = true where id = tests.id('alice')$$, 1);
-- 막혀야 함: 남의 프로필, 비로그인, 프로필 지우기
select pg_temp.blocked($$update profiles set bio = '해킹' where id = tests.id('bob')$$);
select pg_temp.blocked($$update profiles set is_private_log = true where id = tests.id('bob')$$);
select pg_temp.blocked($$delete from profiles where id = tests.id('bob')$$);
select pg_temp.blocked($$delete from profiles where id = tests.id('alice')$$);
select tests.login_anon();
select pg_temp.blocked($$update profiles set bio = 'x'$$);
select pg_temp.blocked($$delete from profiles$$);
select tests.logout();
select tests.ok((select bio = '안녕' and is_stealth_mode from profiles where id = tests.id('alice')), 'alice 프로필 바뀜');
select tests.ok((select bio is null and not is_private_log from profiles where id = tests.id('bob')), 'bob 프로필 그대로');
select tests.ok((select count(*) from profiles) = 4, '프로필 그대로 4개');

-- 닉네임: 처음 바꾸기는 됨, 30일 안에 또 바꾸면 거부
select tests.login(tests.id('alice'));
select tests.expect_rows($$update profiles set username = 'alice_new', username_updated_at = now() where id = tests.id('alice')$$, 1);
select tests.expect_error($$update profiles set username = 'alice_again', username_updated_at = now() where id = tests.id('alice')$$, 'once every 30 days');
-- 막혀야 함: 변경 시각을 옛날로 돌려서 제한 풀기 (서버가 이전 값을 유지)
select tests.expect_rows($$update profiles set username_updated_at = '2000-01-01' where id = tests.id('alice')$$, 1);
select tests.expect_error($$update profiles set username = 'alice_again' where id = tests.id('alice')$$, 'once every 30 days');
select tests.logout();
select tests.ok((select username = 'alice_new' and username_updated_at = now() from profiles where id = tests.id('alice')), '닉네임·변경 시각 그대로');
-- 닉네임을 안 바꾸는 수정은 제한과 상관없음
select tests.login(tests.id('alice'));
select tests.expect_rows($$update profiles set bio = '다시 안녕' where id = tests.id('alice')$$, 1);
-- 막혀야 함: 남이 쓰는 닉네임
select tests.login(tests.id('bob'));
select tests.expect_error($$update profiles set username = 'alice_new' where id = tests.id('bob')$$, '23505');
select tests.logout();
-- 엣지: 정확히 30일 전에 바꾼 사람은 됨, 30일에서 1초 모자라면 거부 (postgres로 변경 시각을 정할 때만 트리거를 끔)
set local session_replication_role = replica;
update profiles set username_updated_at = now() - interval '30 days' where id = tests.id('bob');
update profiles set username_updated_at = now() - interval '30 days' + interval '1 second' where id = tests.id('carol');
set local session_replication_role = origin;
select tests.login(tests.id('bob'));
select tests.expect_rows($$update profiles set username = 'bob_new' where id = tests.id('bob')$$, 1);
select tests.login(tests.id('carol'));
select tests.expect_error($$update profiles set username = 'carol_new' where id = tests.id('carol')$$, 'once every 30 days');
select tests.logout();
select tests.ok((select username_updated_at = now() from profiles where id = tests.id('bob')), '바꾼 시각은 서버가 기록');

-------------------------------------------------------------------------------
-- 친구 요청 (UserProfileModal.tsx·useFriends.ts 모양)
-------------------------------------------------------------------------------
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('bob'))$$, 1);
-- 막혀야 함: 나에게, 남 이름으로
select tests.expect_error($$insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('alice'))$$, 'row-level security');
select tests.expect_error($$insert into friendships (user_id, friend_id) values (tests.id('carol'), tests.id('dave'))$$, 'row-level security');
select tests.logout();
-- 두 사람만 봄
select tests.login(tests.id('alice'));
select tests.expect_rows($$select id from friendships$$, 1);
select tests.login(tests.id('bob'));
select tests.expect_rows($$select id from friendships$$, 1);
select tests.login(tests.id('carol'));
select tests.expect_rows($$select id from friendships$$, 0);
-- 막혀야 함: 제3자가 수락·지우기
select pg_temp.blocked($$update friendships set status = 'accepted'$$);
select pg_temp.blocked($$delete from friendships$$);
select tests.login_anon();
select tests.expect_rows($$select id from friendships$$, 0);
select pg_temp.blocked($$delete from friendships$$);
select tests.logout();
select tests.ok((select status from friendships where user_id = tests.id('alice') and friend_id = tests.id('bob')) = 'pending', '제3자 시도 뒤 pending 그대로');
-- 보낸 사람이 취소 → 다시 요청 → 받은 사람이 거절(지우기)
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from friendships where user_id = tests.id('alice') and friend_id = tests.id('bob')$$, 1);
select tests.expect_rows($$insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('bob'))$$, 1);
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from friendships where user_id = tests.id('alice') and friend_id = tests.id('bob')$$, 1);
-- 수락한 친구는 어느 쪽이든 끊음
select tests.login(tests.id('carol'));
select tests.expect_rows($$insert into friendships (user_id, friend_id) values (tests.id('carol'), tests.id('dave'))$$, 1);
select tests.login(tests.id('dave'));
select tests.expect_rows($$update friendships set status = 'accepted' where user_id = tests.id('carol') and friend_id = tests.id('dave')$$, 1);
select tests.login(tests.id('carol'));
select tests.expect_rows($$delete from friendships where friend_id = tests.id('dave')$$, 1);
select tests.logout();
select tests.ok(not exists (select 1 from friendships), '취소·거절·끊기 뒤 남은 관계 없음');

-------------------------------------------------------------------------------
-- 방문 기록: 본인 것은 늘 보이고, 여행 기록 숨기기(is_private_log)를 켠 사람의 것은 남에게 안 보임 (TravelLog.tsx·MedalCollection.tsx)
-------------------------------------------------------------------------------
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code)
  values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'), ('tokyo', 'Tokyo', 35.6762, 139.6503, 'Asia/Tokyo', 'JP', 'JPY');
-- 방문 인증은 서버가 정한 나라의 도시만 (20261223100000): 그 나라에서 접속한 것으로 준비
update profiles set country_code = 'KR' where id in (tests.id('alice'), tests.id('bob'));
select tests.login(tests.id('alice'));
select tests.expect_rows($$update profiles set is_private_log = true where id = tests.id('alice')$$, 1);
select tests.expect_rows($$insert into visits (user_id, city_id) values (tests.id('alice'), 'seoul')$$, 1);
select tests.logout();
update profiles set country_code = 'JP' where id = tests.id('alice');
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into visits (user_id, city_id) values (tests.id('alice'), 'tokyo')$$, 1);
select tests.login(tests.id('bob'));
select tests.expect_rows($$insert into visits (user_id, city_id) values (tests.id('bob'), 'seoul')$$, 1);
select tests.logout();
-- 본인
select tests.login(tests.id('alice'));
select tests.expect_rows($$select id from visits where user_id = tests.id('alice')$$, 2);
-- 남·비로그인: 숨긴 alice 것은 0, 공개한 bob 것은 보임
select tests.login(tests.id('carol'));
select tests.expect_rows($$select id from visits where user_id = tests.id('alice')$$, 0);
select tests.expect_rows($$select id from visits where user_id = tests.id('bob')$$, 1);
select tests.login_anon();
select tests.expect_rows($$select id from visits$$, 1);
-- 숨기기를 끄면 다시 보임
select tests.login(tests.id('alice'));
select tests.expect_rows($$update profiles set is_private_log = false where id = tests.id('alice')$$, 1);
select tests.login(tests.id('carol'));
select tests.expect_rows($$select id from visits where user_id = tests.id('alice')$$, 2);
-- 막혀야 함: 방문 기록 고치기·지우기 (본인 것도, 날짜 위조·도시 바꾸기)
select tests.login(tests.id('alice'));
select pg_temp.blocked($$update visits set city_id = 'tokyo' where user_id = tests.id('alice') and city_id = 'seoul'$$);
select pg_temp.blocked($$update visits set visited_at = now() - interval '5 years' where user_id = tests.id('alice')$$);
select pg_temp.blocked($$delete from visits where user_id = tests.id('alice')$$);
select pg_temp.blocked($$delete from visits where user_id = tests.id('bob')$$);
select tests.login_anon();
select pg_temp.blocked($$delete from visits$$);
select tests.logout();
select tests.ok((select count(*) from visits) = 3 and (select bool_and(visited_at = now()) from visits), '방문 기록 그대로');

-------------------------------------------------------------------------------
-- 도시: 누구나 읽음, 고치기·지우기 없음 (발견 규칙은 baseline_rate_limit·20261221230000 테스트)
-------------------------------------------------------------------------------
select tests.login_anon();
select tests.expect_rows($$select id from cities$$, 2);
select pg_temp.blocked($$update cities set display_name = 'Hacked'$$);
select pg_temp.blocked($$delete from cities$$);
select tests.logout();
insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority, is_official, discoverer_id) values ('tbilisi', 'Tbilisi', 41.7151, 44.8271, 'GE', 'Asia/Tbilisi', 'GEL', 3, false, tests.id('alice'));
select tests.login(tests.id('alice'));
select pg_temp.blocked($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority) values ('x', 'X', 1, 1, 'GE', 'UTC', 'GEL', 3)$$); -- 건의만 (20270101010000)
-- 내가 발견한 도시도 못 고침 (공식으로 바꾸기, 좌표 옮기기)
select pg_temp.blocked($$update cities set is_official = true, priority = 1 where name = 'tbilisi'$$);
select pg_temp.blocked($$update cities set lat = 0 where name = 'seoul'$$);
select pg_temp.blocked($$delete from cities where name = 'tbilisi'$$);
select tests.logout();
select tests.ok((select count(*) from cities) = 3 and (select not is_official and priority = 3 from cities where name = 'tbilisi') and (select lat from cities where name = 'seoul') = 37.5665,
  '도시 그대로');

-------------------------------------------------------------------------------
-- is_room_member: 그 방 멤버일 때만 참 (방 메시지·멤버 정책이 이 함수로 판단)
-------------------------------------------------------------------------------
insert into chat_rooms (id, name, created_by) values (tests.id('room'), '방', tests.id('alice'));
insert into room_members (room_id, user_id) values (tests.id('room'), tests.id('alice')), (tests.id('room'), tests.id('bob'));
select tests.login(tests.id('alice'));
select tests.ok(public.is_room_member(tests.id('room')), 'alice: 멤버');
select tests.login(tests.id('bob'));
select tests.ok(public.is_room_member(tests.id('room')), 'bob: 멤버');
select tests.ok(not public.is_room_member(gen_random_uuid()), 'bob: 없는 방은 거짓');
select tests.ok(not public.is_room_member(null), 'bob: null은 거짓');
select tests.login(tests.id('carol'));
select tests.ok(not public.is_room_member(tests.id('room')), 'carol: 멤버 아님');
select tests.login_anon();
select tests.ok(not public.is_room_member(tests.id('room')), 'anon: 거짓');
-- 나가면 거짓
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from room_members where room_id = tests.id('room') and user_id = tests.id('bob')$$, 1);
select tests.ok(not public.is_room_member(tests.id('room')), 'bob: 나간 뒤 거짓');
select tests.logout();

rollback;
