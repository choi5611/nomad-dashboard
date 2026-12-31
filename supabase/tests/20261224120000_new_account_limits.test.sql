-- 20261224120000_new_account_limits: 새 계정(가입 후 3일, 구글·깃허브 밖은 7일)은 도배 제한 숫자만 더 작게, 기능은 막지 않음
--   글 하루 5개, DM·방 메시지 1분 10개(보통 30), 라운지 하루 1개(보통 5), 실명 그룹 하루 5개(보통 20). 댓글·도시 채팅은 그대로
--   가입 창은 created_at > now() - 기간 (정확히 기간 전 가입은 새 계정 아님). 이 트랜잭션 안에서는 now()가 하나
begin;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'); -- 글·채팅은 있는 도시에만 (20270101050000)

-- 가입 방식·가입 시각 정하기 (postgres)
create function pg_temp.signup(name text, provider text, age interval) returns void language sql as $$
  select tests.create_user(name);
  update auth.users set raw_app_meta_data = case when provider is not null then jsonb_build_object('provider', provider) end,
    created_at = now() - age where id = tests.id(name);
$$;
-- 로그인한 사람이 stmt를 n번 (#은 번호), 속도 제한에 걸리지 않고 된 횟수 (다른 오류는 그대로 실패)
create function pg_temp.tries(n int, stmt text) returns int language plpgsql as $$
declare ok int := 0;
begin
  for i in 1..n loop
    begin
      execute replace(stmt, '#', i::text);
      ok := ok + 1;
    exception when raise_exception then
      if sqlerrm !~ '^rate_limited:' then raise; end if;
    end;
  end loop;
  return ok;
end $$;
-- 앱 모양 (WritePostForm.tsx·useMessages.ts·CreateChatModal.tsx)
create function pg_temp.posts(n int) returns int language sql as $$
  select pg_temp.tries(n, $q$insert into public.posts (author_id, city_id, category, content) values (auth.uid(), 'seoul', 'tip', '글 #')$q$)
$$;
create function pg_temp.dms(n int) returns int language sql as $$
  select pg_temp.tries(n, $q$insert into public.direct_messages (sender_id, receiver_id, content) values (auth.uid(), tests.id('owner'), 'DM #')$q$)
$$;
create function pg_temp.lounge_msgs(n int) returns int language sql as $$
  select pg_temp.tries(n, $q$insert into public.direct_messages (room_id, content, is_anonymous, nickname) values (tests.room('L'), '익명 #', true, '익명 노마드')$q$)
$$;
create function pg_temp.lounges(n int) returns int language sql as $$
  select pg_temp.tries(n, $q$select public.create_chat_room('라운지 #', null, null, true)$q$)
$$;
create function pg_temp.groups(n int) returns int language sql as $$
  select pg_temp.tries(n, $q$select public.create_chat_room('그룹 #', null, null, false)$q$)
$$;

-- 준비: 구글·깃허브 3일, 이메일·모르는 방식 7일 경계 앞뒤
select pg_temp.signup('g_new', 'google', interval '2 days 23 hours 59 minutes'),
  pg_temp.signup('g_edge', 'google', interval '3 days'),
  pg_temp.signup('g_old', 'google', interval '4 days'),
  pg_temp.signup('gh_new', 'github', interval '1 hour'),
  pg_temp.signup('gh_old', 'github', interval '3 days 1 second'),
  pg_temp.signup('e_new', 'email', interval '6 days 23 hours 59 minutes'),
  pg_temp.signup('e_mid', 'email', interval '4 days'),
  pg_temp.signup('e_edge', 'email', interval '7 days'),
  pg_temp.signup('none_mid', null, interval '5 days');
select tests.create_user('old'), tests.create_user('owner');
insert into auth.users (id, email) values (tests.id('no_time'), 'no_time@test.local'); -- 가입 시각 없음
-- 모두 들어 있는 라운지 L(익명), 모두 owner와 친구 (DM 받는 사람)
insert into chat_rooms (name, created_by, is_open, is_anonymous, created_at) values ('L', tests.id('owner'), true, true, now() - interval '30 days');
insert into room_members (room_id, user_id) select tests.room('L'), id from profiles;
insert into friendships (user_id, friend_id, status) select tests.id('owner'), id, 'accepted' from profiles where id <> tests.id('owner');
insert into posts (id, author_id, city_id, category, content) values (tests.id('target'), tests.id('owner'), 'seoul', 'tip', '댓글 받을 글');
update profiles set xp = 0;

-------------------------------------------------------------------------------
-- 1. 새 계정 판정
-------------------------------------------------------------------------------
select tests.ok(private.is_new_account(tests.id('g_new')), '구글 3일에서 1분 모자람 → 새 계정');
select tests.ok(not private.is_new_account(tests.id('g_edge')), '구글 정확히 3일 → 아님');
select tests.ok(not private.is_new_account(tests.id('g_old')), '구글 4일 → 아님');
select tests.ok(private.is_new_account(tests.id('gh_new')) and not private.is_new_account(tests.id('gh_old')), '깃허브 1시간 → 새, 3일 1초 → 아님');
select tests.ok(private.is_new_account(tests.id('e_new')) and private.is_new_account(tests.id('e_mid')), '이메일 7일에서 1분 모자람·4일 → 새 계정');
select tests.ok(not private.is_new_account(tests.id('e_edge')), '이메일 정확히 7일 → 아님');
select tests.ok(private.is_new_account(tests.id('none_mid')), '가입 방식 모름 5일 → 이메일처럼 7일');
select tests.ok(private.is_new_account(tests.id('no_time')) and private.is_new_account(tests.id('nobody')), '가입 시각 없음·없는 계정 → 새 계정');
select tests.ok(not private.is_new_account(tests.id('old')), '1년 된 계정 → 아님');

-- 막혀야 함: API(anon·authenticated)로 판정 함수·트리거 함수를 부르거나 가입 정보를 바꾸기
select tests.login(tests.id('g_new'));
select tests.expect_error($$select private.is_new_account(auth.uid())$$, 'permission denied');
select tests.expect_error($$select public.enforce_new_account_post_limit()$$, 'permission denied');
select tests.expect_error($$update auth.users set created_at = now() - interval '1 year' where id = auth.uid()$$, 'permission denied');
select tests.expect_error($$update auth.users set raw_app_meta_data = '{"provider": "google"}' where id = auth.uid()$$, 'permission denied');
select tests.login_anon();
select tests.expect_error($$select private.is_new_account(null)$$, 'permission denied');
select tests.logout();

-------------------------------------------------------------------------------
-- 2. 글: 새 계정 하루 5개 (모두에게 있는 1시간 10개보다 먼저 걸림)
-------------------------------------------------------------------------------
-- 5개째까지 되고 6번째 거부. 링크 글도 됨 (기능은 막지 않음)
select tests.login(tests.id('g_new'));
select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (tests.id('g_new'), 'seoul', 'tip', '소개 https://example.com')$$, 1);
select tests.ok(pg_temp.posts(4) = 4, 'g_new 4개 더');
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (tests.id('g_new'), 'seoul', 'tip', '6번째')$$, 'rate_limited:new_account_posts');
-- 댓글은 그대로 (보통 10분 30개): 10개 됨
select tests.ok(pg_temp.tries(10, $q$insert into comments (post_id, author_id, content) values (tests.id('target'), auth.uid(), '댓글 #')$q$) = 10, 'g_new 댓글 10개');
select tests.logout();
select tests.ok((select count(*) from posts where author_id = tests.id('g_new')) = 5, '거부된 글은 안 남음');
select tests.ok((select xp from profiles where id = tests.id('g_new')) = 5 * 10 + 10 * 5, '되는 글·댓글만 XP');

