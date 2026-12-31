-- 20261224130000_user_blocks: 차단과 친구에게만 1:1 DM
--   차단: 본인 목록만 읽기·추가·해제, 차단하면 친구 관계·대기 요청 삭제(알림 없음), 차단한 사이(어느 쪽이든)는
--   1:1 DM·친구 요청·수락·상대 글에 댓글·좋아요 불가, 알림 안 만듦. 막힌 오류는 다른 RLS 실패와 같음
--   1:1 DM은 수락된 친구에게만, 친구를 끊거나 차단해도 이전 대화는 읽힘. 그룹방·라운지·도시 채팅은 그대로
--   글·댓글 숨기기는 화면에서만이라 서버는 차단당한 사람에게도 글을 그대로 보여 줌
begin;

-- 실패하면 'SQLSTATE: 메시지', 되면 'OK' (막힌 이유가 오류로 드러나는지 비교)
create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return 'OK';
exception when others then
  return sqlstate || ': ' || sqlerrm;
end $$;
-- 앱 모양 (useMessages.ts)
create function pg_temp.dm(sender text, receiver text, body text) returns text language sql as $$
  select format('insert into direct_messages (sender_id, receiver_id, content, is_anonymous, nickname) values (%L, %L, %L, false, null)',
                tests.id(sender), tests.id(receiver), body)
$$;
create function pg_temp.friends(a text, b text) returns boolean language sql as $$
  select exists (select 1 from public.friendships where least(user_id, friend_id) = least(tests.id(a), tests.id(b))
                                                   and greatest(user_id, friend_id) = greatest(tests.id(a), tests.id(b)))
$$;
create function pg_temp.n(receiver text, sender text) returns int language sql as $$
  select count(*)::int from public.notifications where receiver_id = tests.id(receiver) and sender_id = tests.id(sender)
$$;

-- 준비 (postgres): alice·bob·carol은 서로 친구, dave는 아무와도 친구 아님. 그룹 G·라운지 L에 alice·bob·carol
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave'), tests.create_user('erin');
insert into friendships (user_id, friend_id, status) values
  (tests.id('alice'), tests.id('bob'), 'accepted'), (tests.id('carol'), tests.id('alice'), 'accepted'), (tests.id('bob'), tests.id('carol'), 'accepted');
insert into posts (id, author_id, city_id, category, content) values
  (tests.id('apost'), tests.id('alice'), 'seoul', 'tip', 'alice 글'),
  (tests.id('bpost'), tests.id('bob'), 'seoul', 'tip', 'bob 글'),
  (tests.id('cpost'), tests.id('carol'), 'seoul', 'tip', 'carol 글');
insert into comments (id, post_id, author_id, content) values (tests.id('acomment'), tests.id('cpost'), tests.id('alice'), 'alice 댓글');
insert into chat_rooms (id, name, created_by, is_open, is_anonymous) values
  (tests.id('G'), 'G', tests.id('alice'), false, false), (tests.id('L'), 'L', tests.id('alice'), true, true);
insert into room_members (room_id, user_id)
  select r, tests.id(u) from unnest(array[tests.id('G'), tests.id('L')]) r, unnest(array['alice', 'bob', 'carol']) u;

-------------------------------------------------------------------------------
-- 1. 1:1 DM은 수락된 친구에게만 (방 메시지는 그대로)
-------------------------------------------------------------------------------
select tests.login(tests.id('alice'));
select tests.expect_rows(pg_temp.dm('alice', 'bob', 'alice → bob 예전'), 1);
select tests.expect_rows(pg_temp.dm('alice', 'carol', 'alice → carol 예전'), 1);
select tests.expect_error(pg_temp.dm('alice', 'dave', '모르는 사람'), 'row-level security');
-- 대기 중인 요청은 친구가 아님 (보낸 쪽·받은 쪽 모두)
select tests.expect_rows(format('insert into friendships (user_id, friend_id) values (%L, %L)', tests.id('alice'), tests.id('dave')), 1);
select tests.expect_error(pg_temp.dm('alice', 'dave', '요청 중'), 'row-level security');
select tests.login(tests.id('dave'));
select tests.expect_error(pg_temp.dm('dave', 'alice', '요청 받은 쪽'), 'row-level security');
-- 방 메시지는 친구가 아니어도 그대로 (G 멤버끼리, 라운지 익명)
select tests.login(tests.id('bob'));
select tests.expect_rows(pg_temp.dm('bob', 'alice', 'bob → alice 예전'), 1);
select tests.expect_rows(format('insert into direct_messages (sender_id, room_id, content, is_anonymous, nickname) values (%L, %L, %L, false, null)', tests.id('bob'), tests.id('G'), 'bob 그룹 1'), 1);
select tests.expect_rows(format('insert into direct_messages (sender_id, room_id, content, is_anonymous, nickname) values (null, %L, %L, true, %L)', tests.id('L'), 'bob 익명 1', '가면'), 1);
select tests.logout();

