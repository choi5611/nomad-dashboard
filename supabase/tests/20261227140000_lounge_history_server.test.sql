-- 20261227140000_lounge_history_server: 라운지는 방장이면 전부, 멤버는 들어온 시각 1시간 전부터만 (경계 포함). 실명 그룹은 들어온 뒤부터 그대로
--   이 트랜잭션 안에서는 now()가 하나라 지난 시각은 postgres로 joined_at·created_at을 옮겨 만든다
begin;

-- 준비 (postgres): owner의 라운지 L·그룹 G, member는 둘 다 2시간 전에 들어옴, outsider는 아무 데도 없음
select tests.create_user('owner'), tests.create_user('member'), tests.create_user('outsider');
insert into chat_rooms (name, created_by, is_open, is_anonymous, created_at) values
  ('L', tests.id('owner'), true, true, now() - interval '1 day'), ('G', tests.id('owner'), false, false, now() - interval '1 day');
insert into room_members (room_id, user_id, joined_at) values
  (tests.room('L'), tests.id('owner'), now() - interval '1 day'), (tests.room('G'), tests.id('owner'), now() - interval '1 day'),
  (tests.room('L'), tests.id('member'), now() - interval '2 hours'), (tests.room('G'), tests.id('member'), now() - interval '2 hours');
-- 라운지 익명 메시지는 앱처럼 로그인해서 보내고(실제 작성자는 서버가 따로 적음), 시각만 postgres로 옮김
select tests.login(tests.id('owner'));
insert into direct_messages (room_id, content, is_anonymous, nickname)
  select tests.room('L'), t, true, '익명' from unnest(array['L 4시간 전', 'L 3시간 1초 전', 'L 정확히 3시간 전', 'L 1시간 전']) t;
select tests.logout();
update direct_messages d set created_at = now() - v.age from (values
    ('L 4시간 전', interval '4 hours'), ('L 3시간 1초 전', interval '3 hours 1 second'),
    ('L 정확히 3시간 전', interval '3 hours'), ('L 1시간 전', interval '1 hour')) v(t, age)
  where d.content = v.t;
insert into direct_messages (sender_id, room_id, content, created_at)
  select tests.id('owner'), tests.room('G'), t, now() - age from (values
    ('G 2시간 1초 전', interval '2 hours 1 second'), ('G 정확히 2시간 전', interval '2 hours')) v(t, age);

create function pg_temp.seen(room text) returns text language sql as $$
  select coalesce(string_agg(content, ',' order by created_at), '') from public.direct_messages where room_id = tests.room(room)
$$;

-- 멤버: 라운지는 들어온 시각(2시간 전) 1시간 전, 즉 3시간 전부터(경계 포함). 그룹은 들어온 뒤부터(경계 포함, 1시간 여유 없음)
select tests.login(tests.id('member'));
select tests.ok(pg_temp.seen('L') = 'L 정확히 3시간 전,L 1시간 전', '멤버 라운지: 3시간 전부터');
select tests.ok(pg_temp.seen('G') = 'G 정확히 2시간 전', '멤버 그룹: 들어온 뒤부터');
-- 방장: 라운지 전부
select tests.login(tests.id('owner'));
select tests.ok(pg_temp.seen('L') = 'L 4시간 전,L 3시간 1초 전,L 정확히 3시간 전,L 1시간 전', '방장 라운지: 전부');
-- 멤버 아님·로그인 안 함: 아무것도
select tests.login(tests.id('outsider'));
select tests.ok(pg_temp.seen('L') = '' and pg_temp.seen('G') = '', '멤버 아님: 없음');
select tests.login_anon();
select tests.ok(pg_temp.seen('L') = '' and pg_temp.seen('G') = '', '로그인 안 함: 없음');
select tests.logout();

-- 방장을 넘기면 새 방장이 전부 보고, 예전 방장은 멤버가 아니게 됨(라운지 넘기기는 나감)
select tests.login(tests.id('owner'));
select public.transfer_room_owner(tests.room('L'));
select tests.ok(pg_temp.seen('L') = '', '넘긴 예전 방장: 없음');
select tests.login(tests.id('member'));
select tests.ok(pg_temp.seen('L') = 'L 4시간 전,L 3시간 1초 전,L 정확히 3시간 전,L 1시간 전', '새 방장: 전부');
select tests.logout();

rollback;