-- 가입 창 경계: 새 계정은 6번 중 5번, 아니면 6번 모두
create function pg_temp.posts_of(who text) returns int language plpgsql as $$
declare n int;
begin
  perform tests.login(tests.id(who));
  n := pg_temp.posts(6);
  perform tests.logout();
  return n;
end $$;
select tests.ok(pg_temp.posts_of('gh_new') = 5 and pg_temp.posts_of('e_new') = 5 and pg_temp.posts_of('e_mid') = 5
  and pg_temp.posts_of('none_mid') = 5 and pg_temp.posts_of('no_time') = 5, '새 계정 5개');
select tests.ok(pg_temp.posts_of('g_edge') = 6 and pg_temp.posts_of('g_old') = 6 and pg_temp.posts_of('gh_old') = 6
  and pg_temp.posts_of('e_edge') = 6 and pg_temp.posts_of('old') = 6, '경계 밖·오래된 계정은 6개 모두');

-- 글 창: 1초 모자란 하루 전 4개는 세고 정확히 하루 전 3개는 안 셈 → 1개 더
select pg_temp.signup('e_win', 'email', interval '2 days');
insert into posts (author_id, city_id, category, content, created_at)
  select tests.id('e_win'), 'seoul', 'tip', '창 안 ' || i, now() - interval '23 hours 59 minutes 59 seconds' from generate_series(1, 4) i
  union all select tests.id('e_win'), 'seoul', 'tip', '창 경계 ' || i, now() - interval '1 day' from generate_series(1, 3) i;