-------------------------------------------------------------------------------
-- 2. 친구를 끊으면 이전 대화는 읽기만, 다시 친구가 되면 보내기 됨
-------------------------------------------------------------------------------
select tests.login(tests.id('carol'));
select tests.expect_rows(pg_temp.dm('carol', 'alice', 'carol → alice 예전'), 1);
select tests.expect_rows(format('delete from friendships where %L in (user_id, friend_id) and %L in (user_id, friend_id)', tests.id('carol'), tests.id('alice')), 1);
select tests.expect_rows($$select id from direct_messages where content in ('alice → carol 예전', 'carol → alice 예전')$$, 2);
select tests.expect_error(pg_temp.dm('carol', 'alice', '끊은 뒤'), 'row-level security');
select tests.login(tests.id('alice'));
select tests.expect_rows($$select id from direct_messages where content in ('alice → carol 예전', 'carol → alice 예전')$$, 2);
select tests.expect_error(pg_temp.dm('alice', 'carol', '끊긴 뒤'), 'row-level security');
-- 다시 친구 (요청 → 수락) → 보내기 됨
select tests.expect_rows(format('insert into friendships (user_id, friend_id) values (%L, %L)', tests.id('alice'), tests.id('carol')), 1);
select tests.login(tests.id('carol'));
select tests.expect_rows(format('update friendships set status = %L where user_id = %L and friend_id = %L', 'accepted', tests.id('alice'), tests.id('carol')), 1);
select tests.expect_rows(pg_temp.dm('carol', 'alice', '다시 친구'), 1);
select tests.logout();

-------------------------------------------------------------------------------
-- 3. alice가 bob을 차단 (useBlocks.ts 모양: blocked_id만)
-------------------------------------------------------------------------------
delete from notifications;
select tests.login(tests.id('alice'));
select tests.expect_rows(format('insert into user_blocks (blocked_id) values (%L)', tests.id('bob')), 1);
select tests.ok((select blocker_id = tests.id('alice') and created_at is not null from user_blocks where blocked_id = tests.id('bob')), '차단한 사람·시각은 서버가 채움');
select tests.expect_rows($$select blocked_id from user_blocks$$, 1);
select tests.logout();
select tests.ok(not pg_temp.friends('alice', 'bob'), '차단하면 친구 해제');
select tests.ok(pg_temp.friends('bob', 'carol') and pg_temp.friends('alice', 'carol'), '다른 친구 관계는 그대로');
select tests.ok(not exists (select 1 from notifications), '차단·친구 해제로 상대에게 알림 없음');

-- bob(차단당한 사람)이 못 하는 것: alice에게 DM·친구 요청, alice 글에 댓글·좋아요
select tests.login(tests.id('bob'));
select tests.expect_error(pg_temp.dm('bob', 'alice', '차단 뒤'), 'row-level security');
select tests.expect_error(format('insert into friendships (user_id, friend_id) values (%L, %L)', tests.id('bob'), tests.id('alice')), 'row-level security');
select tests.expect_error(format('insert into comments (post_id, author_id, content) values (%L, %L, %L)', tests.id('apost'), tests.id('bob'), 'bob 댓글'), 'row-level security');
select tests.expect_error(format('insert into likes (post_id, user_id) values (%L, %L)', tests.id('apost'), tests.id('bob')), 'row-level security');
-- 이전 대화는 읽힘, 글은 서버에서 숨기지 않음 (숨김은 alice 화면에서만)
select tests.expect_rows($$select id from direct_messages where content in ('alice → bob 예전', 'bob → alice 예전')$$, 2);
select tests.expect_rows(format('select id from posts where author_id = %L', tests.id('alice')), 1);
-- 다른 사람 글에는 됨, 단 그 글의 alice 댓글에 답글은 안 됨(20270101070000). 멘션 알림은 alice에게 안 감, 다른 사람(dave)에게는 감
select tests.expect_error(format('insert into comments (post_id, author_id, content, parent_id) values (%L, %L, %L, %L)',
  tests.id('cpost'), tests.id('bob'), '답글', tests.id('acomment')), 'row-level security');
