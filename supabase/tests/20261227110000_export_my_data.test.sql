-- 20261227110000_export_my_data: 로그인한 사람 데이터만 JSON으로. 1:1은 받은 메시지도, 그룹·라운지의 남의 메시지·신고 사본·신고 대상 작성자·푸시 토큰은 안 넣음
begin;

create function pg_temp.export_of(who text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform tests.login(tests.id(who));
  r := public.export_my_data();
  perform tests.logout();
  return r;
end $$;
create function pg_temp.has(arr jsonb, field text, val text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(arr) e where e ->> field = val)
$$;

-- 준비 (postgres): alice의 데이터 하나씩과 bob·carol의 것
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave');
insert into friendships (user_id, friend_id, status) values (tests.id('alice'), tests.id('bob'), 'accepted');
insert into posts (id, author_id, city_id, category, content) values
  (tests.id('apost'), tests.id('alice'), 'seoul', 'tip', 'alice 글'),
  (tests.id('bpost'), tests.id('bob'), 'seoul', 'tip', 'bob 글');
insert into comments (post_id, author_id, content) values (tests.id('bpost'), tests.id('alice'), 'alice 댓글'), (tests.id('apost'), tests.id('bob'), 'bob 댓글');
insert into likes (post_id, user_id) values (tests.id('bpost'), tests.id('alice')), (tests.id('apost'), tests.id('bob'));
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code, discoverer_id)
  values ('alicecity', 'Alicecity', 10, 10, 'UTC', 'KR', 'KRW', tests.id('alice'));
insert into visits (user_id, city_id) values (tests.id('alice'), 'alicecity');
insert into messages (content, author_id, city_id) values ('alice 도시 채팅', tests.id('alice'), 'seoul'), ('bob 도시 채팅', tests.id('bob'), 'seoul');
insert into direct_messages (sender_id, receiver_id, content) values
  (tests.id('alice'), tests.id('bob'), 'alice → bob'), (tests.id('bob'), tests.id('alice'), 'bob → alice'), (tests.id('bob'), tests.id('carol'), 'bob → carol');
insert into chat_rooms (name, created_by, is_open, is_anonymous) values ('L', tests.id('bob'), true, true), ('G', tests.id('alice'), false, false);
insert into room_members (room_id, user_id) select tests.room(r), tests.id(u) from unnest(array['L', 'G']) r, unnest(array['alice', 'bob']) u;
insert into room_members (room_id, user_id) values (tests.room('L'), tests.id('dave'));
insert into direct_messages (sender_id, room_id, content) values (tests.id('bob'), tests.room('G'), 'bob 그룹'), (tests.id('alice'), tests.room('G'), 'alice 그룹');
select tests.login(tests.id('alice'));
insert into direct_messages (room_id, content, is_anonymous, nickname) values (tests.room('L'), 'alice 익명', true, '익명 노마드');
select tests.logout();
insert into user_blocks (blocker_id, blocked_id) values (tests.id('alice'), tests.id('carol')), (tests.id('carol'), tests.id('alice'));
insert into reports (reporter_id, target_type, target_id, target_user_id, reason, snapshot)
  values (tests.id('alice'), 'user', tests.id('carol'), tests.id('carol'), 'spam', '{"messages": ["carol 사본"]}');
insert into fcm_tokens (user_id, token, device_type) values (tests.id('alice'), 'alice-token', 'web');
-- dave가 라운지에 익명으로 쓰고 alice가 신고 (서버가 신고에 실제 보낸 사람을 적음)
select tests.login(tests.id('dave'));
insert into direct_messages (room_id, content, is_anonymous, nickname) values (tests.room('L'), 'dave 익명', true, '익명 노마드');
select tests.login(tests.id('alice'));
insert into reports (target_type, target_id, reason) select 'direct_message', id, 'spam' from direct_messages where content = 'dave 익명';
select tests.logout();
select tests.ok((select target_user_id from reports where reporter_id = tests.id('alice') and target_type = 'direct_message') = tests.id('dave'), '신고에는 실제 보낸 사람(dave)이 적힘');

