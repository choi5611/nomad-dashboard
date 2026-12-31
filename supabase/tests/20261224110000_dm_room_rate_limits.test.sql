-- 20261224110000_dm_room_rate_limits: DM·방 메시지 1분 30개(익명은 실제 작성자로), 방 만들기 라운지 하루 5개·그룹 하루 20개 따로,
--   댓글 하나의 멘션 알림 5명까지, 같은 사람의 친구 요청 알림은 24시간에 1번. 서비스 키(auth.uid() 없음)는 제한 없음
--   이 트랜잭션 안에서는 now()가 하나라 지난 행은 postgres로 created_at을 옮겨 창을 시험함
begin;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'); -- 글·채팅은 있는 도시에만 (20270101050000)

-- 로그인한 사람이 앱처럼 한 줄씩 n번 (useMessages.ts 모양: 1:1은 receiver_id, 방은 room_id + 라운지면 is_anonymous·nickname)
create function pg_temp.dm(n int, receiver text, tag text) returns void language plpgsql as $$
begin
  for i in 1..n loop
    insert into public.direct_messages (sender_id, receiver_id, content) values (auth.uid(), tests.id(receiver), tag || i);
  end loop;
end $$;
create function pg_temp.room_msg(n int, room text, tag text) returns void language plpgsql as $$
declare anon boolean := (select is_anonymous from public.chat_rooms where id = tests.room(room));
begin
  for i in 1..n loop
    insert into public.direct_messages (sender_id, room_id, content, is_anonymous, nickname)
      values (case when anon then null else auth.uid() end, tests.room(room), tag || i, anon, case when anon then '익명 노마드' end);
  end loop;
end $$;
-- 받은 사람·종류별 알림 수 (postgres로 셈)
create function pg_temp.n(receiver text, kind text) returns int language sql as $$
  select count(*)::int from public.notifications where receiver_id = tests.id(receiver) and type = kind
$$;

-- 준비 (postgres): 라운지 L(익명)·그룹 G에 alice·carol·erin, 1:1 DM을 주고받는 사람끼리는 친구
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave'),
  tests.create_user('erin'), tests.create_user('frank');
insert into chat_rooms (name, created_by, is_open, is_anonymous, created_at) values
  ('L', tests.id('alice'), true, true, now() - interval '2 days'),
  ('G', tests.id('alice'), false, false, now() - interval '2 days');
insert into room_members (room_id, user_id)
  select tests.room(r), tests.id(u) from unnest(array['L', 'G']) r, unnest(array['alice', 'carol', 'erin']) u;
insert into friendships (user_id, friend_id, status)
  select tests.id(a), tests.id(b), 'accepted' from (values ('alice', 'bob'), ('alice', 'dave'), ('carol', 'bob'), ('carol', 'dave'), ('frank', 'bob')) f(a, b);

-------------------------------------------------------------------------------
-- 1. DM·방 메시지 1분 30개
-------------------------------------------------------------------------------
-- 1:1: 30번째까지 되고 31번째는 거부, 거부된 건 안 남음
select tests.login(tests.id('alice'));
select pg_temp.dm(30, 'bob', 'alice → bob ');
select tests.expect_error($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('alice'), tests.id('bob'), '31번째')$$, 'rate_limited:direct_messages');
-- 상대가 달라도, 방 메시지여도 같은 한도 (보내는 사람 기준)
select tests.expect_error($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('alice'), tests.id('dave'), '다른 상대')$$, 'rate_limited:direct_messages');
select tests.expect_error($$select pg_temp.room_msg(1, 'G', 'alice 그룹 ')$$, 'rate_limited:direct_messages');
select tests.expect_error($$select pg_temp.room_msg(1, 'L', 'alice 라운지 ')$$, 'rate_limited:direct_messages');
-- 다른 종류(도시 채팅)는 그대로 됨
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('DM 한도여도 도시 채팅', tests.id('alice'), 'seoul')$$, 1);
-- 다른 사람(bob)은 영향 없음, 받은 쪽도 보낼 수 있음
select tests.login(tests.id('bob'));
select tests.expect_rows($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('bob'), tests.id('alice'), 'bob 답장')$$, 1);
select tests.logout();
select tests.ok((select count(*) from direct_messages where sender_id = tests.id('alice')) = 30, 'alice DM 30개만 남음');
select tests.ok(not exists (select 1 from anonymous_message_senders where sender_id = tests.id('alice')), '거부된 익명 메시지는 작성자 기록도 없음');

