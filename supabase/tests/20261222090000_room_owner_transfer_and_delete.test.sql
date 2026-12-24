-- 20261222090000_room_owner_transfer_and_delete: 다른 멤버가 있는 방장은 못 나감, 방장 넘기기(그룹: 고른 멤버 / 라운지: 가장 오래된 참여자 + 나가기),
--   방장만 방 삭제, 방이 지워지면(삭제·마지막 멤버 퇴장) 그 방 메시지도 삭제
begin;

-- 준비 (postgres): alice가 방장, bob·carol·erin은 멤버, dave는 어느 방에도 없음
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave'), tests.create_user('erin');
insert into chat_rooms (id, name, created_by, is_open, is_anonymous) values
  (tests.id('group'), '그룹', tests.id('alice'), false, false),
  (tests.id('lounge'), '라운지', tests.id('alice'), true, true),
  (tests.id('lonely'), '혼자 라운지', tests.id('alice'), true, true),
  (tests.id('solo'), '혼자 그룹', tests.id('alice'), false, false),
  (tests.id('doomed'), '지울 방', tests.id('alice'), false, false),
  (tests.id('other'), '다른 방', tests.id('bob'), false, false);
-- 라운지는 carol이 bob보다 먼저 들어옴 (넘겨받을 사람 = carol)
insert into room_members (room_id, user_id, joined_at) values
  (tests.id('group'), tests.id('alice'), '2026-01-01'), (tests.id('group'), tests.id('bob'), '2026-01-02'),
  (tests.id('group'), tests.id('carol'), '2026-01-03'), (tests.id('group'), tests.id('erin'), '2026-01-04'),
  (tests.id('lounge'), tests.id('alice'), '2026-01-01'), (tests.id('lounge'), tests.id('bob'), '2026-01-05'),
  (tests.id('lounge'), tests.id('carol'), '2026-01-03'),
  (tests.id('lonely'), tests.id('alice'), '2026-01-01'),
  (tests.id('solo'), tests.id('alice'), '2026-01-01'),
  (tests.id('doomed'), tests.id('alice'), '2026-01-01'), (tests.id('doomed'), tests.id('bob'), '2026-01-02'),
  (tests.id('other'), tests.id('bob'), '2026-01-01'), (tests.id('other'), tests.id('alice'), '2026-01-02');
insert into friendships (user_id, friend_id, status) values (tests.id('alice'), tests.id('bob'), 'accepted'); -- 1:1 DM은 친구끼리 (20261224130000)

-- 메시지 (앱처럼 로그인해서)
select tests.login(tests.id('alice'));
insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values
  (tests.id('alice'), 'solo m', false, null, tests.id('solo')),
  (tests.id('alice'), 'doomed a', false, null, tests.id('doomed')),
  (tests.id('alice'), 'other a', false, null, tests.id('other'));
insert into direct_messages (sender_id, content, is_anonymous, nickname, receiver_id) values (tests.id('alice'), 'DM', false, null, tests.id('bob'));
select tests.login(tests.id('bob'));
insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values
  (tests.id('bob'), 'doomed b', false, null, tests.id('doomed')),
  (tests.id('bob'), 'other b', false, null, tests.id('other'));
select tests.login(tests.id('carol'));
insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values (tests.id('carol'), 'lounge c', true, '여행자', tests.id('lounge'));
select tests.logout();

-- 1. 방장 나가기 차단: 다른 멤버가 있으면 0행 (그룹·라운지)
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from room_members where room_id = tests.id('group') and user_id = tests.id('alice')$$, 0);
select tests.expect_rows($$delete from room_members where room_id = tests.id('lounge') and user_id = tests.id('alice')$$, 0);
-- 일반 멤버는 나갈 수 있음 (useMessages.ts handleLeaveChat 모양)
select tests.login(tests.id('erin'));
select tests.expect_rows($$delete from room_members where room_id = tests.id('group') and user_id = tests.id('erin')$$, 1);
-- 막혀야 함: 남의 멤버십은 못 지움
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from room_members where room_id = tests.id('group') and user_id = tests.id('carol')$$, 0);
-- anon은 아무것도 못 지움
select tests.login_anon();
select tests.expect_rows($$delete from room_members where room_id = tests.id('group')$$, 0);
select tests.logout();
select tests.ok((select count(*) from room_members where room_id = tests.id('group')) = 3, '그룹: alice·bob·carol 남음');
select tests.ok((select count(*) from room_members where room_id = tests.id('lounge')) = 3, '라운지: 그대로 3명');

