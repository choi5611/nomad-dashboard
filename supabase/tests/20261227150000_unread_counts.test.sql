-- 20261227150000_unread_counts: 안 읽음 수를 서버가 셈. 방은 읽은 시각(없으면 들어온 시각) 뒤 남의 메시지(내 익명 메시지 빼고),
--   1:1은 친구가 보낸 것만, 지운 것 빼고, 99에서 멈춤. 읽음 기록은 내가 멤버인 방·친구에게만, 남은 못 봄
--   이 트랜잭션 안에서는 now()가 하나라 '읽은 뒤'는 postgres로 읽은 시각을 앞으로 옮겨 만든다
begin;

create function pg_temp.counts(who text) returns text language plpgsql as $$
declare r text;
begin
  perform tests.login(tests.id(who));
  select coalesce(string_agg(l, ',' order by l), '') into r from (
    select u.kind || ':' || coalesce((select name from public.chat_rooms where chat_rooms.id = u.id),
      (select n.who from unnest(array['alice', 'bob', 'carol', 'dave']) n(who) where tests.id(n.who) = u.id)) || '=' || u.n as l
    from public.my_unread_counts() u) x;
  perform tests.logout();
  return r;
end $$;
create function pg_temp.mark(who text, kind text, target uuid) returns void language plpgsql as $$
begin
  perform tests.login(tests.id(who));
  perform public.mark_chat_read(kind, target);
  perform tests.logout();
end $$;

-- 준비 (postgres): alice·bob 친구, dave는 모르는 사람. 그룹 G·라운지 L에 alice(하루 전 입장)·carol
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave');
insert into friendships (user_id, friend_id, status) values (tests.id('alice'), tests.id('bob'), 'accepted'), (tests.id('alice'), tests.id('carol'), 'pending');
insert into chat_rooms (name, created_by, is_open, is_anonymous, created_at) values
  ('G', tests.id('alice'), false, false, now() - interval '3 days'), ('L', tests.id('alice'), true, true, now() - interval '3 days');
insert into room_members (room_id, user_id, joined_at) select tests.room(r), tests.id(u), now() - interval '1 day'
  from unnest(array['G', 'L']) r, unnest(array['alice', 'carol']) u;
-- 1:1: bob→alice 3개(하나는 지움), 모르는 dave→alice 1개, 친구 요청만 한 carol→alice 1개, alice→bob 1개
insert into direct_messages (sender_id, receiver_id, content, created_at, deleted_at) values
  (tests.id('bob'), tests.id('alice'), 'b1', now() - interval '10 minutes', null),
  (tests.id('bob'), tests.id('alice'), 'b2', now() - interval '9 minutes', null),
  (tests.id('bob'), tests.id('alice'), 'b3 지움', now() - interval '8 minutes', now()),
  (tests.id('dave'), tests.id('alice'), 'd1', now() - interval '8 minutes', null),
  (tests.id('carol'), tests.id('alice'), 'c1', now() - interval '8 minutes', null),
  (tests.id('alice'), tests.id('bob'), 'a1', now() - interval '7 minutes', null);
-- 그룹: 들어오기 전 carol 1개(안 셈), 들어온 뒤 carol 2개 + alice 1개
insert into direct_messages (sender_id, room_id, content, created_at) values
  (tests.id('carol'), tests.room('G'), 'g 입장 전', now() - interval '2 days'),
  (tests.id('carol'), tests.room('G'), 'g1', now() - interval '6 minutes'),
  (tests.id('carol'), tests.room('G'), 'g2', now() - interval '5 minutes'),
  (tests.id('alice'), tests.room('G'), 'g 내 것', now() - interval '5 minutes');
-- 라운지: carol 익명 2개, alice 익명 1개 (앱처럼 로그인해서, 실제 작성자는 서버가 따로 적음)
select tests.login(tests.id('carol'));
insert into direct_messages (room_id, content, is_anonymous, nickname) select tests.room('L'), t, true, '익명' from unnest(array['l1', 'l2']) t;
select tests.login(tests.id('alice'));
insert into direct_messages (room_id, content, is_anonymous, nickname) values (tests.room('L'), 'l 내 것', true, '익명');
select tests.logout();

-------------------------------------------------------------------------------
-- 1. 처음: 방은 들어온 뒤 남의 것, 1:1은 친구 것만(지운 것·모르는 사람·요청만 한 사람 빼고)
-------------------------------------------------------------------------------
select tests.ok(pg_temp.counts('alice') = 'dm:bob=2,room:G=2,room:L=2', 'alice 처음: ' || pg_temp.counts('alice'));
-- bob은 alice가 보낸 1개, carol은 그룹 g 내 것 + 라운지 l 내 것 (자기 것 빼고)
select tests.ok(pg_temp.counts('bob') = 'dm:alice=1', 'bob: ' || pg_temp.counts('bob'));
select tests.ok(pg_temp.counts('carol') = 'room:G=1,room:L=1', 'carol: ' || pg_temp.counts('carol'));

