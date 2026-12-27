-- 20261222090100_group_history_after_join: 실명 그룹 메시지는 내가 들어온 시각(room_members.joined_at, 같은 시각 포함) 이후 것만 보임
--   라운지(익명)·DM은 그대로. 이 트랜잭션 안에서는 now()가 하나라, 지난 시각은 postgres로 joined_at·created_at을 옮겨 만든다
begin;

-- 준비 (postgres): alice는 그룹·라운지 개설자, bob·carol은 alice의 친구, dave는 모르는 사람, erin은 라운지에 스스로 들어오는 사람
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave'), tests.create_user('erin');
insert into friendships (user_id, friend_id, status) values
  (tests.id('alice'), tests.id('bob'), 'accepted'),
  (tests.id('alice'), tests.id('carol'), 'accepted');

-- alice: 그룹·라운지를 만들고 들어감, carol 초대, 초대 전 메시지·DM
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into chat_rooms (name, created_by) values ('그룹', tests.id('alice'))$$, 1);
select tests.expect_rows($$insert into chat_rooms (name, description, tags, is_open, is_anonymous, created_by) values ('라운지', null, '{}', true, true, tests.id('alice'))$$, 1);
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('그룹'), tests.id('alice')), (tests.room('라운지'), tests.id('alice')), (tests.room('그룹'), tests.id('carol'))$$, 3);
select tests.expect_rows($$insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values (tests.id('alice'), '초대 전', false, null, tests.room('그룹'))$$, 1);
select tests.expect_rows($$insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values (tests.id('alice'), '라운지 전', true, '여행자', tests.room('라운지'))$$, 1);
select tests.expect_rows($$insert into direct_messages (sender_id, content, is_anonymous, nickname, receiver_id) values (tests.id('alice'), 'DM 예전', false, null, tests.id('bob'))$$, 1);
-- carol: 보내고 나감 (useMessages.ts handleLeaveChat 모양)
select tests.login(tests.id('carol'));
select tests.expect_rows($$insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values (tests.id('carol'), 'carol 나가기 전', false, null, tests.room('그룹'))$$, 1);
select tests.expect_rows($$delete from room_members where room_id = tests.room('그룹') and user_id = tests.id('carol')$$, 1);
-- erin: 공개 라운지에 스스로 입장
select tests.login(tests.id('erin'));
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('라운지'), tests.id('erin'))$$, 1);
select tests.logout();
-- 시각 (postgres): alice는 3일 전부터 멤버, 위 메시지는 2일 전, DM은 5일 전 (erin은 지금 라운지에 들어옴)
update room_members set joined_at = now() - interval '3 days' where user_id = tests.id('alice');
update direct_messages set created_at = now() - interval '2 days' where content in ('초대 전', 'carol 나가기 전', '라운지 전');
update direct_messages set created_at = now() - interval '5 days' where content = 'DM 예전';

-- alice: bob 초대(1일 전으로 옮김), carol 다시 초대(지금), 그 뒤 메시지
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('그룹'), tests.id('bob')), (tests.room('그룹'), tests.id('carol')) on conflict (room_id, user_id) do nothing$$, 2);
select tests.expect_rows($$insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values (tests.id('alice'), '경계', false, null, tests.room('그룹')), (tests.id('alice'), '초대 후', false, null, tests.room('그룹')), (tests.id('alice'), '다시 들어온 뒤', false, null, tests.room('그룹'))$$, 3);
select tests.logout();
update room_members set joined_at = now() - interval '1 day' where user_id = tests.id('bob');
-- '경계'는 bob이 들어온 시각과 정확히 같음, '다시 들어온 뒤'는 carol이 다시 들어온 시각(now())과 같음
update direct_messages set created_at = now() - interval '1 day' where content = '경계';
update direct_messages set created_at = now() - interval '12 hours' where content = '초대 후';
select tests.ok((select joined_at from room_members where user_id = tests.id('bob')) = (select created_at from direct_messages where content = '경계'), '경계 메시지 시각 = bob 입장 시각');

