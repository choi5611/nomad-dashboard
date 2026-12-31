-- 20261226100000_delete_account: 탈퇴(delete_my_account)
--   닉네임이 맞아야 본인 계정만 지움. 방장인 방은 가장 오래 있던 멤버에게 넘기고 혼자면 방이 사라짐
--   그룹방·라운지·도시 채팅의 내 메시지는 '삭제된 메시지입니다'로 남고 보낸 사람은 비워짐, 1:1 대화는 사라짐
--   글·댓글·좋아요·방문·친구·알림·차단·푸시 토큰은 지워지고, 내 좋아요가 지워져도 남의 XP는 그대로
--   내가 등록한 도시는 남고(등록자만 비움), 신고 기록은 남음(신고자 칸만 비움)
begin;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'); -- 글·채팅은 있는 도시에만 (20270101050000)

create function pg_temp.xp(u text) returns int language sql as $$ select xp from public.profiles where id = tests.id(u) $$;
create function pg_temp.dm_count(u text) returns int language sql as $$
  select count(*)::int from public.direct_messages where sender_id = tests.id(u) or receiver_id = tests.id(u)
$$;

-- 준비 (postgres). alice가 탈퇴할 사람
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave');
insert into friendships (user_id, friend_id, status) values
  (tests.id('alice'), tests.id('bob'), 'accepted'), (tests.id('carol'), tests.id('alice'), 'accepted'), (tests.id('bob'), tests.id('carol'), 'accepted');
insert into posts (id, author_id, city_id, category, content) values
  (tests.id('apost'), tests.id('alice'), 'seoul', 'tip', 'alice 글'),
  (tests.id('bpost'), tests.id('bob'), 'seoul', 'tip', 'bob 글'),
  (tests.id('cpost'), tests.id('carol'), 'seoul', 'tip', 'carol 글');
insert into comments (id, post_id, author_id, content) values
  (tests.id('a_on_b'), tests.id('bpost'), tests.id('alice'), 'alice가 bob 글에'),
  (tests.id('b_on_a'), tests.id('apost'), tests.id('bob'), 'bob이 alice 글에'),
  (tests.id('c_on_c'), tests.id('cpost'), tests.id('carol'), 'carol 자기 글에');
insert into likes (post_id, user_id) values
  (tests.id('bpost'), tests.id('alice')), (tests.id('cpost'), tests.id('alice')),
  (tests.id('apost'), tests.id('bob')), (tests.id('cpost'), tests.id('bob'));
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code, discoverer_id)
  values ('alicetown', 'Alicetown', 10, 10, 'UTC', 'KR', 'KRW', tests.id('alice'));
insert into visits (user_id, city_id) values (tests.id('alice'), 'alicetown');
insert into user_blocks (blocker_id, blocked_id) values (tests.id('alice'), tests.id('dave')), (tests.id('dave'), tests.id('alice'));
insert into notifications (receiver_id, sender_id, type) values (tests.id('bob'), tests.id('alice'), 'friend_request'), (tests.id('alice'), tests.id('bob'), 'friend_request');

-- 방: G(alice 방장, carol이 bob보다 먼저 들어옴) · L(alice 방장 라운지, bob) · S(alice 혼자) · B(bob 방장, alice 멤버)
insert into chat_rooms (id, name, created_by, is_open, is_anonymous) values
  (tests.id('G'), 'G', tests.id('alice'), false, false), (tests.id('L'), 'L', tests.id('alice'), true, true),
  (tests.id('S'), 'S', tests.id('alice'), false, false), (tests.id('B'), 'B', tests.id('bob'), false, false);
insert into room_members (room_id, user_id, joined_at) values
  (tests.id('G'), tests.id('alice'), now() - interval '3 days'), (tests.id('G'), tests.id('bob'), now() - interval '1 day'),
  (tests.id('G'), tests.id('carol'), now() - interval '2 days'),
  (tests.id('L'), tests.id('alice'), now() - interval '3 days'), (tests.id('L'), tests.id('bob'), now() - interval '1 day'),
  (tests.id('S'), tests.id('alice'), now() - interval '3 days'),
  (tests.id('B'), tests.id('bob'), now() - interval '3 days'), (tests.id('B'), tests.id('alice'), now() - interval '2 days');

-- 메시지는 앱처럼 로그인해서 보냄 (익명 라운지는 트리거가 보낸 사람을 숨기고 따로 기록)
select tests.login(tests.id('alice'));
insert into direct_messages (sender_id, receiver_id, content, is_anonymous) values (tests.id('alice'), tests.id('bob'), 'alice → bob 1:1', false);
insert into direct_messages (sender_id, room_id, content, is_anonymous) values
  (tests.id('alice'), tests.id('G'), 'alice G', false), (tests.id('alice'), tests.id('B'), 'alice B', false),
  (tests.id('alice'), tests.id('S'), 'alice S', false);