select tests.login(tests.id('e_win'));
select tests.ok(pg_temp.posts(3) = 1, 'e_win 1개 더');
-- 막혀야 함: 작성 시각을 직접 넣어 창 밖으로 (컬럼 권한)
select tests.expect_error($$insert into posts (author_id, city_id, category, content, created_at) values (tests.id('e_win'), 'seoul', 'tip', '과거', now() - interval '2 days')$$, '42501');
select tests.logout();
-- 한 번에 6줄이면 전체 거부
select pg_temp.signup('g_bulk', 'google', interval '1 day');
select tests.login(tests.id('g_bulk'));
select tests.expect_error($$insert into posts (author_id, city_id, category, content) select tests.id('g_bulk'), 'seoul', 'tip', 'n ' || i from generate_series(1, 6) i$$, 'rate_limited:new_account_posts');
select tests.logout();
select tests.ok((select count(*) from posts where author_id = tests.id('g_bulk')) = 0, '6줄 한 번에 → 하나도 안 남음');
-- 서비스 키는 새 계정 이름으로도 됨
insert into posts (author_id, city_id, category, content) select tests.id('g_new'), 'seoul', 'tip', '서비스 ' || i from generate_series(1, 3) i;
select tests.ok((select count(*) from posts where author_id = tests.id('g_new')) = 8, '서비스 키 글 3개 추가');

