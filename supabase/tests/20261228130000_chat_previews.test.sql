-- 20261228130000_chat_previews: 대화 목록 미리보기(my_chat_previews)와 1:1 숨기기(hide_chat) (todo2 D-03)
--   방은 내가 읽을 수 있는 마지막 메시지만(그룹은 들어온 뒤, 라운지는 들어오기 1시간 전부터), 1:1은 친구가 아니어도 남음
--   차단한 사람·숨긴 대화(그 뒤 새 메시지 전까지)·탈퇴한 사람은 뺌, 지운 메시지는 내용 없이 deleted
begin;

-- 그 사람 미리보기 "종류:이름=내용" (내용 없으면 '(지움)'), 이름순
create function pg_temp.previews(who text) returns text language plpgsql as $$
declare r text;
begin
  perform tests.login(tests.id(who));
  select coalesce(string_agg(l, ',' order by l), '') into r from (
    select p.kind || ':' || coalesce((select name from public.chat_rooms where chat_rooms.id = p.id), p.username) || '='
           || case when p.deleted then '(지움)' else p.content end as l
    from public.my_chat_previews() p) x;
  perform tests.logout();
  return r;
end $$;

-- 준비 (postgres): alice·bob 친구, carol·dave는 친구 아님(예전 대화만). 그룹 G에 alice(하루 전)·carol, 라운지 L에 alice(하루 전)
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave'), tests.create_user('eve'), tests.create_user('frank');
insert into friendships (user_id, friend_id, status) values (tests.id('alice'), tests.id('bob'), 'accepted');
insert into chat_rooms (name, created_by, is_open, is_anonymous, created_at) values
  ('G', tests.id('alice'), false, false, now() - interval '3 days'), ('L', tests.id('alice'), true, true, now() - interval '3 days');
insert into room_members (room_id, user_id, joined_at) values
  (tests.room('G'), tests.id('alice'), now() - interval '1 day'), (tests.room('G'), tests.id('carol'), now() - interval '1 day'),
  (tests.room('L'), tests.id('alice'), now() - interval '1 day'), (tests.room('L'), tests.id('carol'), now() - interval '1 day');
insert into direct_messages (sender_id, receiver_id, content, created_at, deleted_at) values
  (tests.id('bob'), tests.id('alice'), 'b1', now() - interval '10 minutes', null),
  (tests.id('alice'), tests.id('bob'), 'a1', now() - interval '7 minutes', null),
  (tests.id('carol'), tests.id('alice'), 'c1', now() - interval '20 minutes', null),
  (tests.id('dave'), tests.id('alice'), 'd1', now() - interval '30 minutes', null),
  (tests.id('dave'), tests.id('alice'), 'd2 지움', now() - interval '25 minutes', now());
insert into direct_messages (sender_id, room_id, content, created_at) values
  (tests.id('carol'), tests.room('G'), 'g1', now() - interval '6 minutes'),
  (tests.id('alice'), tests.room('G'), 'g2', now() - interval '5 minutes');
-- 라운지 익명 메시지는 앱처럼 로그인해서 (실제 작성자는 서버가 따로 적음)
select tests.login(tests.id('carol'));
insert into direct_messages (room_id, content, is_anonymous) values (tests.room('L'), 'l 2시간 전', true), (tests.room('L'), 'l 30분 전', true);
select tests.logout();
update direct_messages set created_at = now() - interval '2 hours' where content = 'l 2시간 전';
update direct_messages set created_at = now() - interval '30 minutes' where content = 'l 30분 전';

-- 1. 기본: 1:1은 상대마다 마지막(내가 보낸 것도), 친구 아닌 상대도 남음, 지운 마지막은 내용 없이. 방은 마지막
select tests.ok(pg_temp.previews('alice') = 'dm:bob=a1,dm:carol=c1,dm:dave=(지움),room:G=g2,room:L=l 30분 전', 'alice: ' || pg_temp.previews('alice'));
select tests.ok(pg_temp.previews('bob') = 'dm:alice=a1', '상대 쪽에서도 같은 대화 (방 없음): ' || pg_temp.previews('bob'));
select tests.ok(pg_temp.previews('carol') = 'dm:alice=c1,room:G=g2,room:L=l 30분 전', 'carol: ' || pg_temp.previews('carol'));
select tests.login(tests.id('alice'));
select tests.ok((select content is null and deleted from public.my_chat_previews() p where p.username = 'dave'), '지운 메시지는 원문 문구도 안 줌');
select tests.logout();