-- 2. 혼자 남은 방장의 나가기 → 방·메시지 삭제 (기존 트리거 + 새 메시지 정리 트리거)
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from room_members where room_id = tests.id('solo') and user_id = tests.id('alice')$$, 1);
select tests.logout();
select tests.ok(not exists (select 1 from chat_rooms where id = tests.id('solo')), '혼자 남은 방장이 나가면 방 삭제');
select tests.ok(not exists (select 1 from direct_messages where room_id = tests.id('solo')), '그 방 메시지도 삭제');

-- 3. 그룹 넘기기
select tests.login(tests.id('alice'));
-- 막혀야 함: 멤버 아닌 사람·나간 사람·본인·대상 없음
select tests.expect_error($$select transfer_room_owner(tests.id('group'), tests.id('dave'))$$, 'another member');
select tests.expect_error($$select transfer_room_owner(tests.id('group'), tests.id('erin'))$$, 'another member');
select tests.expect_error($$select transfer_room_owner(tests.id('group'), tests.id('alice'))$$, 'another member');
select tests.expect_error($$select transfer_room_owner(tests.id('group'))$$, 'another member');
-- 막혀야 함: 없는 방
select tests.expect_error($$select transfer_room_owner(gen_random_uuid(), tests.id('bob'))$$, '42501');
-- 막혀야 함: 방장 아닌 멤버(carol)·비멤버(dave)가 넘기기
select tests.login(tests.id('carol'));
select tests.expect_error($$select transfer_room_owner(tests.id('group'), tests.id('carol'))$$, '42501');
select tests.login(tests.id('dave'));
select tests.expect_error($$select transfer_room_owner(tests.id('group'), tests.id('dave'))$$, '42501');
select tests.login_anon();
select tests.expect_error($$select transfer_room_owner(tests.id('group'), tests.id('bob'))$$, 'permission denied for function');
-- 여전히 created_by 직접 UPDATE는 권한 오류 (방장이어도)
select tests.login(tests.id('alice'));
select tests.expect_error($$update chat_rooms set created_by = tests.id('bob') where id = tests.id('group')$$, 'permission denied for table chat_rooms');
select tests.logout();
select tests.ok((select created_by = tests.id('alice') from chat_rooms where id = tests.id('group')), '거부된 넘기기는 방장을 바꾸지 않음');

-- 성공: alice → bob
select tests.login(tests.id('alice'));
select transfer_room_owner(tests.id('group'), tests.id('bob'));
select tests.logout();
select tests.ok((select created_by = tests.id('bob') from chat_rooms where id = tests.id('group')), '그룹 방장이 bob으로');
select tests.ok((select count(*) from room_members where room_id = tests.id('group')) = 3, '그룹 넘기기는 아무도 내보내지 않음');
-- 새 방장만 설정 UPDATE (옛 방장은 0행)
select tests.login(tests.id('alice'));
select tests.expect_rows($$update chat_rooms set name = '옛 방장' where id = tests.id('group')$$, 0);
select tests.expect_error($$select transfer_room_owner(tests.id('group'), tests.id('alice'))$$, '42501');
select tests.login(tests.id('bob'));
select tests.expect_rows($$update chat_rooms set name = '새 방장' where id = tests.id('group')$$, 1);
-- 이제 bob이 못 나가고, 옛 방장 alice는 일반 멤버로 나감
select tests.expect_rows($$delete from room_members where room_id = tests.id('group') and user_id = tests.id('bob')$$, 0);
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from room_members where room_id = tests.id('group') and user_id = tests.id('alice')$$, 1);
select tests.logout();
select tests.ok((select name = '새 방장' and created_by = tests.id('bob') from chat_rooms where id = tests.id('group')), '그룹은 bob 방장으로 남음');

