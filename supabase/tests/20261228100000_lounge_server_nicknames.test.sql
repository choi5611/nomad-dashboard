-- 20261228100000_lounge_server_nicknames: 익명 라운지 닉네임을 서버가 (방, 사람)마다 정함 (todo2 D-01)
--   보낸 닉네임은 무시, 같은 사람은 같은 닉네임, 한 방에서 겹치지 않음(256명이 넘으면 번호), 실명 메시지는 닉네임 없음
begin;

-- 준비 (postgres): 라운지 L·L2(익명), 그룹 G(실명). alice·bob·carol은 L, alice는 L2, dave는 아무 데도 없음
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave');
insert into chat_rooms (id, name, created_by, is_open, is_anonymous) values
  (tests.id('L'), 'L', tests.id('alice'), true, true), (tests.id('L2'), 'L2', tests.id('alice'), true, true),
  (tests.id('G'), 'G', tests.id('alice'), false, false);
insert into room_members (room_id, user_id) values
  (tests.id('L'), tests.id('alice')), (tests.id('L'), tests.id('bob')), (tests.id('L'), tests.id('carol')),
  (tests.id('L2'), tests.id('alice')), (tests.id('G'), tests.id('alice')), (tests.id('G'), tests.id('bob'));

-- 화면 머리에 보여 줄 내 닉네임: 보내기 전에 받아도 보낸 뒤와 같음
select tests.login(tests.id('alice'));
create temp table before_send as select public.my_lounge_nickname(tests.id('L')) as code;
select tests.ok((select code ~ '^\d+\.\d+$' from before_send), '보내기 전에도 내 닉네임 번호를 받음');
-- 앱 모양 insert: 보낸 닉네임('가면'·빈 값·없음)은 무시
insert into direct_messages (sender_id, room_id, content, is_anonymous, nickname) values
  (tests.id('alice'), tests.id('L'), 'a1', true, '가면'),
  (tests.id('alice'), tests.id('L'), 'a2', true, ''),
  (tests.id('alice'), tests.id('L'), 'a3', true, null),
  (tests.id('alice'), tests.id('L2'), 'a-L2', true, '가면'),
  (tests.id('alice'), tests.id('G'), 'a-G', false, '가면');
select tests.ok(public.my_lounge_nickname(tests.id('L')) = (select code from before_send), '보낸 뒤에도 같은 번호');
-- 막혀야 함: 실명 그룹·내가 없는 방에서는 닉네임 없음
select tests.ok(public.my_lounge_nickname(tests.id('G')) is null, '실명 그룹은 null');
select tests.login(tests.id('dave'));
select tests.ok(public.my_lounge_nickname(tests.id('L')) is null, '멤버가 아니면 null');
select tests.logout();
select tests.ok(not exists (select 1 from private.lounge_nicknames where user_id = tests.id('dave')), '멤버가 아니면 자리도 안 만듦');

select tests.ok((select count(distinct nickname) = 1 and count(distinct nickname_code) = 1 and bool_and(nickname <> '가면')
  from direct_messages where content in ('a1', 'a2', 'a3')), '같은 방에선 보낸 값과 상관없이 같은 닉네임');
select tests.ok((select nickname_code from direct_messages where content = 'a1') = (select code from before_send), '메시지 번호 = 머리에 보인 번호');
-- 번호와 글자가 같은 닉네임 (private.lounge_nickname_text 낱말 순서 = 앱 사전, src/utils/nicknameUtils.test.ts)
select tests.ok((select nickname = private.lounge_nickname_text(split_part(nickname_code, '.', 1)::int, split_part(nickname_code, '.', 2)::int, 0)
  from direct_messages where content = 'a1'), '저장된 글자 = 번호의 낱말');
select tests.ok((select nickname is null and nickname_code is null and not is_anonymous from direct_messages where content = 'a-G'), '실명 그룹 메시지는 닉네임을 받지 않음');
select tests.ok((select nickname_code is not null from direct_messages where content = 'a-L2'), '다른 라운지는 그 방 닉네임');
select tests.ok((select count(*) from private.lounge_nicknames where user_id = tests.id('alice')) = 2, 'alice 자리는 방마다 하나씩(L·L2)');

-- 막혀야 함: 남의 닉네임 흉내 — bob이 alice 닉네임을 보내도 bob 자기 닉네임
select tests.login(tests.id('bob'));
insert into direct_messages (sender_id, room_id, content, is_anonymous, nickname)
  values (tests.id('bob'), tests.id('L'), 'b1', true, (select nickname from direct_messages where content = 'a1'));
