-- 20261222100000_lounge_owner_privacy: 익명 라운지 방장은 방장 본인만 안다
--   비로그인·비멤버·다른 참여자는 chat_rooms.created_by도, 입장 순서(room_members)도 못 읽음. 방장 본인은 is_room_owner·my_room_owners로 앎
--   실명 그룹 멤버는 my_room_owners로 방장을 앎. 앱 모양 읽기·쓰기는 그대로 됨. 라운지 닉네임의 나라 접두어("US의 ")는 서버가 뗌
begin;

-- 준비 (postgres): alice가 라운지·숨긴 라운지·그룹 방장 (이틀 전에 만들어 오늘 만들기 제한에는 안 셈)
-- 라운지 입장 순서 alice → carol → bob (넘기면 carol이 방장), erin은 그룹 멤버, dave는 어느 방에도 없음
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave'), tests.create_user('erin');
insert into chat_rooms (id, name, created_by, is_open, is_anonymous, created_at) values
  (tests.id('lounge'), '라운지', tests.id('alice'), true, true, now() - interval '2 days'),
  (tests.id('hidden'), '숨긴 라운지', tests.id('alice'), false, true, now() - interval '2 days'),
  (tests.id('group'), '그룹', tests.id('alice'), false, false, now() - interval '2 days');
insert into room_members (room_id, user_id, joined_at) values
  (tests.id('lounge'), tests.id('alice'), '2026-01-01'), (tests.id('lounge'), tests.id('carol'), '2026-01-03'),
  (tests.id('lounge'), tests.id('bob'), '2026-01-05'),
  (tests.id('hidden'), tests.id('alice'), '2026-01-01'), (tests.id('hidden'), tests.id('bob'), '2026-01-02'),
  (tests.id('group'), tests.id('alice'), '2026-01-01'), (tests.id('group'), tests.id('erin'), '2026-01-02');

-- 1. 비로그인: 라운지 목록(OpenChatRoomList.tsx 모양)은 보이지만 방장 칸은 못 읽음
select tests.login_anon();
select tests.expect_rows($$select id, name, description, is_open, is_anonymous, tags, created_at from chat_rooms where is_open = true order by created_at desc$$, 1);
select tests.expect_error($$select created_by from chat_rooms where id = tests.id('lounge')$$, 'permission denied for table chat_rooms');
-- 막혀야 함: 전체 컬럼(select *·행 통째로)·방장 칸으로 거르기·정렬로 알아내기
select tests.expect_error($$select * from chat_rooms$$, 'permission denied for table chat_rooms');
select tests.expect_error($$select to_jsonb(r) from chat_rooms r$$, 'permission denied for table chat_rooms');
select tests.expect_error($$select id from chat_rooms where created_by = tests.id('alice')$$, 'permission denied for table chat_rooms');
select tests.expect_error($$select id from chat_rooms order by created_by$$, 'permission denied for table chat_rooms');
-- 막혀야 함: 새 함수는 로그인한 사람만
select tests.expect_error($$select public.is_room_owner(tests.id('lounge'))$$, 'permission denied for function');
select tests.expect_error($$select * from public.my_room_owners()$$, 'permission denied for function');
select tests.expect_error($$select public.room_member_count(tests.id('lounge'))$$, 'permission denied for function');
select tests.logout();

-- 실시간(realtime.apply_rls)은 구독자 역할의 컬럼 SELECT 권한으로 페이로드 컬럼을 거른다 → created_by 권한이 없어야 함
select tests.ok(not has_column_privilege('anon', 'public.chat_rooms', 'created_by', 'SELECT')
  and not has_column_privilege('authenticated', 'public.chat_rooms', 'created_by', 'SELECT'), '실시간 페이로드에서도 created_by 빠짐');
-- 앱이 읽고 거르는(is_open 필터) 컬럼은 그대로
select tests.ok((select bool_and(has_column_privilege(r, 'public.chat_rooms', c, 'SELECT'))
  from unnest(array['anon', 'authenticated']) r, unnest(array['id', 'name', 'description', 'is_open', 'is_anonymous', 'tags', 'created_at']) c),
  'created_by 말고는 anon·authenticated가 읽을 수 있음');

-- 2. 로그인한 비멤버(dave): 방장 칸 못 읽음, 라운지 멤버·인원·방장 정보 없음
select tests.login(tests.id('dave'));
select tests.expect_error($$select created_by from chat_rooms where id = tests.id('lounge')$$, 'permission denied for table chat_rooms');
select tests.expect_rows($$select id from room_members where room_id = tests.id('lounge')$$, 0);
select tests.ok(not public.is_room_owner(tests.id('lounge')), 'dave: 라운지 방장 아님');
select tests.ok(not exists (select 1 from public.my_room_owners()), 'dave: 내 방 없음');
select tests.ok(public.room_member_count(tests.id('lounge')) = 0, 'dave: 멤버가 아닌 방 인원은 0');