-------------------------------------------------------------------------------
-- 1. 내 것은 다 들어감
-------------------------------------------------------------------------------
create temp table e as select pg_temp.export_of('alice') as j;
select tests.ok((select j -> 'account' ->> 'email' from e) = 'alice@test.local', '계정 이메일');
select tests.ok((select j -> 'profile' ->> 'id' from e) = tests.id('alice')::text, '프로필');
select tests.ok((select pg_temp.has(j -> 'posts', 'content', 'alice 글') and jsonb_array_length(j -> 'posts') = 1 from e), '글: 내 것만');
select tests.ok((select pg_temp.has(j -> 'comments', 'content', 'alice 댓글') and jsonb_array_length(j -> 'comments') = 1 from e), '댓글: 내 것만');
select tests.ok((select pg_temp.has(j -> 'likes', 'post_id', tests.id('bpost')::text) and jsonb_array_length(j -> 'likes') = 1 from e), '좋아요: 내가 누른 것만');
select tests.ok((select jsonb_array_length(j -> 'visits') = 1 and jsonb_array_length(j -> 'discovered_cities') = 1 from e), '방문·발견한 도시');
select tests.ok((select jsonb_array_length(j -> 'friendships') = 1 from e), '친구');
select tests.ok((select pg_temp.has(j -> 'city_messages', 'content', 'alice 도시 채팅') and jsonb_array_length(j -> 'city_messages') = 1 from e), '도시 채팅: 내 것만');
select tests.ok((select jsonb_array_length(j -> 'rooms_created') = 1 and jsonb_array_length(j -> 'room_memberships') = 2 from e), '만든 방 1·참여 2');
select tests.ok((select jsonb_array_length(j -> 'blocks') = 1 and pg_temp.has(j -> 'blocks', 'blocked_id', tests.id('carol')::text)
  and not pg_temp.has(j -> 'blocks', 'blocked_id', tests.id('alice')::text) from e), '차단: 내가 한 것만 (carol이 나를 차단한 행은 없음)');
select tests.ok((select jsonb_array_length(j -> 'reports') = 2 and not exists (
  select 1 from jsonb_array_elements(j -> 'reports') r where r ? 'snapshot' or r ? 'target_user_id') from e), '신고: 남의 메시지 사본·작성자는 뺌');
-- 익명 라운지 작성자(dave)의 id는 어디에도 없음 (alice와 dave는 같은 라운지 말고는 관계 없음)
select tests.ok((select position(tests.id('dave')::text in j::text) = 0 from e), '익명 작성자 id 없음');
-- 메시지: 보낸 1:1·그룹·익명 + 받은 1:1. 남의 그룹 메시지·남끼리 1:1은 안 들어감
select tests.ok((select pg_temp.has(j -> 'direct_messages', 'content', c) from e), '메시지 들어감: ' || c)
  from unnest(array['alice → bob', 'bob → alice', 'alice 그룹', 'alice 익명']) c;
select tests.ok((select not pg_temp.has(j -> 'direct_messages', 'content', c) from e), '메시지 안 들어감: ' || c)
  from unnest(array['bob 그룹', 'bob → carol']) c;
select tests.ok((select jsonb_array_length(j -> 'direct_messages') = 4 from e), '메시지 4개');
-- 푸시 토큰은 어디에도 없음
select tests.ok((select position('alice-token' in j::text) = 0 from e), '푸시 토큰 없음');

-------------------------------------------------------------------------------
-- 2. 남의 데이터는 안 나옴 (carol은 받은 1:1·차단·신고당한 것만 있음)
-------------------------------------------------------------------------------
select tests.ok((select j -> 'profile' ->> 'id' = tests.id('carol')::text and jsonb_array_length(j -> 'posts') = 0
  and jsonb_array_length(j -> 'reports') = 0 and jsonb_array_length(j -> 'direct_messages') = 1
  and pg_temp.has(j -> 'blocks', 'blocked_id', tests.id('alice')::text) from (select pg_temp.export_of('carol') j) x), 'carol 것만');

-------------------------------------------------------------------------------
-- 3. 막혀야 함: 로그인 안 한 사람
-------------------------------------------------------------------------------
select tests.login_anon();
select tests.expect_error($$select public.export_my_data()$$, '42501');
select tests.logout();

rollback;