-- 익명 라운지 메시지도 실제 작성자로 셈: 익명 15 + 그룹 10 + 1:1 5 = 30 → 31번째는 무엇이든 거부
select tests.login(tests.id('carol'));
select pg_temp.room_msg(15, 'L', 'carol 익명 ');
select pg_temp.room_msg(10, 'G', 'carol 그룹 ');
select pg_temp.dm(5, 'bob', 'carol → bob ');
select tests.expect_error($$select pg_temp.room_msg(1, 'L', 'carol 익명 31번째')$$, 'rate_limited:direct_messages');
select tests.expect_error($$select pg_temp.dm(1, 'dave', 'carol 31번째')$$, 'rate_limited:direct_messages');
select tests.logout();
select tests.ok((select count(*) from direct_messages where room_id = tests.room('L') and sender_id is null) = 15, '익명 행은 sender_id 없이 15개');
select tests.ok((select count(*) from anonymous_message_senders where sender_id = tests.id('carol')) = 15, '익명 작성자 기록 15개');

-- 창 (익명만으로): erin 익명 30개 → 거부, 10개를 정확히 1분 전으로·5개를 1초 모자란 1분 전으로 옮기면 → 10개 더, 11번째 거부
select tests.login(tests.id('erin'));
select pg_temp.room_msg(30, 'L', 'erin 익명 ');
select tests.expect_error($$select pg_temp.room_msg(1, 'L', 'erin 31번째')$$, 'rate_limited:direct_messages');
select tests.logout();
update direct_messages set created_at = now() - interval '1 minute'
  where id in (select message_id from anonymous_message_senders a join direct_messages d on d.id = a.message_id
               where a.sender_id = tests.id('erin') and d.content in (select 'erin 익명 ' || i from generate_series(1, 10) i));
update direct_messages set created_at = now() - interval '59 seconds'
  where content in (select 'erin 익명 ' || i from generate_series(11, 15) i);
select tests.login(tests.id('erin'));
select pg_temp.room_msg(10, 'L', 'erin 다시 ');
select tests.expect_error($$select pg_temp.room_msg(1, 'L', 'erin 다시 11번째')$$, 'rate_limited:direct_messages');
select tests.logout();

-- 막혀야 함: 작성 시각을 직접 넣거나 바꿔서 창 밖으로 보내기 (컬럼 권한·정책)
select tests.login(tests.id('alice'));
select tests.expect_error($$insert into direct_messages (sender_id, receiver_id, content, created_at) values (tests.id('alice'), tests.id('bob'), '과거', now() - interval '1 hour')$$, '42501');
select tests.expect_rows($$update direct_messages set created_at = now() - interval '1 hour' where sender_id = tests.id('alice')$$, 0);
select tests.expect_error($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('alice'), tests.id('bob'), '여전히 31번째')$$, 'rate_limited:direct_messages');
select tests.logout();
-- 막혀야 함: 남의 이름으로 보내기 (정책, 한도 전인 bob)
select tests.login(tests.id('bob'));
select tests.expect_error($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('frank'), tests.id('alice'), '사칭')$$, 'row-level security');
select tests.logout();

-- 서비스 키는 제한 없음
insert into direct_messages (sender_id, receiver_id, content) select tests.id('frank'), tests.id('bob'), '서비스 ' || i from generate_series(1, 40) i;
select tests.ok((select count(*) from direct_messages where sender_id = tests.id('frank')) = 40, '서비스 키 40개');
-- 서비스 키로 넣은 frank 행도 frank의 1분 창에는 셈 → frank 본인은 못 보냄
select tests.login(tests.id('frank'));
select tests.expect_error($$select pg_temp.dm(1, 'bob', 'frank ')$$, 'rate_limited:direct_messages');
select tests.logout();