-- 3. 라운지의 다른 참여자(bob): 방장 칸·다른 참여자의 입장 순서를 못 봄 (가장 먼저 들어온 사람 = 방장 추정 차단)
select tests.login(tests.id('bob'));
select tests.expect_error($$select created_by from chat_rooms where id = tests.id('lounge')$$, 'permission denied for table chat_rooms');
select tests.expect_rows($$select user_id, joined_at from room_members where room_id = tests.id('lounge')$$, 1);
select tests.ok((select user_id from room_members where room_id = tests.id('lounge')) = tests.id('bob'), 'bob: 라운지에선 내 멤버십만 보임');
select tests.expect_rows($$select user_id from room_members where room_id = tests.id('hidden')$$, 1);
select tests.ok(not public.is_room_owner(tests.id('lounge')), 'bob: 라운지 방장 아님');
select tests.ok((select owner_id is null from public.my_room_owners() where room_id = tests.id('lounge')), 'bob: 내 방 목록의 라운지 방장 칸은 비어 있음');
select tests.ok((select owner_id is null from public.my_room_owners() where room_id = tests.id('hidden')), 'bob: 숨긴 라운지 방장 칸도 비어 있음');
-- 인원은 셀 수 있음 (DirectMessageView.tsx 혼자 남은 방장·삭제 확인창)
select tests.ok(public.room_member_count(tests.id('lounge')) = 3, 'bob: 라운지 인원 3');
select tests.ok(public.room_member_count(tests.id('hidden')) = 2, 'bob: 숨긴 라운지 인원 2');

-- 4. 라운지 방장 본인(alice): 자기가 방장임을 앎
select tests.login(tests.id('alice'));
select tests.ok(public.is_room_owner(tests.id('lounge')) and public.is_room_owner(tests.id('hidden')), 'alice: 라운지 방장');
select tests.ok((select owner_id = tests.id('alice') from public.my_room_owners() where room_id = tests.id('lounge')), 'alice: 내 방 목록에 내가 방장');
-- 방장도 table로는 못 읽음 (앱은 함수로만)
select tests.expect_error($$select created_by from chat_rooms where id = tests.id('lounge')$$, 'permission denied for table chat_rooms');

-- 5. 실명 그룹: 멤버(erin)는 방장을 앎, 멤버끼리 서로 보임 (그대로)
select tests.login(tests.id('erin'));
select tests.ok((select owner_id = tests.id('alice') from public.my_room_owners() where room_id = tests.id('group')), 'erin: 그룹 방장은 alice');
select tests.ok(not public.is_room_owner(tests.id('group')), 'erin: 그룹 방장 아님');
select tests.expect_rows($$select user_id from room_members where room_id = tests.id('group')$$, 2);
select tests.ok(public.room_member_count(tests.id('group')) = 2, 'erin: 그룹 인원 2');
select tests.login(tests.id('alice'));
select tests.ok(public.is_room_owner(tests.id('group')), 'alice: 그룹 방장');

-- 6. 엣지: 라운지 방장 넘기기 (가장 오래 있던 carol이 받음) 뒤에도 본인만 앎
select transfer_room_owner(tests.id('lounge'));
-- 새 방장 carol
select tests.login(tests.id('carol'));
select tests.ok(public.is_room_owner(tests.id('lounge')), 'carol: 넘겨받아 방장');
select tests.ok((select owner_id = tests.id('carol') from public.my_room_owners() where room_id = tests.id('lounge')), 'carol: 내 방 목록에 내가 방장');
select tests.expect_rows($$update chat_rooms set name = '새 방장 라운지' where id = tests.id('lounge')$$, 1);
-- 남은 참여자 bob: 누가 받았는지 모름
select tests.login(tests.id('bob'));
select tests.ok(not public.is_room_owner(tests.id('lounge')), 'bob: 넘긴 뒤에도 방장 아님');
select tests.ok((select owner_id is null from public.my_room_owners() where room_id = tests.id('lounge')), 'bob: 넘긴 뒤에도 방장 칸 비어 있음');
select tests.expect_rows($$select user_id from room_members where room_id = tests.id('lounge')$$, 1);
select tests.ok(public.room_member_count(tests.id('lounge')) = 2, 'bob: 넘기고 나간 뒤 인원 2');
-- 이전 방장 alice: 나갔으므로 아무것도 모름, 편집도 못 함
select tests.login(tests.id('alice'));
select tests.ok(not public.is_room_owner(tests.id('lounge')), 'alice: 넘긴 뒤 방장 아님');
select tests.ok(not exists (select 1 from public.my_room_owners() where room_id = tests.id('lounge')), 'alice: 나간 라운지는 내 방 목록에 없음');
select tests.expect_error($$select created_by from chat_rooms where id = tests.id('lounge')$$, 'permission denied for table chat_rooms');
select tests.expect_rows($$update chat_rooms set name = '옛 방장' where id = tests.id('lounge')$$, 0);
select tests.logout();
select tests.ok((select created_by = tests.id('carol') and name = '새 방장 라운지' from chat_rooms where id = tests.id('lounge')), '라운지 방장은 carol, 이름은 carol이 바꾼 것');