insert into direct_messages (sender_id, room_id, content, is_anonymous, nickname) values (null, tests.id('L'), 'alice 익명', true, '가면');
insert into messages (author_id, city_id, content) values (tests.id('alice'), 'seoul', 'alice 도시 채팅');
-- 신고: alice가 bob 글을, bob이 alice 글을
insert into reports (target_type, target_id, reason) values ('post', tests.id('bpost'), 'spam');
select tests.login(tests.id('bob'));
insert into direct_messages (sender_id, receiver_id, content, is_anonymous) values (tests.id('bob'), tests.id('alice'), 'bob → alice 1:1', false);
insert into direct_messages (sender_id, room_id, content, is_anonymous) values (tests.id('bob'), tests.id('G'), 'bob G', false);
insert into messages (author_id, city_id, content) values (tests.id('bob'), 'seoul', 'bob 도시 채팅');
insert into reports (target_type, target_id, reason) values ('post', tests.id('apost'), 'spam');
select tests.logout();
-- 메시지 id (탈퇴 뒤에는 내용이 바뀌어 내용으로 못 찾음)
create temp table mid as
  select content as k, id from direct_messages union all select content, id from messages;
grant select on mid to authenticated;
create function pg_temp.m(k text) returns uuid language sql as $$ select id from mid where mid.k = m.k $$;

-------------------------------------------------------------------------------
-- 1. 막히는 경우: 로그인 안 함·닉네임 틀림·남의 닉네임 (아무것도 안 지워짐)
-------------------------------------------------------------------------------
select tests.login_anon();
select tests.expect_error($$select public.delete_my_account('alice')$$, '42501');
select tests.login(tests.id('alice'));
select tests.expect_error($$select public.delete_my_account('alice ')$$, 'username_mismatch');
select tests.expect_error($$select public.delete_my_account('ALICE')$$, 'username_mismatch');
select tests.expect_error($$select public.delete_my_account(null)$$, 'username_mismatch');
select tests.login(tests.id('bob'));
select tests.expect_error($$select public.delete_my_account('alice')$$, 'username_mismatch');
select tests.logout();
select tests.ok(exists (select 1 from auth.users where id = tests.id('alice')), '막힌 뒤 alice 계정 그대로');
select tests.ok(exists (select 1 from posts where id = tests.id('apost')), '막힌 뒤 alice 글 그대로');

-------------------------------------------------------------------------------
-- 2. alice 탈퇴
-------------------------------------------------------------------------------
create temp table xp_before as select id, xp from profiles where id in (tests.id('bob'), tests.id('carol'));
create temp table nick_before as select nickname from direct_messages where id = pg_temp.m('alice 익명');
grant select on xp_before to authenticated;
select tests.login(tests.id('alice'));
select public.delete_my_account('alice');
select tests.logout();

select tests.ok(not exists (select 1 from auth.users where id = tests.id('alice')), 'auth.users에서 지워짐');
select tests.ok(not exists (select 1 from profiles where id = tests.id('alice')), '프로필 지워짐');

-- 방장 넘기기: G는 가장 오래 있던 carol(bob 아님), L은 bob, S는 방과 메시지가 사라짐, B는 bob 그대로
select tests.ok((select created_by from chat_rooms where id = tests.id('G')) = tests.id('carol'), 'G 방장 → 가장 오래 있던 carol');
select tests.ok((select created_by from chat_rooms where id = tests.id('L')) = tests.id('bob'), 'L(라운지) 방장 → bob');
select tests.ok(not exists (select 1 from chat_rooms where id = tests.id('S')), '혼자 있던 S는 사라짐');
select tests.ok(not exists (select 1 from direct_messages where id = pg_temp.m('alice S')), 'S의 메시지도 사라짐');
select tests.ok((select created_by from chat_rooms where id = tests.id('B')) = tests.id('bob'), 'B 방장 그대로');
select tests.ok(not exists (select 1 from room_members where user_id = tests.id('alice')), 'alice 멤버 행 없음');
select tests.ok((select count(*) from room_members where room_id = tests.id('G')) = 2, 'G에 bob·carol 남음');

-- 메시지: 그룹·라운지·도시 채팅은 표시 문구로 남고 보낸 사람은 비워짐, 남의 메시지는 그대로, 1:1은 사라짐
select tests.ok((select count(*) from direct_messages
                 where id in (pg_temp.m('alice G'), pg_temp.m('alice B'), pg_temp.m('alice 익명'))
                   and sender_id is null and content = '삭제된 메시지입니다' and deleted_at is not null) = 3, '그룹·라운지 메시지는 삭제된 메시지로 남음');