-- 4. 라운지: 가장 오래 있던 참여자에게 넘기고 나가기 (방장이 사람을 고르지 않음)
select tests.login(tests.id('alice'));
-- 막혀야 함: 라운지에서 대상을 지정
select tests.expect_error($$select transfer_room_owner(tests.id('lounge'), tests.id('bob'))$$, '22023');
select tests.login(tests.id('bob'));
select tests.expect_error($$select transfer_room_owner(tests.id('lounge'))$$, '42501');
-- 엣지: 다른 참여자가 없으면 거부하고 그대로
select tests.login(tests.id('alice'));
select tests.expect_error($$select transfer_room_owner(tests.id('lonely'))$$, 'another member');
select tests.logout();
select tests.ok((select created_by = tests.id('alice') from chat_rooms where id = tests.id('lonely'))
  and exists (select 1 from room_members where room_id = tests.id('lonely') and user_id = tests.id('alice')), '혼자 라운지는 그대로');
-- 성공
select tests.login(tests.id('alice'));
select transfer_room_owner(tests.id('lounge'));
select tests.logout();
select tests.ok((select created_by = tests.id('carol') from chat_rooms where id = tests.id('lounge')), '라운지 방장은 가장 먼저 들어온 carol');
select tests.ok(not exists (select 1 from room_members where room_id = tests.id('lounge') and user_id = tests.id('alice')), '넘긴 alice는 라운지에서 나감');
select tests.ok(exists (select 1 from room_members where room_id = tests.id('lounge') and user_id = tests.id('bob')), 'bob은 그대로');
select tests.ok(exists (select 1 from direct_messages where room_id = tests.id('lounge')), '라운지 메시지는 그대로');

-- 5. 방 삭제: 방장만
select tests.login(tests.id('bob'));
select tests.expect_error($$select delete_room(tests.id('doomed'))$$, '42501');
select tests.login(tests.id('dave'));
select tests.expect_error($$select delete_room(tests.id('doomed'))$$, '42501');
select tests.login_anon();
select tests.expect_error($$select delete_room(tests.id('doomed'))$$, 'permission denied for function');
select tests.login(tests.id('alice'));
-- 막혀야 함: 방장도 테이블을 직접 지우지는 못함 (함수로만)
select tests.expect_rows($$delete from chat_rooms where id = tests.id('doomed')$$, 0);
-- 엣지: 없는 방
select tests.expect_error($$select delete_room(gen_random_uuid())$$, '42501');
select tests.logout();
select tests.ok((select count(*) from direct_messages where room_id = tests.id('doomed')) = 2, '거부된 삭제는 메시지를 지우지 않음');

select tests.login(tests.id('alice'));
select delete_room(tests.id('doomed'));
select tests.logout();
select tests.ok(not exists (select 1 from chat_rooms where id = tests.id('doomed')), '방 삭제');
select tests.ok(not exists (select 1 from room_members where room_id = tests.id('doomed')), '멤버 모두 삭제');
select tests.ok(not exists (select 1 from direct_messages where room_id = tests.id('doomed')), '메시지 모두 삭제 (남이 보낸 것 포함)');
select tests.ok((select count(*) from direct_messages where room_id = tests.id('other')) = 2, '다른 방 메시지는 그대로');
select tests.ok(exists (select 1 from direct_messages where content = 'DM' and room_id is null), 'DM은 그대로');

-- 넘겨받은 방장(carol)이 라운지 삭제 → 익명 작성자 기록도 같이 삭제
select tests.login(tests.id('carol'));
select delete_room(tests.id('lounge'));
select tests.logout();
select tests.ok(not exists (select 1 from direct_messages where room_id = tests.id('lounge')), '라운지 메시지 삭제');
select tests.ok(not exists (select 1 from anonymous_message_senders where room_id = tests.id('lounge')), '라운지 익명 작성자 기록 삭제');

rollback;