-- 7. 앱 모양 쓰기는 그대로 됨 (CreateChatModal.tsx·useFriends.ts·OpenChatRoomList.tsx, 돌려받는 컬럼은 created_by 없이)
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into chat_rooms (name, description, tags, is_open, is_anonymous, created_by) values ('새 라운지', null, '{}', true, true, tests.id('alice')) returning id, name, is_anonymous$$, 1);
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('새 라운지'), tests.id('alice'))$$, 1);
select tests.expect_rows($$insert into chat_rooms (name, created_by) values ('새 그룹', tests.id('alice')) returning id$$, 1);
-- 비공개 그룹에 개설자 본인 입장 (rm_insert의 방장 조건)
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('새 그룹'), tests.id('alice'))$$, 1);
select tests.expect_rows($$update chat_rooms set name = '새 라운지', description = '설명', tags = '{a}', is_open = false where id = tests.room('새 라운지') returning id$$, 1);
-- 막혀야 함: 돌려받는 값에 방장 칸 (예전 앱의 .select())
select tests.expect_error($$insert into chat_rooms (name, created_by) values ('x', tests.id('alice')) returning *$$, 'permission denied for table chat_rooms');
select tests.expect_error($$update chat_rooms set name = '새 그룹' where id = tests.room('새 그룹') returning created_by$$, 'permission denied for table chat_rooms');
-- 막혀야 함: 남을 방장으로 만들기 (그대로)
select tests.expect_error($$insert into chat_rooms (name, created_by) values ('사칭', tests.id('bob'))$$, 'row-level security');
-- 하루 제한은 그대로 걸림 (20261224110000부터 라운지 5개·그룹 20개 따로: 새 라운지 + 4개 = 5개, 여섯 번째 라운지 거부)
select tests.expect_rows($$insert into chat_rooms (name, is_open, created_by) values ('3', true, tests.id('alice')), ('4', true, tests.id('alice')), ('5', true, tests.id('alice')), ('5b', true, tests.id('alice'))$$, 4);
select tests.expect_error($$insert into chat_rooms (name, is_open, created_by) values ('6', true, tests.id('alice'))$$, 'rate_limited:lounges');
-- 공개 라운지 입장은 됨, 숨긴 라운지는 거부 (그대로)
select tests.login(tests.id('dave'));
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.id('lounge'), tests.id('dave'))$$, 1);
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.id('hidden'), tests.id('dave'))$$, 'row-level security');
select tests.logout();

-- 8. 라운지 닉네임의 나라 접두어는 서버가 뗌 (예전 앱·로컬 저장소의 "US의 용감한 노마드"), 그 밖의 닉네임은 그대로
select tests.login(tests.id('carol'));
insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values
  (tests.id('carol'), 'n1', true, 'US의 용감한 노마드', tests.id('lounge')),
  (tests.id('carol'), 'n2', false, 'UN의 빛나는 서퍼', tests.id('lounge')),
  (tests.id('carol'), 'n3', true, '창의적인 탐험가', tests.id('lounge')),
  (tests.id('carol'), 'n4', true, '여행자', tests.id('lounge'));
select tests.logout();
select tests.ok((select nickname from direct_messages where content = 'n1') = '용감한 노마드', 'US의 용감한 노마드 → 용감한 노마드');
select tests.ok((select nickname from direct_messages where content = 'n2') = '빛나는 서퍼', '예전 앱(is_anonymous=false)도 뗌');
select tests.ok((select nickname from direct_messages where content = 'n3') = '창의적인 탐험가', '"의"가 들어간 새 닉네임은 그대로');
select tests.ok((select nickname from direct_messages where content = 'n4') = '여행자', '한 단어 닉네임은 그대로');

-- 9. 닉네임 백업 테이블은 API에 노출되지 않음
-- 운영 스키마 덤프는 public만 담으므로, 이 마이그레이션이 이미 운영에 들어간 뒤(다시 적용되지 않는 실행)에는 백업 테이블이 없다
select tests.ok(case when to_regclass('private.direct_messages_nickname_fix_20261222') is null then true
  else not has_table_privilege('anon', 'private.direct_messages_nickname_fix_20261222', 'SELECT')
   and not has_table_privilege('authenticated', 'private.direct_messages_nickname_fix_20261222', 'SELECT') end,
  '백업은 anon·authenticated가 못 읽음 (백업이 있는 실행에서만 검사)');

rollback;