-- bob (나중에 초대됨): 초대 전 대화는 안 보임
select tests.login(tests.id('bob'));
select tests.expect_rows($$select 1 from direct_messages where content = '초대 전'$$, 0);
select tests.expect_rows($$select 1 from direct_messages where content = 'carol 나가기 전'$$, 0);
-- 초대 후·경계 시각은 보임
select tests.expect_rows($$select 1 from direct_messages where content = '경계'$$, 1);
select tests.expect_rows($$select 1 from direct_messages where content = '초대 후'$$, 1);
select tests.expect_rows($$select 1 from direct_messages where room_id = tests.room('그룹')$$, 3);
-- 앱처럼 epoch부터 시간순으로 조회해도 서버가 거른 것만 (useInfiniteMessages.ts 모양)
select tests.ok((select array_agg(content order by created_at desc) from (select content, created_at from direct_messages where room_id = tests.room('그룹') and created_at >= 'epoch' order by created_at desc limit 30) p)
  = array['다시 들어온 뒤', '초대 후', '경계'], 'bob의 그룹 기록 = 들어온 뒤 3개');
-- DM은 그대로 (그룹보다 오래된 DM도 당사자는 보임), 들어가지 않은 라운지는 그대로 안 보임
select tests.expect_rows($$select 1 from direct_messages where content = 'DM 예전'$$, 1);
select tests.expect_rows($$select 1 from direct_messages where content = '라운지 전'$$, 0);
-- 들어온 시각·메시지 시각은 클라이언트가 못 바꿈
select tests.expect_error($$update room_members set joined_at = now() - interval '10 years' where user_id = tests.id('bob')$$, 'permission denied for table room_members');
select tests.expect_error($$insert into room_members (room_id, user_id, joined_at) values (tests.room('라운지'), tests.id('bob'), 'epoch')$$, 'permission denied for table room_members');
select tests.expect_rows($$update direct_messages set created_at = now() where room_id = tests.room('그룹')$$, 0);
select tests.expect_error($$insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id, created_at) values (tests.id('bob'), '과거로', false, null, tests.room('그룹'), 'epoch')$$, 'permission denied for table direct_messages');

-- alice (처음부터 멤버, 방장): 전부 보임
select tests.login(tests.id('alice'));
select tests.expect_rows($$select 1 from direct_messages where room_id = tests.room('그룹')$$, 5);
select tests.expect_rows($$select 1 from direct_messages where content = 'DM 예전'$$, 1);

-- carol (나갔다 다시 들어옴): 다시 들어온 뒤만 (나가기 전 자기 메시지도 안 보임, 같은 시각 메시지는 보임)
select tests.login(tests.id('carol'));
select tests.expect_rows($$select 1 from direct_messages where content = 'carol 나가기 전'$$, 0);
select tests.expect_rows($$select 1 from direct_messages where content = '초대 후'$$, 0);
select tests.expect_rows($$select 1 from direct_messages where room_id = tests.room('그룹')$$, 1);
select tests.expect_rows($$select 1 from direct_messages where content = '다시 들어온 뒤'$$, 1);

-- erin (라운지에 지금 들어옴): 이틀 전 라운지 메시지는 안 보임 (20261227140000부터 서버도 '들어오기 1시간 전부터'), 그룹도 안 보임
select tests.login(tests.id('erin'));
select tests.expect_rows($$select 1 from direct_messages where content = '라운지 전'$$, 0);
select tests.expect_rows($$select 1 from direct_messages where room_id = tests.room('그룹')$$, 0);

-- 멤버도 당사자도 아닌 사람·anon: 아무것도 못 봄
select tests.login(tests.id('dave'));
select tests.expect_rows($$select 1 from direct_messages$$, 0);
select tests.login_anon();
select tests.expect_rows($$select 1 from direct_messages$$, 0);
select tests.logout();

rollback;