-- 예전 앱(is_anonymous=false, 나라 붙은 닉네임)도 서버 닉네임
insert into direct_messages (sender_id, room_id, content, is_anonymous, nickname) values (tests.id('bob'), tests.id('L'), 'b2', false, 'KR의 용감한 노마드');
select tests.login(tests.id('carol'));
insert into direct_messages (sender_id, room_id, content, is_anonymous, nickname) values (tests.id('carol'), tests.id('L'), 'c1', true, '용감한 노마드');
select tests.logout();
select tests.ok((select nickname from direct_messages where content = 'b1') <> (select nickname from direct_messages where content = 'a1'), '흉내 불가: bob은 alice 닉네임을 못 씀');
select tests.ok((select nickname from direct_messages where content = 'b1') = (select nickname from direct_messages where content = 'b2'), '예전 앱이 보낸 것도 bob 닉네임');
select tests.ok((select count(distinct nickname) from direct_messages where content in ('a1', 'b1', 'c1')) = 3, '한 방의 세 사람은 서로 다른 닉네임');

-- 내 데이터 내보내기: 내 라운지 닉네임만 (나간 방도, 자리가 남아 있으면)
select tests.login(tests.id('alice'));
create temp table alice_export as select public.export_my_data() as j;
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from room_members where room_id = md5('L')::uuid and user_id = md5('bob')::uuid$$, 1);
create temp table bob_export as select public.export_my_data() as j;
select tests.logout();
select tests.ok((select jsonb_array_length(j -> 'lounge_nicknames') = 2 from alice_export), 'alice 내보내기에 라운지 닉네임 2개(L·L2)');
select tests.ok((select bool_or(e ->> 'room_id' = tests.id('L')::text and e ->> 'nickname' = (select nickname from direct_messages where content = 'a1'))
  from alice_export, jsonb_array_elements(j -> 'lounge_nicknames') e), 'L 닉네임 = 메시지에 붙은 닉네임');
select tests.ok((select jsonb_array_length(j -> 'lounge_nicknames') = 1 from bob_export), 'bob 내보내기에는 bob 것만, 나간 라운지도');

-- 한 방에 256명이 넘으면 겹치지 않게 번호: 257번째는 '… 2'
select tests.create_user('u' || i) from generate_series(1, 254) i;
select private.lounge_nickname(tests.id('L'), tests.id('u' || i)) from generate_series(1, 253) i;
select tests.ok((select count(*) = 256 and count(distinct (adj, noun)) = 256 and max(n) = 0 from private.lounge_nicknames where room_id = tests.id('L')),
  '256명까지는 번호 없이 모두 다른 조합');
select private.lounge_nickname(tests.id('L'), tests.id('u254'));
select tests.ok((select n = 1 and private.lounge_nickname_code(x) ~ '^\d+\.\d+\.1$' and private.lounge_nickname_text(adj, noun, n) ~ ' 2$'
  from private.lounge_nicknames x where room_id = tests.id('L') and user_id = tests.id('u254')), '257번째는 번호 1 → 화면에 " 2"');
select tests.ok((select count(*) from private.lounge_nicknames where room_id = tests.id('L') and n = 1) = 1, '두 번째 묶음에는 1명');

-- 탈퇴: 사람만 비우고 자리는 남김 (새로 온 사람이 탈퇴한 사람의 옛 메시지와 같은 닉네임을 받지 않게)
create temp table carol_slot as select adj, noun, n from private.lounge_nicknames where room_id = tests.id('L') and user_id = tests.id('carol');
delete from auth.users where id = tests.id('carol');
select tests.ok(exists (select 1 from private.lounge_nicknames x join carol_slot c using (adj, noun, n) where x.room_id = tests.id('L') and x.user_id is null),
  '탈퇴한 carol 자리는 사람 없이 남음');
select tests.ok(not exists (select 1 from private.lounge_nicknames where user_id = tests.id('carol')), 'carol과 이어진 기록 없음');
-- 방이 사라지면 자리도 사라짐
delete from chat_rooms where id = tests.id('L2');
select tests.ok(not exists (select 1 from private.lounge_nicknames where room_id = tests.id('L2')), '방을 지우면 자리도 지워짐');

-- 권한: 자리 표·내부 함수는 API에서 못 봄, 내 닉네임 함수는 로그인한 사람만
select tests.ok(not has_table_privilege('authenticated', 'private.lounge_nicknames', 'SELECT')
  and not has_table_privilege('anon', 'private.lounge_nicknames', 'SELECT'), '자리 표는 API에서 못 읽음');
select tests.ok(not has_function_privilege('authenticated', 'private.lounge_nickname(uuid, uuid)', 'EXECUTE'), '자리 정하는 함수는 직접 못 부름');
select tests.login_anon();
select tests.expect_error($$select public.my_lounge_nickname(md5('L')::uuid)$$, 'permission denied for function my_lounge_nickname');
select tests.logout();

-- 막혀야 함: 닉네임 번호 칸에 이상한 값
select tests.expect_error($$update direct_messages set nickname_code = '16.0' where content = 'a1'$$, 'check constraint');

rollback;
