-- 20261222090200_delete_own_message_5min: 보낸 지 5분 안의 본인 메시지만 모두에게서 삭제 (delete_own_message)
--   DM·실명 그룹·익명 라운지(direct_messages)와 도시 채팅(messages). 원문은 '삭제된 메시지입니다'로 바뀌고 deleted_at이 채워짐
begin;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'); -- 글·채팅은 있는 도시에만 (20270101050000)

-- 준비 (postgres): alice·bob은 친구, carol은 라운지에만 있음
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
insert into friendships (user_id, friend_id, status) values (tests.id('alice'), tests.id('bob'), 'accepted');

-- alice: 그룹(alice·bob)과 라운지 개설, 메시지 보내기 (useMessages.ts·useCityChat.ts의 INSERT 모양)
select tests.login(tests.id('alice'));
insert into chat_rooms (name, created_by) values ('그룹', tests.id('alice'));
insert into chat_rooms (name, description, tags, is_open, is_anonymous, created_by) values ('라운지', null, '{}', true, true, tests.id('alice'));
insert into room_members (room_id, user_id) values (tests.room('그룹'), tests.id('alice')), (tests.room('그룹'), tests.id('bob')), (tests.room('라운지'), tests.id('alice'));
insert into direct_messages (sender_id, receiver_id, content, is_anonymous, nickname) values
  (tests.id('alice'), tests.id('bob'), 'dm-a', false, null),
  (tests.id('alice'), tests.id('bob'), 'dm-keep', false, null),
  (tests.id('alice'), tests.id('bob'), 'dm-4m59s', false, null),
  (tests.id('alice'), tests.id('bob'), 'dm-5m', false, null),
  (tests.id('alice'), tests.id('bob'), 'dm-5m1s', false, null);
insert into direct_messages (sender_id, room_id, content, is_anonymous, nickname) values
  (tests.id('alice'), tests.room('그룹'), 'grp-a', false, null),
  (tests.id('alice'), tests.room('라운지'), 'lng-a', true, '여행자');
insert into messages (content, author_id, city_id) values ('city-a', tests.id('alice'), 'seoul'), ('city-old', tests.id('alice'), 'seoul');

select tests.login(tests.id('bob'));
insert into direct_messages (sender_id, receiver_id, content, is_anonymous, nickname) values (tests.id('bob'), tests.id('alice'), 'dm-b', false, null);
insert into messages (content, author_id, city_id) values ('city-b', tests.id('bob'), 'seoul');

select tests.login(tests.id('carol'));
insert into room_members (room_id, user_id) values (tests.room('라운지'), tests.id('carol'));
insert into direct_messages (sender_id, room_id, content, is_anonymous, nickname) values (tests.id('carol'), tests.room('라운지'), 'lng-c', true, '나그네');
select tests.logout();

-- 지운 뒤엔 내용으로 못 찾으니 id를 미리 적어 둔다 (트랜잭션이 끝나면 사라짐)
create table tests.msg as
  select content as k, id from direct_messages union all select content, id from messages;
grant select on tests.msg to anon, authenticated;
create function tests.mid(k text) returns uuid language sql stable as $$ select id from tests.msg where msg.k = mid.k $$;
select tests.ok((select count(*) from tests.msg) = 12, '메시지 12개 준비 (direct_messages 9, messages 3)');

-- 보낸 시각 조정 (now()는 트랜잭션 시작 시각으로 고정이라 경계가 정확함)
update direct_messages set created_at = now() - interval '4 minutes 59 seconds' where id = tests.mid('dm-4m59s');
update direct_messages set created_at = now() - interval '5 minutes' where id = tests.mid('dm-5m');
update direct_messages set created_at = now() - interval '5 minutes 1 second' where id = tests.mid('dm-5m1s');
update messages set created_at = now() - interval '6 minutes' where id = tests.mid('city-old');

-- 성공: 본인 DM·그룹·도시·익명 라운지 메시지, 경계 4분 59초
select tests.login(tests.id('alice'));
select delete_own_message(tests.mid('dm-a'));
select delete_own_message(tests.mid('grp-a'));
select delete_own_message(tests.mid('city-a'));
select delete_own_message(tests.mid('lng-a'));
select delete_own_message(tests.mid('dm-4m59s'));