-- 2. 막혀야 함: 들어오기 전 대화가 미리보기로 새지 않음 (그룹은 들어온 뒤, 라운지는 1시간 전부터)
insert into room_members (room_id, user_id, joined_at) values (tests.room('G'), tests.id('eve'), now()), (tests.room('L'), tests.id('frank'), now());
select tests.ok(pg_temp.previews('eve') = '', '방금 들어온 그룹: 미리보기 없음 (' || pg_temp.previews('eve') || ')');
select tests.ok(pg_temp.previews('frank') = 'room:L=l 30분 전', '라운지: 들어오기 1시간 전부터만 (' || pg_temp.previews('frank') || ')');
update room_members set joined_at = now() + interval '1 hour' where user_id = tests.id('frank'); -- 1시간 전 = 지금 → 30분 전 메시지도 범위 밖
select tests.ok(pg_temp.previews('frank') = '', '라운지: 1시간보다 앞선 대화는 안 보임');
-- 엣지: 방장을 넘겨받은 사람은 들어오기 전 대화도 보임 (라운지 방장은 전부 읽음) → 미리보기도
update chat_rooms set created_by = tests.id('frank') where name = 'L';
select tests.ok(pg_temp.previews('frank') = 'room:L=l 30분 전', '넘겨받은 라운지 방장: 들어오기 전 대화도 (' || pg_temp.previews('frank') || ')');
update chat_rooms set created_by = tests.id('alice') where name = 'L';

-- 3. 차단한 사람은 뺌 (차단당한 쪽 목록은 그대로)
insert into user_blocks (blocker_id, blocked_id) values (tests.id('alice'), tests.id('dave'));
select tests.ok(pg_temp.previews('alice') not like '%dm:dave%', '차단한 사람 대화는 뺌');
select tests.ok(pg_temp.previews('dave') = 'dm:alice=(지움)', '차단당한 쪽은 그대로');

-- 4. 숨기기: 숨긴 뒤엔 빠지고, 그 뒤 새 메시지가 오면 다시 보임. 남의 숨긴 기록은 못 봄, 직접 쓰기 불가
select tests.login(tests.id('alice'));
select public.hide_chat(tests.id('carol'));
select public.hide_chat(tests.id('alice')); -- 나 자신은 아무것도 안 함
select tests.logout();
select tests.ok(pg_temp.previews('alice') not like '%dm:carol%', '숨긴 대화는 뺌');
select tests.ok((select count(*) from hidden_chats where user_id = tests.id('alice')) = 1, '나 자신 숨기기는 안 적음');
select tests.ok(pg_temp.previews('carol') like '%dm:alice=c1%', '숨겨도 상대 목록은 그대로');
insert into direct_messages (sender_id, receiver_id, content, created_at) values (tests.id('carol'), tests.id('alice'), 'c2', now() + interval '1 minute');
select tests.ok(pg_temp.previews('alice') like '%dm:carol=c2%', '숨긴 뒤 새 메시지가 오면 다시 보임');
select tests.login(tests.id('alice'));
select public.hide_chat(tests.id('carol')); -- 다시 숨기면 시각을 지금으로 (c2는 now()+1분이라 여전히 보임)
select tests.logout();
select tests.ok(pg_temp.previews('alice') like '%dm:carol=c2%', '숨긴 시각보다 새 메시지는 그대로 보임');
select tests.login(tests.id('alice'));
select tests.ok((select jsonb_agg(x ->> 'partner_id') from jsonb_array_elements(public.export_my_data() -> 'hidden_chats') x) = jsonb_build_array(tests.id('carol')::text),
  '내 데이터 내보내기에 숨긴 대화');
select tests.login(tests.id('carol'));
select tests.ok(public.export_my_data() -> 'hidden_chats' = '[]'::jsonb, '남이 나를 숨긴 기록은 내보내기에 없음');
select tests.ok((select count(*) from hidden_chats) = 0, '남의 숨긴 기록은 못 봄');
select tests.expect_error($$insert into public.hidden_chats (user_id, partner_id) values (auth.uid(), tests.id('bob'))$$, '42501');
select tests.logout();

-- 5. 탈퇴한 사람의 대화는 뺌
delete from auth.users where id = tests.id('bob');
select tests.ok(pg_temp.previews('alice') not like '%dm:bob%', '탈퇴한 사람 대화는 뺌');

-- 6. 권한
select tests.ok(not has_function_privilege('anon', 'public.my_chat_previews()', 'EXECUTE'), 'anon은 미리보기 못 부름');
select tests.ok(not has_function_privilege('anon', 'public.hide_chat(uuid)', 'EXECUTE'), 'anon은 숨기기 못 부름');
select tests.ok(not has_table_privilege('anon', 'public.hidden_chats', 'SELECT'), 'anon은 숨긴 기록 못 읽음');

rollback;
