-- 20261231030000_message_single_target: 메시지는 받는 사람과 방 중 정확히 하나
begin;

create function pg_temp.msg(sender uuid, receiver uuid, room uuid, anon boolean) returns text language sql as $$
  select format('insert into direct_messages (sender_id, receiver_id, room_id, content, is_anonymous) values (%L, %L, %L, %L, %L)', sender, receiver, room, '안녕', anon)
$$;

-- alice·bob은 친구이고 그룹 G·라운지 L의 멤버, carol은 아무 사이도 아니고 방에도 없음, dave는 alice를 차단
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave');
insert into friendships (user_id, friend_id, status) values (tests.id('alice'), tests.id('bob'), 'accepted');
insert into user_blocks (blocker_id, blocked_id) values (tests.id('dave'), tests.id('alice'));
insert into chat_rooms (id, name, created_by, is_open, is_anonymous) values
  (tests.id('G'), 'G', tests.id('alice'), false, false), (tests.id('L'), 'L', tests.id('alice'), true, true);
insert into room_members (room_id, user_id)
  select r, tests.id(u) from unnest(array[tests.id('G'), tests.id('L')]) r, unnest(array['alice', 'bob']) u;

-- 1. 방 메시지에 받는 사람을 같이 채우면 막힘: 모르는 사람·차단한 사람·친구, 그룹·라운지 익명(sender_id 있든 없든)
select tests.login(tests.id('alice'));
select tests.expect_error(pg_temp.msg(tests.id('alice'), tests.id(u), tests.id('G'), false), 'dm_single_target') from unnest(array['carol', 'dave', 'bob', 'alice']) u;
select tests.expect_error(pg_temp.msg(tests.id('alice'), tests.id(u), tests.id('L'), true), 'dm_single_target') from unnest(array['carol', 'dave', 'bob']) u;
select tests.expect_error(pg_temp.msg(null, tests.id('carol'), tests.id('L'), true), 'dm_single_target');

-- 2. 원래 되던 것은 그대로: 친구에게 1:1, 그룹, 라운지 익명
select tests.expect_rows(pg_temp.msg(tests.id('alice'), tests.id('bob'), null, false), 1);
select tests.expect_rows(pg_temp.msg(tests.id('alice'), null, tests.id('G'), false), 1);
select tests.expect_rows(pg_temp.msg(tests.id('alice'), null, tests.id('L'), true), 1);

-- 3. 원래 막히던 것도 그대로: 모르는 사람에게 1:1, 멤버가 아닌 방
select tests.expect_error(pg_temp.msg(tests.id('alice'), tests.id('carol'), null, false), 'row-level security');
select tests.login(tests.id('carol'));
select tests.expect_error(pg_temp.msg(tests.id('carol'), null, tests.id('G'), false), 'row-level security');
select tests.expect_error(pg_temp.msg(tests.id('carol'), tests.id('alice'), tests.id('G'), false), 'row-level security');
select tests.logout();

-- 4. 권한 규칙을 지나치는 서버 쪽에서도 둘 다·둘 다 없음은 막힘, 이미 있는 행을 고쳐도 막힘
select tests.expect_error(pg_temp.msg(tests.id('alice'), tests.id('bob'), tests.id('G'), false), 'dm_single_target');
select tests.expect_error(pg_temp.msg(tests.id('alice'), null, null, false), 'dm_single_target');
select tests.expect_error(format('update direct_messages set receiver_id = %L where room_id = %L', tests.id('bob'), tests.id('G')), 'dm_single_target');
select tests.ok((select count(*) from direct_messages) = 3, '들어간 것은 2번의 세 개뿐');

-- 5. 탈퇴해도 제약에 안 걸림: 방 메시지는 보낸 사람만 비워 남고 1:1은 지워짐
select tests.login(tests.id('alice'));
select public.delete_my_account((select username from profiles where id = tests.id('alice')));
select tests.logout();
select tests.ok((select count(*) from auth.users where id = tests.id('alice')) = 0, '탈퇴됨');
select tests.ok((select count(*) from direct_messages where room_id is not null and sender_id is null) = 2
            and (select count(*) from direct_messages) = 2, '방 메시지 둘만 남음');

rollback;