-- 막혀야 함: 5분 지남(경계 5분 정각·5분 1초 포함), 이미 삭제, 남의 메시지(받은 DM·같은 라운지의 남 익명 메시지·도시), 없는 id
select tests.expect_error($$select delete_own_message(tests.mid('dm-5m'))$$, 'delete_window_expired');
select tests.expect_error($$select delete_own_message(tests.mid('dm-5m1s'))$$, 'delete_window_expired');
select tests.expect_error($$select delete_own_message(tests.mid('city-old'))$$, 'delete_window_expired');
select tests.expect_error($$select delete_own_message(tests.mid('dm-a'))$$, 'already_deleted');
select tests.expect_error($$select delete_own_message(tests.mid('city-a'))$$, 'already_deleted');
select tests.expect_error($$select delete_own_message(tests.mid('dm-b'))$$, 'not_your_message');
select tests.expect_error($$select delete_own_message(tests.mid('lng-c'))$$, 'not_your_message');
select tests.expect_error($$select delete_own_message(tests.mid('city-b'))$$, 'not_your_message');
select tests.expect_error($$select delete_own_message(gen_random_uuid())$$, 'not_your_message');
select tests.expect_error($$select delete_own_message(null)$$, 'not_your_message');
-- 남(bob)이 alice 메시지를 지우기 (받은 DM, 같은 그룹 메시지)
select tests.login(tests.id('bob'));
select tests.expect_error($$select delete_own_message(tests.mid('dm-keep'))$$, 'not_your_message');
select tests.expect_error($$select delete_own_message(tests.mid('grp-a'))$$, 'not_your_message');
-- 직접 UPDATE·DELETE는 여전히 안 됨 (정책이 없어 0행): 본인 메시지라도
select tests.login(tests.id('alice'));
select tests.expect_rows($$update direct_messages set deleted_at = now(), content = 'x' where id = tests.mid('dm-keep')$$, 0);
select tests.expect_rows($$delete from direct_messages where id = tests.mid('dm-keep')$$, 0);
select tests.expect_rows($$update messages set deleted_at = null, content = 'city-a' where id = tests.mid('city-a')$$, 0);
select tests.expect_rows($$delete from messages where id = tests.mid('city-a')$$, 0);
-- 로그인 안 한 브라우저는 함수 실행 자체가 거부
select tests.login_anon();
select tests.expect_error($$select delete_own_message(tests.mid('city-b'))$$, 'permission denied for function delete_own_message');
-- auth.uid()가 없는 호출(서비스 키·대시보드)도 누구의 메시지로도 지울 수 없음
select tests.logout();
select tests.expect_error($$select delete_own_message(tests.mid('dm-keep'))$$, 'not_your_message');

-- 받는 사람도 삭제 상태로 봄: bob(DM·그룹), carol(라운지), 로그인 안 한 사람(도시)
select tests.login(tests.id('bob'));
select tests.ok((select deleted_at is not null and content = '삭제된 메시지입니다' from direct_messages where id = tests.mid('dm-a')), 'bob: 받은 DM이 삭제 상태');
select tests.ok((select deleted_at is not null and content = '삭제된 메시지입니다' from direct_messages where id = tests.mid('grp-a')), 'bob: 그룹 메시지가 삭제 상태');
select tests.login(tests.id('carol'));
select tests.ok((select deleted_at is not null and content = '삭제된 메시지입니다' and sender_id is null and nickname_code is not null and nickname ~ '^\S+ \S+$' from direct_messages where id = tests.mid('lng-a')),
  'carol: 라운지 메시지가 삭제 상태, 익명은 그대로');
select tests.login_anon();
select tests.ok((select deleted_at is not null and content = '삭제된 메시지입니다' from messages where id = tests.mid('city-a')), '로그인 안 한 사람: 도시 메시지가 삭제 상태');
select tests.logout();

-- 원문은 어디에도 남지 않고, 지운 것만 바뀜
select tests.ok((select count(*) from direct_messages where deleted_at is not null) = 4, 'direct_messages 삭제는 dm-a·grp-a·lng-a·dm-4m59s 넷');
select tests.ok((select count(*) from messages where deleted_at is not null) = 1, 'messages 삭제는 city-a 하나');
select tests.ok(not exists (select 1 from direct_messages where content in ('dm-a', 'grp-a', 'lng-a', 'dm-4m59s'))
  and not exists (select 1 from messages where content = 'city-a'), '지운 메시지의 원문이 남지 않음');
select tests.ok((select count(*) from direct_messages d join tests.msg t on t.id = d.id where d.deleted_at is null and d.content = t.k) = 5,
  '나머지 direct_messages 5개(dm-keep·dm-5m·dm-5m1s·dm-b·lng-c)는 내용 그대로');
select tests.ok((select count(*) from messages m join tests.msg t on t.id = m.id where m.deleted_at is null and m.content = t.k) = 2,
  '나머지 messages 2개는 내용 그대로');

rollback;