select tests.ok((select nickname from direct_messages where id = pg_temp.m('alice 익명')) = (select nickname from nick_before), '라운지 익명 닉네임은 그대로');
select tests.ok(not exists (select 1 from anonymous_message_senders where sender_id = tests.id('alice')), '익명 작성자 기록 지워짐');
select tests.ok((select author_id is null and content = '삭제된 메시지입니다' and deleted_at is not null from messages where id = pg_temp.m('alice 도시 채팅')), '도시 채팅 메시지는 삭제된 메시지로 남음');
select tests.ok((select content from direct_messages where id = pg_temp.m('bob G')) = 'bob G', 'bob의 그룹 메시지 그대로');
select tests.ok((select content from messages where id = pg_temp.m('bob 도시 채팅')) = 'bob 도시 채팅', 'bob의 도시 채팅 그대로');
select tests.ok(pg_temp.dm_count('alice') = 0, '1:1 대화 사라짐');
select tests.ok(not exists (select 1 from direct_messages where room_id is null and (content like '%1:1')), '1:1 대화 양쪽 모두 사라짐');

-- 글·댓글·좋아요·방문·친구·알림·차단·토큰
select tests.ok(not exists (select 1 from posts where author_id = tests.id('alice')), '글 지워짐');
select tests.ok(not exists (select 1 from comments where id in (tests.id('a_on_b'), tests.id('b_on_a'))), '내 댓글·내 글의 댓글 지워짐');
select tests.ok(exists (select 1 from comments where id = tests.id('c_on_c')), '남의 글의 남의 댓글은 그대로');
select tests.ok(not exists (select 1 from likes where user_id = tests.id('alice') or post_id = tests.id('apost')), '좋아요 지워짐');
select tests.ok((select count(*) from likes where user_id = tests.id('bob') and post_id = tests.id('cpost')) = 1, 'bob의 다른 좋아요는 그대로');
select tests.ok(not exists (select 1 from visits where user_id = tests.id('alice')), '방문 기록 지워짐');
select tests.ok(not exists (select 1 from friendships where tests.id('alice') in (user_id, friend_id)), '친구 관계 지워짐');
select tests.ok((select count(*) from friendships) = 1, 'bob·carol 친구는 그대로');
select tests.ok(not exists (select 1 from notifications where tests.id('alice') in (receiver_id, sender_id)), '알림 지워짐');
select tests.ok(not exists (select 1 from user_blocks where tests.id('alice') in (blocker_id, blocked_id)), '차단 지워짐');

-- XP: 내 좋아요·내 댓글이 지워져도 남의 XP는 그대로 (회귀: 전에는 bob·carol이 좋아요마다 2씩 잃었음)
select tests.ok((select xp from profiles where id = tests.id('bob')) = (select xp from xp_before where id = tests.id('bob')), 'bob XP 그대로');
select tests.ok((select xp from profiles where id = tests.id('carol')) = (select xp from xp_before where id = tests.id('carol')), 'carol XP 그대로');

-- 도시는 남고 등록자만 비움, 신고 기록은 남음
select tests.ok((select discoverer_id is null from cities where name = 'alicetown'), '내가 등록한 도시는 남고 등록자만 비움');
select tests.ok((select count(*) from reports where target_id = tests.id('bpost') and reporter_id is null) = 1, 'alice가 한 신고는 남고 신고자만 비움');
select tests.ok((select count(*) from reports where target_id = tests.id('apost') and reporter_id = tests.id('bob') and target_user_id = tests.id('alice')) = 1, 'alice가 받은 신고는 그대로');

-------------------------------------------------------------------------------
-- 3. 평소 좋아요 취소는 여전히 글쓴이 XP를 회수
-------------------------------------------------------------------------------
select tests.login(tests.id('bob'));
select tests.expect_rows(format('delete from likes where post_id = %L and user_id = %L', tests.id('cpost'), tests.id('bob')), 1);
select tests.logout();
select tests.ok((select xp from profiles where id = tests.id('carol')) = (select xp from xp_before where id = tests.id('carol')) - 2, '평소 취소는 carol XP -2');

-------------------------------------------------------------------------------
-- 4. 남은 사람은 탈퇴한 사람의 메시지 자리를 읽고, 새로 보낸 사람 없는 메시지는 못 만듦
-------------------------------------------------------------------------------
select tests.login(tests.id('carol'));
select tests.expect_rows(format('select 1 from direct_messages where id = %L', pg_temp.m('alice G')), 1);
select tests.expect_error(format('insert into messages (author_id, city_id, content) values (null, %L, %L)', 'seoul', '주인 없음'), 'row-level security');
select tests.logout();

-------------------------------------------------------------------------------
-- 5. 권한
-------------------------------------------------------------------------------
select tests.ok(not has_function_privilege('anon', 'public.delete_my_account(text)', 'execute'), 'anon 실행 권한 없음');
select tests.ok(has_function_privilege('authenticated', 'public.delete_my_account(text)', 'execute'), 'authenticated 실행 권한');

rollback;