select tests.expect_rows(format('insert into comments (post_id, author_id, content) values (%L, %L, %L)', tests.id('cpost'), tests.id('bob'), '@alice @dave 댓글'), 1);
select tests.expect_rows(format('insert into likes (post_id, user_id) values (%L, %L)', tests.id('cpost'), tests.id('bob')), 1);
-- 그룹방·라운지는 그대로
select tests.expect_rows(format('insert into direct_messages (sender_id, room_id, content, is_anonymous, nickname) values (%L, %L, %L, false, null)', tests.id('bob'), tests.id('G'), 'bob 그룹 2'), 1);
select tests.expect_rows(format('insert into direct_messages (sender_id, room_id, content, is_anonymous, nickname) values (null, %L, %L, true, %L)', tests.id('L'), 'bob 익명 2', '가면'), 1);
-- 새 방에 alice 초대 불가 (친구가 아님)
select tests.expect_error(format('select public.create_group_room(%L, array[%L]::uuid[])', 'bob 새 방', tests.id('alice')), 'row-level security');
select tests.logout();
select tests.ok(pg_temp.n('alice', 'bob') = 0, 'bob → alice 알림(멘션) 없음');
select tests.ok(pg_temp.n('dave', 'bob') = 1 and pg_temp.n('carol', 'bob') = 2, 'dave 멘션, carol 댓글·좋아요 알림은 감');

-- alice(차단한 사람)도 bob에게 DM·친구 요청, bob 글에 댓글·좋아요 불가. 이전 대화는 읽힘, 그룹 메시지는 읽힘(접기는 화면에서)
select tests.login(tests.id('alice'));
select tests.expect_error(pg_temp.dm('alice', 'bob', '차단한 쪽'), 'row-level security');
select tests.expect_error(format('insert into friendships (user_id, friend_id) values (%L, %L)', tests.id('alice'), tests.id('bob')), 'row-level security');
select tests.expect_error(format('insert into comments (post_id, author_id, content) values (%L, %L, %L)', tests.id('bpost'), tests.id('alice'), 'alice 댓글'), 'row-level security');
select tests.expect_error(format('insert into likes (post_id, user_id) values (%L, %L)', tests.id('bpost'), tests.id('alice')), 'row-level security');
select tests.expect_rows($$select id from direct_messages where content in ('alice → bob 예전', 'bob → alice 예전', 'bob 그룹 2', 'bob 익명 2')$$, 4);
-- 다른 사람(carol)과는 그대로
select tests.expect_rows(pg_temp.dm('alice', 'carol', '차단과 무관'), 1);
select tests.expect_rows(format('insert into comments (post_id, author_id, content) values (%L, %L, %L)', tests.id('cpost'), tests.id('alice'), '@bob 보세요'), 1);
select tests.logout();
select tests.ok(pg_temp.n('bob', 'alice') = 0, 'alice → bob 멘션 알림도 없음');
select tests.login(tests.id('carol'));
select tests.expect_rows(format('insert into comments (post_id, author_id, content) values (%L, %L, %L)', tests.id('apost'), tests.id('carol'), 'carol → alice 글'), 1);
select tests.logout();
select tests.ok(pg_temp.n('alice', 'carol') = 1, '제3자 알림은 그대로');

-- 막힌 오류는 다른 이유로 막힌 것과 SQLSTATE·문구가 같음 (차단 여부를 오류로 알아낼 수 없음)
select tests.login(tests.id('bob'));
select tests.ok(pg_temp.err(pg_temp.dm('bob', 'alice', 'x')) = pg_temp.err(pg_temp.dm('bob', 'dave', 'x')), 'DM: 차단 = 친구 아님');
select tests.ok(pg_temp.err(format('insert into friendships (user_id, friend_id) values (%L, %L)', tests.id('bob'), tests.id('alice')))
  = pg_temp.err(format('insert into friendships (user_id, friend_id) values (%L, %L)', tests.id('bob'), tests.id('bob'))), '친구 요청: 차단 = 나에게 요청');
select tests.ok(pg_temp.err(format('insert into comments (post_id, author_id, content) values (%L, %L, %L)', tests.id('apost'), tests.id('bob'), 'x'))
  = pg_temp.err(format('insert into comments (post_id, author_id, content) values (%L, %L, %L)', tests.id('cpost'), tests.id('dave'), 'x')), '댓글: 차단 = 남의 이름');