-------------------------------------------------------------------------------
-- 2. 방 만들기: 라운지 하루 5개, 실명 그룹 하루 20개 따로
-------------------------------------------------------------------------------
-- bob: 라운지 5개(함수·예전 앱 직접 insert·숨긴 라운지 섞어) → 여섯 번째 라운지 거부, 그룹은 됨
select tests.login(tests.id('bob'));
select public.create_chat_room('bob 라운지 ' || i, null, null, true) from generate_series(1, 3) i;
select tests.expect_rows($$insert into chat_rooms (name, description, tags, is_open, is_anonymous, created_by) values ('bob 예전 라운지', null, '{}', true, true, tests.id('bob'))$$, 1);
select tests.expect_rows($$insert into chat_rooms (name, is_open, is_anonymous, created_by) values ('bob 숨긴 라운지', false, true, tests.id('bob'))$$, 1);
select tests.expect_error($$select public.create_chat_room('bob 라운지 6', null, null, true)$$, 'rate_limited:lounges');
select tests.expect_error($$insert into chat_rooms (name, is_open, created_by) values ('bob 예전 라운지 6', true, tests.id('bob'))$$, 'rate_limited:lounges');
select tests.expect_rows($$select public.create_chat_room('bob 그룹', null, null, false)$$, 1);
select tests.logout();
select tests.ok(not exists (select 1 from chat_rooms where name in ('bob 라운지 6', 'bob 예전 라운지 6')), '거부된 라운지는 안 남음');

-- carol(dave와 친구): 그룹 20개(함수 둘·예전 앱 섞어) → 21번째 그룹 거부, 라운지는 됨
select tests.login(tests.id('carol'));
select public.create_group_room('carol 그룹 ' || i, array[tests.id('dave')]) from generate_series(1, 10) i;
select public.create_chat_room('carol 방 ' || i, null, null, false) from generate_series(1, 9) i;
select tests.expect_rows($$insert into chat_rooms (name, created_by) values ('carol 예전 그룹', tests.id('carol'))$$, 1);
select tests.expect_error($$select public.create_group_room('carol 21번째', array[tests.id('dave')])$$, 'rate_limited:group_rooms');
select tests.expect_error($$select public.create_chat_room('carol 21번째 방', null, null, false)$$, 'rate_limited:group_rooms');
select tests.expect_rows($$select public.create_chat_room('carol 라운지', null, null, true)$$, 1);
select tests.logout();
select tests.ok(not exists (select 1 from chat_rooms where name in ('carol 21번째', 'carol 21번째 방')), '거부된 그룹은 안 남음');

-- 창: dave 라운지 4개는 1초 모자란 하루 전, 5개는 정확히 하루 전 → 하나만 더 (그룹도 같은 창)
insert into chat_rooms (name, created_by, is_open, is_anonymous, created_at)
  select 'dave 창 안 ' || i, tests.id('dave'), true, true, now() - interval '23 hours 59 minutes 59 seconds' from generate_series(1, 4) i
  union all select 'dave 경계 ' || i, tests.id('dave'), true, true, now() - interval '1 day' from generate_series(1, 5) i
  union all select 'dave 그룹 창 안 ' || i, tests.id('dave'), false, false, now() - interval '23 hours 59 minutes 59 seconds' from generate_series(1, 19) i;
