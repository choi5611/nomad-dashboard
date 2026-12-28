-- 20261221233000_lounge_privacy: 방의 익명 여부(is_anonymous, 만들 때 고정)와 라운지 목록 노출(is_open) 분리
--   라운지는 숨김/보임 전환, 실명 그룹은 목록 노출 불가, 메시지 익명은 서버가 방 값으로 정함, 남을 넣는 초대는 실명 그룹에서 친구만
begin;

-- 준비 (postgres): alice는 개설자, bob·dave는 alice의 수락된 친구(방향 다름), erin은 대기 중 요청, carol은 모르는 사람, frank는 bob의 친구
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'),
  tests.create_user('dave'), tests.create_user('erin'), tests.create_user('frank');
insert into friendships (user_id, friend_id, status) values
  (tests.id('alice'), tests.id('bob'), 'accepted'),
  (tests.id('dave'), tests.id('alice'), 'accepted'),
  (tests.id('alice'), tests.id('erin'), 'pending'),
  (tests.id('bob'), tests.id('frank'), 'accepted');

-- 방 만들기 (CreateChatModal.tsx: 라운지는 is_open·is_anonymous 둘 다 true, useFriends.ts: 그룹은 name·created_by만)
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into chat_rooms (name, description, tags, is_open, is_anonymous, created_by) values ('라운지', null, '{}', true, true, tests.id('alice')) returning id, name, is_anonymous$$, 1);
select tests.expect_rows($$insert into chat_rooms (name, description, tags, is_open, is_anonymous, created_by) values ('숨긴 라운지', null, '{}', false, true, tests.id('alice')) returning id, name, is_anonymous$$, 1);
select tests.expect_rows($$insert into chat_rooms (name, created_by) values ('그룹', tests.id('alice')) returning id$$, 1);
-- 개설자는 자기 방에 들어감 (숨긴 라운지도)
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('라운지'), tests.id('alice')), (tests.room('숨긴 라운지'), tests.id('alice')), (tests.room('그룹'), tests.id('alice'))$$, 3);
select tests.logout();
select tests.ok((select is_anonymous from chat_rooms where name = '라운지'), '라운지는 익명');
select tests.ok((select is_anonymous and not is_open from chat_rooms where name = '숨긴 라운지'), '숨긴 라운지는 익명·목록 숨김');
select tests.ok((select not is_anonymous and not is_open from chat_rooms where name = '그룹'), '그룹은 실명·비공개');

-- 실명 그룹은 목록 노출로 만들 수 없음 (check 위반)
select tests.login(tests.id('bob'));
select tests.expect_error($$insert into chat_rooms (name, is_open, is_anonymous, created_by) values ('공개 실명', true, false, tests.id('bob'))$$, 'chat_rooms_listed_only_anonymous');
-- 예전 앱(is_anonymous 없이 생성): is_open 값으로 채워짐
select tests.expect_rows($$insert into chat_rooms (name, description, tags, is_open, created_by) values ('예전 라운지', null, '{}', true, tests.id('bob'))$$, 1);
select tests.expect_rows($$insert into chat_rooms (name, description, tags, is_open, created_by) values ('예전 그룹', null, '{}', false, tests.id('bob'))$$, 1);
select tests.expect_rows($$insert into chat_rooms (name, is_open, created_by) values ('예전 null', null, tests.id('bob'))$$, 1);
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('예전 라운지'), tests.id('bob'))$$, 1);
select tests.logout();
select tests.ok((select is_anonymous from chat_rooms where name = '예전 라운지'), '예전 앱 공개방 → 익명');
select tests.ok((select not is_anonymous from chat_rooms where name = '예전 그룹'), '예전 앱 비공개방 → 실명');
select tests.ok((select not is_anonymous from chat_rooms where name = '예전 null'), 'is_open null → 실명');

-- 스스로 입장: 공개 라운지는 됨, 숨긴 라운지·비공개 그룹은 거부
select tests.login(tests.id('carol'));
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('라운지'), tests.id('carol'))$$, 1);
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.room('숨긴 라운지'), tests.id('carol'))$$, 'row-level security');
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.room('그룹'), tests.id('carol'))$$, 'row-level security');
select tests.logout();

-- 라운지 숨김/보임 (개설자, CreateChatModal.tsx 편집 모양)
select tests.login(tests.id('alice'));
select tests.expect_rows($$update chat_rooms set name = '라운지', description = null, tags = '{}', is_open = false where id = tests.room('라운지')$$, 1);
select tests.expect_rows($$update chat_rooms set is_open = true where id = tests.room('라운지')$$, 1);
select tests.expect_rows($$update chat_rooms set is_open = false where id = tests.room('라운지')$$, 1);
-- 실명 그룹을 목록에 올리기 → check 위반
select tests.expect_error($$update chat_rooms set is_open = true where id = tests.room('그룹')$$, 'chat_rooms_listed_only_anonymous');
-- 익명 여부는 만든 뒤 못 바꿈 (참여자 동의 없이 익명이 풀리거나 생기지 않게)
select tests.expect_error($$update chat_rooms set is_anonymous = false where id = tests.room('라운지')$$, 'permission denied for table chat_rooms');
select tests.expect_error($$update chat_rooms set is_anonymous = true, is_open = true where id = tests.room('그룹')$$, 'permission denied for table chat_rooms');
-- 개설자가 아니면 숨김/보임 0행
select tests.login(tests.id('bob'));
select tests.expect_rows($$update chat_rooms set is_open = true where id = tests.room('라운지')$$, 0);
select tests.logout();
select tests.ok((select is_anonymous and not is_open from chat_rooms where name = '라운지'), '숨긴 뒤에도 라운지는 익명');
select tests.ok((select not is_anonymous and not is_open from chat_rooms where name = '그룹'), '그룹은 그대로 실명·비공개');