select tests.ok(pg_temp.err(format('insert into likes (post_id, user_id) values (%L, %L)', tests.id('apost'), tests.id('bob')))
  = pg_temp.err(format('insert into likes (post_id, user_id) values (%L, %L)', tests.id('cpost'), tests.id('dave'))), '좋아요: 차단 = 남의 이름');
select tests.ok(pg_temp.err(pg_temp.dm('bob', 'alice', 'x')) like '42501: new row violates row-level security policy%', 'RLS 오류 그대로');

-- 차단 목록은 본인 것만: bob은 alice의 행을 못 읽고·못 지우고·대신 못 만듦, 판정 함수도 못 부름
select tests.expect_rows($$select * from user_blocks$$, 0);
select tests.expect_rows(format('delete from user_blocks where blocker_id = %L', tests.id('alice')), 0);
select tests.expect_error(format('insert into user_blocks (blocker_id, blocked_id) values (%L, %L)', tests.id('alice'), tests.id('carol')), 'permission denied for table user_blocks');
select tests.expect_error(format('insert into user_blocks (blocked_id, created_at) values (%L, now() - interval %L)', tests.id('carol'), '1 year'), 'permission denied for table user_blocks');
select tests.expect_error(format('update user_blocks set blocked_id = %L', tests.id('carol')), 'permission denied for table user_blocks');
select tests.expect_error(format('select private.is_blocked_between(%L, %L)', tests.id('alice'), tests.id('bob')), 'permission denied for schema private');
-- 나 자신은 차단 못 함, 같은 사람 두 번은 이미 처리됨(23505)
select tests.expect_error(format('insert into user_blocks (blocked_id) values (%L)', tests.id('bob')), 'user_blocks_not_self');
select tests.login(tests.id('alice'));
select tests.expect_error(format('insert into user_blocks (blocked_id) values (%L)', tests.id('bob')), '23505');
select tests.login_anon();
select tests.expect_error($$select * from user_blocks$$, 'permission denied for table user_blocks');
select tests.logout();
-- API(public)에 차단 여부를 돌려주는 함수가 없음. 내 데이터 내보내기는 내가 한 차단(본인이 원래 읽을 수 있는 행)만 넣음
--   (나를 차단한 행이 안 나가는지는 20261227110000_export_my_data 테스트가 확인)
--   대화 목록 미리보기는 호출한 사람 권한(security invoker)이라 내가 한 차단만 읽음 (차단당한 쪽 목록이 그대로인지는 20261228130000 테스트)
select tests.ok(not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosrc ilike '%user_blocks%'
  and proname <> 'export_my_data' and not (proname = 'my_chat_previews' and not prosecdef)), 'public 함수는 user_blocks를 안 읽음 (내보내기, 호출자 권한 미리보기 빼고)');
select tests.ok(not has_schema_privilege('authenticated', 'private', 'usage') and not has_schema_privilege('anon', 'private', 'usage'), 'private 스키마는 API 역할이 못 씀');

-- 기존 도배 제한과 같이: 막힌 DM은 한도에 안 셈. bob은 1분 안에 방 메시지 5개(익명 포함)를 보냄 → 25개 더, 31번째는 한도
select tests.ok((select count(*) from direct_messages where sender_id = tests.id('bob'))
  + (select count(*) from anonymous_message_senders where sender_id = tests.id('bob')) = 5, 'bob이 보낸 메시지 5개');
select tests.login(tests.id('bob'));
do $$ begin
  for i in 1..35 loop
    perform tests.expect_error(pg_temp.dm('bob', 'alice', '반복 ' || i), 'row-level security');
  end loop;
  for i in 1..25 loop
    insert into direct_messages (sender_id, room_id, content) values (tests.id('bob'), tests.id('G'), 'bob 그룹 반복 ' || i);
  end loop;
end $$;
select tests.expect_error(format('insert into direct_messages (sender_id, room_id, content) values (%L, %L, %L)', tests.id('bob'), tests.id('G'), 'bob 그룹 31'), 'rate_limited:direct_messages');
select tests.logout();