select tests.login(tests.id('dave'));
select tests.expect_rows($$select public.create_chat_room('dave 다섯째', null, null, true)$$, 1);
select tests.expect_error($$select public.create_chat_room('dave 여섯째', null, null, true)$$, 'rate_limited:lounges');
select tests.expect_rows($$select public.create_chat_room('dave 그룹 20번째', null, null, false)$$, 1);
select tests.expect_error($$select public.create_chat_room('dave 그룹 21번째', null, null, false)$$, 'rate_limited:group_rooms');
-- 막혀야 함: 만든 시각을 직접 넣기 (컬럼 권한)
select tests.expect_error($$insert into chat_rooms (name, is_open, created_by, created_at) values ('과거 라운지', true, tests.id('dave'), now() - interval '2 days')$$, '42501');
select tests.logout();

-- 서비스 키는 제한 없음
insert into chat_rooms (name, created_by, is_open) select '서비스 라운지 ' || i, tests.id('dave'), true from generate_series(1, 6) i;
select tests.ok((select count(*) from chat_rooms where name like '서비스 라운지 %') = 6, '서비스 키 라운지 6개');

-------------------------------------------------------------------------------
-- 3. 멘션 알림은 글에 나온 순서로 5명까지 (답글·글 작성자 알림은 따로)
-------------------------------------------------------------------------------
select tests.create_user('m1'), tests.create_user('m2'), tests.create_user('m3'), tests.create_user('m4'),
  tests.create_user('m5'), tests.create_user('m6'), tests.create_user('m7');
insert into posts (id, author_id, city_id, category, content) values (tests.id('post'), tests.id('m7'), 'seoul', 'tip', 'm7 글');
update profiles set xp = 0;
select tests.login(tests.id('frank'));
-- 7명 → 앞 5명만, 글 작성자(m7)는 6번째 이후라 멘션 대신 comment 알림
insert into comments (post_id, author_id, content) values (tests.id('post'), tests.id('frank'), '@m1 @m2 @m3 @m4 @m5 @m6 @m7 모여라');
select tests.logout();
select tests.ok((select count(*) from notifications where type = 'mention') = 5, '멘션 알림 5개');
select tests.ok(pg_temp.n('m5', 'mention') = 1 and pg_temp.n('m6', 'mention') = 0, '앞 5명(m1~m5)만');
select tests.ok(pg_temp.n('m7', 'comment') = 1 and pg_temp.n('m7', 'mention') = 0, '글 작성자는 comment 알림');
-- 순서를 바꾸면 앞에 쓴 5명, 같은 이름 반복은 한 명
delete from notifications;
select tests.login(tests.id('frank'));
insert into comments (post_id, author_id, content) values (tests.id('post'), tests.id('frank'), '@m6 @m6 @m6 @m5 @m4 @m3 @m2 @m1');
select tests.logout();
select tests.ok((select count(*) from notifications where type = 'mention') = 5
  and pg_temp.n('m6', 'mention') = 1 and pg_temp.n('m2', 'mention') = 1 and pg_temp.n('m1', 'mention') = 0, '반복은 한 명, 앞 5명(m6~m2)');
-- 나 자신·답글 받는 사람·없는 이름은 5명에 안 들어감
delete from notifications;
select tests.login(tests.id('m1'));
insert into comments (post_id, author_id, content) values (tests.id('post'), tests.id('m1'), 'm1 댓글');
select tests.login(tests.id('frank'));
insert into comments (post_id, author_id, content, parent_id)
  values (tests.id('post'), tests.id('frank'), '@frank @m1 @nobody @m2 @m3 @m4 @m5 @m6', (select id from comments where content = 'm1 댓글'));
select tests.logout();
select tests.ok(pg_temp.n('m1', 'reply') = 1 and pg_temp.n('m1', 'mention') = 0, '답글 받는 사람은 reply 한 번');
select tests.ok((select count(*) from notifications where type = 'mention' and sender_id = tests.id('frank')) = 5
  and pg_temp.n('m6', 'mention') = 1 and pg_temp.n('frank', 'mention') = 0, '나머지 5명(m2~m6)');