-------------------------------------------------------------------------------
-- 2. 읽으면 0, 그 뒤 온 것만 다시 셈, 남의 읽음에는 영향 없음
-------------------------------------------------------------------------------
select pg_temp.mark('alice', 'dm', tests.id('bob'));
select pg_temp.mark('alice', 'room', tests.room('G'));
select tests.ok(pg_temp.counts('alice') = 'room:L=2', 'alice 읽은 뒤: ' || pg_temp.counts('alice'));
select tests.ok(pg_temp.counts('carol') = 'room:G=1,room:L=1', 'carol은 그대로');
-- 읽은 시각을 7분 30초 전으로 옮기면: bob 메시지는 그 전이라 0, 그룹은 g1·g2(6·5분 전) 2개
update private.chat_reads set last_read_at = now() - interval '7 minutes 30 seconds' where user_id = tests.id('alice');
select tests.ok(pg_temp.counts('alice') = 'room:G=2,room:L=2', '읽은 뒤 온 것만: ' || pg_temp.counts('alice'));
-- 경계: g2(5분 전)와 같은 시각에 읽었으면 읽은 것, 1초 전에 읽었으면 g2 하나 안 읽음
update private.chat_reads set last_read_at = now() - interval '5 minutes' where user_id = tests.id('alice') and kind = 'room';
select tests.ok(pg_temp.counts('alice') = 'room:L=2', '같은 시각은 읽음: ' || pg_temp.counts('alice'));
update private.chat_reads set last_read_at = now() - interval '5 minutes 1 second' where user_id = tests.id('alice') and kind = 'room';
select tests.ok(pg_temp.counts('alice') = 'room:G=1,room:L=2', '1초 전에 읽음: ' || pg_temp.counts('alice'));

-- 99에서 멈춤
insert into direct_messages (sender_id, room_id, content) select tests.id('carol'), tests.room('G'), 'many ' || i from generate_series(1, 120) i;
select tests.ok(pg_temp.counts('alice') = 'room:G=99,room:L=2', '99에서 멈춤: ' || pg_temp.counts('alice'));

-- 나갔다 다시 들어오면: 읽음 기록이 남아 있어도 다시 들어온 뒤 것만 (그 사이 메시지는 볼 수 없음)
select pg_temp.mark('carol', 'room', tests.room('G'));
update private.chat_reads set last_read_at = now() - interval '2 hours' where user_id = tests.id('carol') and target_id = tests.room('G');
delete from room_members where room_id = tests.room('G') and user_id = tests.id('carol');
insert into direct_messages (sender_id, room_id, content, created_at) values (tests.id('alice'), tests.room('G'), '나간 사이', now() - interval '1 hour');
insert into room_members (room_id, user_id, joined_at) values (tests.room('G'), tests.id('carol'), now() - interval '30 minutes');
-- G는 다시 들어온 뒤 alice의 'g 내 것'(5분 전) 하나만, '나간 사이'(1시간 전)는 안 셈
select tests.ok(pg_temp.counts('carol') = 'room:G=1,room:L=1', '다시 들어오면 그 사이 것은 안 셈: ' || pg_temp.counts('carol'));

-------------------------------------------------------------------------------
-- 3. 막혀야 함: 멤버 아닌 방·친구 아닌 사람·틀린 종류는 기록 안 함, 기록은 API로 못 읽음, 로그인 안 하면 못 부름
-------------------------------------------------------------------------------
select pg_temp.mark('bob', 'room', tests.room('G'));
select pg_temp.mark('alice', 'dm', tests.id('dave'));
select pg_temp.mark('alice', 'dm', tests.id('carol'));
select pg_temp.mark('alice', 'city', tests.room('G'));
select tests.ok((select count(*) from private.chat_reads where user_id <> tests.id('carol')) = 2, '기록은 alice의 bob·G 둘뿐');
select tests.login(tests.id('alice'));
select tests.expect_error($$select * from private.chat_reads$$, '42501');
select tests.login_anon();
select tests.expect_error($$select * from public.my_unread_counts()$$, '42501');
select tests.expect_error($$select public.mark_chat_read('room', gen_random_uuid())$$, '42501');
select tests.logout();
-- 탈퇴하면 기록도 지움
delete from auth.users where id = tests.id('alice');
select tests.ok((select count(*) from private.chat_reads where user_id = tests.id('alice')) = 0, '탈퇴하면 기록 없음');
select tests.ok((select count(*) from private.chat_reads where user_id = tests.id('carol')) = 1, '남의 기록은 그대로');

rollback;