-- 서비스 키(auth.uid() 없음)는 정책을 거치지 않음. 알림은 서비스 키로 넣어도 차단한 사이면 안 만듦
select tests.expect_rows(pg_temp.dm('bob', 'alice', '서비스'), 1);
select tests.expect_rows(format('insert into notifications (receiver_id, sender_id, type) values (%L, %L, %L)', tests.id('alice'), tests.id('bob'), 'like'), 0);
select tests.expect_rows(format('insert into notifications (receiver_id, sender_id, type) values (%L, %L, %L)', tests.id('bob'), tests.id('alice'), 'like'), 0);
select tests.expect_rows(format('insert into notifications (receiver_id, sender_id, type) values (%L, %L, %L)', tests.id('alice'), tests.id('carol'), 'like'), 1);

-------------------------------------------------------------------------------
-- 4. 대기 중인 요청: 차단하면 지움, 그사이 남은 요청은 수락 불가
-------------------------------------------------------------------------------
-- alice → dave 요청(1번에서 보냄)이 있는 채로 dave가 alice 차단 → 요청 삭제
select tests.login(tests.id('dave'));
select tests.expect_rows(format('insert into user_blocks (blocked_id) values (%L)', tests.id('alice')), 1);
select tests.logout();
select tests.ok(not pg_temp.friends('alice', 'dave'), '대기 요청도 삭제');
-- 동시에 들어온 요청이 남아도(서비스 키로 흉내) 차단한 사이는 수락 불가
insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('dave'));
select tests.login(tests.id('dave'));
select tests.expect_error(format('update friendships set status = %L where user_id = %L and friend_id = %L', 'accepted', tests.id('alice'), tests.id('dave')), 'row-level security');
select tests.logout();

-------------------------------------------------------------------------------
-- 5. 해제: 다시 할 수 있게 되지만 친구는 자동으로 안 돌아옴, 바로 다시 차단 가능
-------------------------------------------------------------------------------
-- 3에서 채운 bob의 1분 도배 한도는 창 밖으로 옮김
update direct_messages set created_at = now() - interval '2 minutes'
  where sender_id = tests.id('bob') or id in (select message_id from anonymous_message_senders where sender_id = tests.id('bob'));
select tests.login(tests.id('alice'));
select tests.expect_rows(format('delete from user_blocks where blocked_id = %L', tests.id('bob')), 1);
select tests.logout();
select tests.ok(not pg_temp.friends('alice', 'bob'), '해제해도 친구는 안 돌아옴');
select tests.login(tests.id('bob'));
select tests.expect_error(pg_temp.dm('bob', 'alice', '해제 뒤 친구 전'), 'row-level security');
select tests.expect_rows(format('insert into comments (post_id, author_id, content) values (%L, %L, %L)', tests.id('apost'), tests.id('bob'), '해제 뒤 댓글'), 1);
select tests.expect_rows(format('insert into likes (post_id, user_id) values (%L, %L)', tests.id('apost'), tests.id('bob')), 1);
select tests.expect_rows(format('insert into friendships (user_id, friend_id) values (%L, %L)', tests.id('bob'), tests.id('alice')), 1);
select tests.login(tests.id('alice'));
select tests.expect_rows(format('update friendships set status = %L where user_id = %L and friend_id = %L', 'accepted', tests.id('bob'), tests.id('alice')), 1);
select tests.expect_rows(pg_temp.dm('alice', 'bob', '다시 친구'), 1);
select tests.logout();
select tests.ok(pg_temp.n('alice', 'bob') = 3, '해제 뒤 알림은 다시 감 (댓글·좋아요·친구 요청)');
-- 바로 다시 차단 → 다시 친구 해제·DM 불가
select tests.login(tests.id('alice'));
select tests.expect_rows(format('insert into user_blocks (blocked_id) values (%L)', tests.id('bob')), 1);
select tests.expect_error(pg_temp.dm('alice', 'bob', '다시 차단'), 'row-level security');
select tests.logout();
select tests.ok(not pg_temp.friends('alice', 'bob'), '다시 차단하면 다시 해제');

-------------------------------------------------------------------------------
-- 6. 탈퇴하면 차단 기록도 지워짐 (양쪽)
-------------------------------------------------------------------------------
select tests.login(tests.id('erin'));
select tests.expect_rows(format('insert into user_blocks (blocked_id) values (%L)', tests.id('dave')), 1);
select tests.logout();
delete from auth.users where id in (tests.id('dave'), tests.id('bob'));
select tests.ok(not exists (select 1 from user_blocks where tests.id('dave') in (blocker_id, blocked_id) or tests.id('bob') in (blocker_id, blocked_id)), '탈퇴한 사람의 차단 기록 없음');

rollback;