-- 5명 이하는 예전처럼 모두
delete from notifications;
select tests.login(tests.id('frank'));
insert into comments (post_id, author_id, content) values (tests.id('post'), tests.id('frank'), '@m1 @m2');
select tests.logout();
select tests.ok((select count(*) from notifications where type = 'mention') = 2, '2명 → 2개');
-- 댓글 XP는 그대로 (댓글 4개 × 5)
select tests.ok((select xp from profiles where id = tests.id('frank')) = 20, '댓글 XP 그대로');

-------------------------------------------------------------------------------
-- 4. 친구 요청 알림: 같은 사람 → 같은 상대는 24시간에 1번 (UserProfileModal.tsx 요청·useFriends.ts 취소 모양)
-------------------------------------------------------------------------------
delete from notifications;
delete from friendships;
select tests.login(tests.id('alice'));
insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('bob'));
-- 취소했다 다시 보내기 두 번: 요청은 되지만 알림은 처음 한 번
select tests.expect_rows($$delete from friendships where user_id = tests.id('alice') and friend_id = tests.id('bob')$$, 1);
select tests.expect_rows($$insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('bob'))$$, 1);
select tests.expect_rows($$delete from friendships where user_id = tests.id('alice') and friend_id = tests.id('bob')$$, 1);
select tests.expect_rows($$insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('bob'))$$, 1);
-- 다른 상대(carol)에게는 알림
select tests.expect_rows($$insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('carol'))$$, 1);
-- 다른 사람(dave)이 bob에게 보낸 요청도 알림
select tests.login(tests.id('dave'));
select tests.expect_rows($$insert into friendships (user_id, friend_id) values (tests.id('dave'), tests.id('bob'))$$, 1);
select tests.logout();
select tests.ok((select count(*) from notifications where receiver_id = tests.id('bob') and sender_id = tests.id('alice') and type = 'friend_request') = 1, 'alice → bob 알림 1번');
select tests.ok(pg_temp.n('carol', 'friend_request') = 1 and pg_temp.n('bob', 'friend_request') = 2, 'carol 1번, bob은 alice·dave 각 1번');
-- 반대 방향(bob → alice)은 다른 짝: alice 요청을 bob이 거절(삭제)한 뒤 bob이 보내면 alice에게 알림
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from friendships where user_id = tests.id('alice') and friend_id = tests.id('bob')$$, 1);
select tests.expect_rows($$insert into friendships (user_id, friend_id) values (tests.id('bob'), tests.id('alice'))$$, 1);
select tests.logout();
select tests.ok(pg_temp.n('alice', 'friend_request') = 1, '반대 방향은 알림');
-- 막혀야 함: 받은 사람도 알림을 지울 수 없음 (지워서 다시 받게 할 수 없음)
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from notifications where receiver_id = tests.id('bob')$$, 0);
select tests.logout();
-- 창: 정확히 하루 전 알림은 안 셈 → 다시 알림, 1초 모자란 하루 전은 셈
update notifications set created_at = now() - interval '1 day' where receiver_id = tests.id('bob') and sender_id = tests.id('alice');
update notifications set created_at = now() - interval '23 hours 59 minutes 59 seconds' where receiver_id = tests.id('carol') and sender_id = tests.id('alice');
delete from friendships where user_id = tests.id('bob') and friend_id = tests.id('alice');
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('bob'))$$, 1);
select tests.expect_rows($$delete from friendships where user_id = tests.id('alice') and friend_id = tests.id('carol')$$, 1);
select tests.expect_rows($$insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('carol'))$$, 1);
select tests.logout();
select tests.ok((select count(*) from notifications where receiver_id = tests.id('bob') and sender_id = tests.id('alice')) = 2, '하루 지나면 다시 알림');
select tests.ok(pg_temp.n('carol', 'friend_request') = 1, '하루 안이면 알림 없음');
-- 수락은 알림 없음 (그대로)
select tests.login(tests.id('bob'));
update friendships set status = 'accepted' where user_id = tests.id('alice') and friend_id = tests.id('bob');
select tests.logout();
select tests.ok((select count(*) from notifications where receiver_id = tests.id('alice') and type <> 'friend_request') = 0, '수락 알림 없음');

rollback;