-- 숨긴 라운지: 새 입장 거부 (숨기기 전 들어온 carol은 그대로 멤버)
select tests.login(tests.id('dave'));
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.room('라운지'), tests.id('dave'))$$, 'row-level security');
-- 멤버가 아니면 메시지도 못 보냄
select tests.expect_error($$insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values (tests.id('dave'), '몰래', true, '', tests.room('라운지'))$$, 'row-level security');

-- 메시지 익명 여부는 방이 정함
-- 숨긴 라운지의 기존 멤버 carol: is_anonymous=false(예전 앱이 is_open으로 판단)로 보내도 익명 저장, 작성자 칸 비움, 빈 닉네임은 '익명'
select tests.login(tests.id('carol'));
select tests.expect_rows($$insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values (tests.id('carol'), '라운지 m1', false, '  ', tests.room('라운지'))$$, 1);
select tests.expect_rows($$insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values (tests.id('carol'), '라운지 m2', true, '여행자', tests.room('라운지'))$$, 1);
-- 남의 sender_id를 넣어도 라운지에선 지워지고 실제 작성자는 본인으로 기록
select tests.expect_rows($$insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values (tests.id('alice'), '라운지 m3', false, null, tests.room('라운지'))$$, 1);
select tests.logout();
select tests.ok((select bool_and(is_anonymous and sender_id is null) and count(*) = 3 from direct_messages where content like '라운지 m%'), '라운지 메시지는 모두 익명, sender_id 없음');
-- 닉네임은 보낸 값(빈 값·'여행자'·없음)과 상관없이 서버가 carol에게 정한 하나 (20261228100000)
select tests.ok((select count(distinct nickname) = 1 and bool_and(nickname_code is not null) and bool_and(nickname not in ('익명', '여행자'))
  from direct_messages where content like '라운지 m%'), '라운지 닉네임은 서버가 정한 carol 것 하나');
select tests.ok((select bool_and(s.sender_id = tests.id('carol')) and count(*) = 3 from anonymous_message_senders s join direct_messages m on m.id = s.message_id where m.content like '라운지 m%'),
  '실제 작성자는 본인만 보는 테이블에 carol로 기록');

-- 실명 그룹: is_anonymous=true로 보내도 실명 / DM은 항상 실명
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values (tests.id('alice'), '그룹 m1', true, '가면', tests.room('그룹'))$$, 1);
select tests.expect_rows($$insert into direct_messages (sender_id, content, is_anonymous, nickname, receiver_id) values (tests.id('alice'), 'DM m1', true, '가면', tests.id('bob'))$$, 1);
select tests.logout();
select tests.ok((select not is_anonymous and sender_id = tests.id('alice') from direct_messages where content = '그룹 m1'), '그룹 메시지는 실명');
select tests.ok((select not is_anonymous and sender_id = tests.id('alice') from direct_messages where content = 'DM m1'), 'DM은 실명');
select tests.ok(not exists (select 1 from anonymous_message_senders s join direct_messages m on m.id = s.message_id where m.content in ('그룹 m1', 'DM m1')), '실명 메시지는 익명 기록 없음');

-- 초대(남을 방에 넣기)
select tests.login(tests.id('alice'));
-- 라운지·숨긴 라운지에는 친구라도 초대 불가 (동의 없이 넣으면 소수 방에서 익명이 특정됨)
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.room('라운지'), tests.id('bob'))$$, 'row-level security');
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.room('숨긴 라운지'), tests.id('bob'))$$, 'row-level security');
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.room('숨긴 라운지'), tests.id('dave'))$$, 'row-level security');
-- 실명 그룹에 수락된 친구 초대는 됨 (양방향 모두, InviteFriendsModal.tsx upsert 모양)
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('그룹'), tests.id('bob')), (tests.room('그룹'), tests.id('dave')) on conflict (room_id, user_id) do nothing$$, 2);
-- 모르는 사람·대기 중 요청 상대는 거부
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.room('그룹'), tests.id('carol'))$$, 'row-level security');
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.room('그룹'), tests.id('erin'))$$, 'row-level security');
-- 개설자가 아닌 멤버(bob)도 자기 친구는 초대 가능, 남의 친구는 불가
select tests.login(tests.id('bob'));
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('그룹'), tests.id('frank'))$$, 1);
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.room('그룹'), tests.id('erin'))$$, 'row-level security');
-- 실명 그룹에서 남의 이름(sender_id)으로 보내기는 거부
select tests.expect_error($$insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values (tests.id('alice'), '사칭', true, null, tests.room('그룹'))$$, 'row-level security');
-- 예전 앱으로 만든 라운지에도 초대 불가
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.room('예전 라운지'), tests.id('alice'))$$, 'row-level security');
-- 멤버가 아닌 방에는 친구라도 초대 불가
select tests.login(tests.id('dave'));
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.room('예전 그룹'), tests.id('alice'))$$, 'row-level security');
select tests.logout();
select tests.ok((select count(*) from room_members where room_id = tests.room('그룹')) = 4, '그룹 멤버: alice, bob, dave, frank');
select tests.ok((select count(*) from room_members where room_id = tests.room('라운지')) = 2, '라운지 멤버: alice, carol');
select tests.ok((select count(*) from room_members where room_id = tests.room('숨긴 라운지')) = 1, '숨긴 라운지 멤버: alice');

-- anon: 방 만들기·입장 불가
select tests.login_anon();
select tests.expect_error($$insert into chat_rooms (name, is_open, is_anonymous, created_by) values ('x', true, true, tests.id('alice'))$$, 'permission denied for table chat_rooms');
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.room('라운지'), tests.id('alice'))$$, 'permission denied for table room_members');
select tests.logout();

rollback;