-------------------------------------------------------------------------------
-- 3. DM·방 메시지: 새 계정 1분 10개 (익명도 실제 작성자로)
-------------------------------------------------------------------------------
select tests.login(tests.id('g_new'));
select tests.ok(pg_temp.dms(10) = 10, 'g_new DM 10개');
select tests.expect_error($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('g_new'), tests.id('owner'), '11번째')$$, 'rate_limited:new_account_direct_messages');
select tests.expect_error($$insert into direct_messages (room_id, content, is_anonymous, nickname) values (tests.room('L'), '익명 11번째', true, '익명 노마드')$$, 'rate_limited:new_account_direct_messages');
-- 도시 채팅은 그대로 (보통 1분 20개): 15개 됨. 메시지마다 다른 채널 (한 방에 몰면 느린 모드(20261228230000)가 먼저 막음)
select tests.ok(pg_temp.tries(15, $q$insert into messages (content, author_id, city_id, channel) values ('채팅 #', auth.uid(), 'seoul', #)$q$) = 15, 'g_new 도시 채팅 15개');
-- 익명 6 + 1:1 4 = 10 → 11번째 거부
select tests.login(tests.id('gh_new'));
select tests.ok(pg_temp.lounge_msgs(6) = 6 and pg_temp.dms(5) = 4, 'gh_new 익명 6 + DM 4');
select tests.logout();
select tests.ok((select count(*) from anonymous_message_senders where sender_id = tests.id('gh_new')) = 6, '거부된 익명 메시지는 기록 없음');

-- 가입 창 경계: 새 계정은 11번 중 10번, 아니면 11번 모두
create function pg_temp.dms_of(who text) returns int language plpgsql as $$
declare n int;
begin
  perform tests.login(tests.id(who));
  n := pg_temp.dms(11);
  perform tests.logout();
  return n;
end $$;
select tests.ok(pg_temp.dms_of('e_new') = 10 and pg_temp.dms_of('e_mid') = 10 and pg_temp.dms_of('no_time') = 10, '새 계정 10개');
select tests.ok(pg_temp.dms_of('g_edge') = 11 and pg_temp.dms_of('gh_old') = 11 and pg_temp.dms_of('e_edge') = 11
  and pg_temp.dms_of('old') = 11, '경계 밖·오래된 계정은 11개 모두 (보통 30)');

-- 메시지 창: e_new의 5개를 정확히 1분 전으로 → 5개 더
update direct_messages set created_at = now() - interval '1 minute'
  where sender_id = tests.id('e_new') and content in ('DM 1', 'DM 2', 'DM 3', 'DM 4', 'DM 5');
select tests.login(tests.id('e_new'));
select tests.ok(pg_temp.dms(6) = 5, 'e_new 5개 더');
select tests.logout();

-------------------------------------------------------------------------------
-- 4. 방: 새 계정 라운지 하루 1개, 실명 그룹 하루 5개 (따로 셈)
-------------------------------------------------------------------------------
select tests.login(tests.id('g_new'));
select tests.expect_rows($$select public.create_chat_room('g_new 라운지', null, null, true)$$, 1);
select tests.expect_error($$select public.create_chat_room('g_new 라운지 2', null, null, true)$$, 'rate_limited:new_account_lounges');
select tests.expect_error($$insert into chat_rooms (name, is_open, created_by) values ('예전 앱 라운지 2', true, tests.id('g_new'))$$, 'rate_limited:new_account_lounges');
select tests.ok(pg_temp.groups(6) = 5, 'g_new 그룹 5개');
select tests.expect_error($$select public.create_chat_room('g_new 그룹 6', null, null, false)$$, 'rate_limited:new_account_group_rooms');
select tests.logout();
select tests.ok(not exists (select 1 from chat_rooms where name in ('g_new 라운지 2', '예전 앱 라운지 2', 'g_new 그룹 6')), '거부된 방은 안 남음');

-- 가입 창 경계: 새 계정은 라운지 1·그룹 5, 아니면 라운지 2·그룹 6 모두
create function pg_temp.rooms_of(who text) returns text language plpgsql as $$
declare r text;
begin
  perform tests.login(tests.id(who));
  r := pg_temp.lounges(2) || '/' || pg_temp.groups(6);
  perform tests.logout();
  return r;
end $$;
select tests.ok(pg_temp.rooms_of('gh_new') = '1/5' and pg_temp.rooms_of('e_new') = '1/5' and pg_temp.rooms_of('none_mid') = '1/5', '새 계정 라운지 1·그룹 5');
select tests.ok(pg_temp.rooms_of('g_edge') = '2/6' and pg_temp.rooms_of('gh_old') = '2/6' and pg_temp.rooms_of('e_edge') = '2/6'
  and pg_temp.rooms_of('old') = '2/6', '경계 밖·오래된 계정은 모두 (보통 라운지 5·그룹 20)');

-- 방 창: 정확히 하루 전 라운지는 안 셈 → 1개 됨, 1초 모자란 하루 전 라운지는 셈 → 0개
insert into chat_rooms (name, created_by, is_open, is_anonymous, created_at) values
  ('e_mid 어제', tests.id('e_mid'), true, true, now() - interval '1 day'),
  ('no_time 어제', tests.id('no_time'), true, true, now() - interval '23 hours 59 minutes 59 seconds');
select tests.ok(pg_temp.rooms_of('e_mid') = '1/5' and pg_temp.rooms_of('no_time') = '0/5', '창 경계');
-- 막혀야 함: 만든 시각을 직접 넣기 (컬럼 권한)
select tests.login(tests.id('e_mid'));
select tests.expect_error($$insert into chat_rooms (name, is_open, created_by, created_at) values ('과거', true, tests.id('e_mid'), now() - interval '2 days')$$, '42501');
select tests.logout();
-- 서비스 키는 새 계정 이름으로도 됨
insert into chat_rooms (name, created_by, is_open) select '서비스 라운지 ' || i, tests.id('g_new'), true from generate_series(1, 3) i;
select tests.ok((select count(*) from chat_rooms where name like '서비스 라운지 %') = 3, '서비스 키 라운지 3개');

rollback;
