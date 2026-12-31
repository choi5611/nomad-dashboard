-- 기존 규칙: 글·댓글·좋아요·도시 채팅·1:1 DM의 읽기/쓰기/지우기 (RLS) + 길이 제한
--   글·댓글·좋아요·도시 채팅은 누구나(비로그인 포함) 읽음, 쓰기·지우기는 본인 것만. 글·댓글은 수정 없음(20261221214457 테스트)
--   도시 채팅은 직접 못 지움(delete_own_message 함수만, 20261222090200 테스트). 1:1 DM은 보낸 사람·받은 사람만 읽음
--   길이: 글 5000, 댓글 1000, 도시 채팅 1000, DM 2000자. DM은 '[SYSTEM]'으로 시작 못 함(공지 위장)
--   비로그인 INSERT 거부·서버 기본값 컬럼은 20261221230000 테스트에 있음
begin;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'); -- 글·채팅은 있는 도시에만 (20270101050000)

create function pg_temp.blocked(sql text) returns void language plpgsql as $$
declare n int;
begin
  begin
    execute sql;
    get diagnostics n = row_count;
  exception when insufficient_privilege then
    return;
  end;
  if n <> 0 then
    raise exception 'FAIL 막혀야 하는데 %행  <- %', n, sql;
  end if;
end $$;

-- 준비 (postgres)
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
insert into posts (id, author_id, city_id, category, content) values
  (tests.id('apost'), tests.id('alice'), 'seoul', 'tip', 'alice 글'),
  (tests.id('bpost'), tests.id('bob'), 'seoul', 'tip', 'bob 글');
insert into comments (id, post_id, author_id, content) values (tests.id('bcomment'), tests.id('apost'), tests.id('bob'), 'bob 댓글');
insert into likes (post_id, user_id) values (tests.id('apost'), tests.id('bob'));
insert into messages (id, content, author_id, city_id) values (tests.id('bmsg'), 'bob 채팅', tests.id('bob'), 'seoul');
insert into friendships (user_id, friend_id, status) values (tests.id('alice'), tests.id('bob'), 'accepted'); -- 1:1 DM은 친구끼리 (20261224130000)
insert into direct_messages (id, sender_id, receiver_id, content) values (tests.id('dm'), tests.id('alice'), tests.id('bob'), 'alice → bob');

-------------------------------------------------------------------------------
-- 읽기: 공개 피드·도시 채팅은 비로그인도
-------------------------------------------------------------------------------
select tests.login_anon();
select tests.expect_rows($$select id from posts$$, 2);
select tests.expect_rows($$select id from comments$$, 1);
select tests.expect_rows($$select id from likes$$, 1);
select tests.expect_rows($$select id from messages$$, 1);
select tests.expect_rows($$select id from direct_messages$$, 0);
select tests.login(tests.id('carol'));
select tests.expect_rows($$select id from posts$$, 2);
select tests.expect_rows($$select id from messages$$, 1);

-------------------------------------------------------------------------------
-- 1:1 DM: 보낸 사람·받은 사람만 읽음, 남 이름으로 못 보냄
-------------------------------------------------------------------------------
select tests.expect_rows($$select id from direct_messages$$, 0); -- carol은 제3자
select tests.login(tests.id('alice'));
select tests.expect_rows($$select id from direct_messages where id = tests.id('dm')$$, 1);
select tests.login(tests.id('bob'));
select tests.expect_rows($$select id from direct_messages where id = tests.id('dm')$$, 1);
-- 답장 (useMessages.ts 모양)
select tests.expect_rows($$insert into direct_messages (sender_id, content, is_anonymous, nickname, receiver_id) values (tests.id('bob'), 'bob → alice', false, null, tests.id('alice'))$$, 1);
-- 막혀야 함: alice가 보낸 것처럼, 받는 사람도 방도 없이
select tests.expect_error($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('alice'), tests.id('carol'), '위장')$$, 'row-level security');
select tests.expect_error($$insert into direct_messages (sender_id, content) values (tests.id('bob'), '받는 사람 없음')$$, 'row-level security');
-- 막혀야 함: 받은 DM 고치기·지우기 (지우기는 delete_own_message만)
select pg_temp.blocked($$update direct_messages set content = '고침' where id = tests.id('dm')$$);
select pg_temp.blocked($$delete from direct_messages where id = tests.id('dm')$$);
select pg_temp.blocked($$delete from direct_messages where sender_id = tests.id('bob')$$);
select tests.logout();
select tests.ok((select content from direct_messages where id = tests.id('dm')) = 'alice → bob', 'DM 원문 그대로');

-- '[SYSTEM]' 공지 위장 거부 (앞 공백 포함), 서버(postgres)는 씀
select tests.login(tests.id('alice'));
select tests.expect_error($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('alice'), tests.id('bob'), '[SYSTEM] 공지')$$, 'reserved prefix');
select tests.expect_error($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('alice'), tests.id('bob'), '   [SYSTEM]공지')$$, 'reserved prefix');
-- 엣지: 접두어가 아닌 곳, 앞에 다른 글자 → 됨 (화면도 startsWith('[SYSTEM]')만 공지로 그림)
select tests.expect_rows($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('alice'), tests.id('bob'), '공지는 [SYSTEM]으로 시작')$$, 1);
select tests.expect_rows($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('alice'), tests.id('bob'), 'x[SYSTEM]')$$, 1);
select tests.logout();
insert into direct_messages (sender_id, receiver_id, content) values (null, tests.id('bob'), '[SYSTEM] 서버 공지');

-------------------------------------------------------------------------------
-- 쓰기: 본인 이름으로만
-------------------------------------------------------------------------------
select tests.login(tests.id('carol'));
select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (tests.id('carol'), 'seoul', 'tip', 'carol 글')$$, 1);
select tests.expect_rows($$insert into comments (post_id, author_id, content) values (tests.id('apost'), tests.id('carol'), 'carol 댓글')$$, 1);
select tests.expect_rows($$insert into likes (post_id, user_id) values (tests.id('apost'), tests.id('carol'))$$, 1);
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('carol 채팅', tests.id('carol'), 'seoul')$$, 1);
-- 막혀야 함: 남 이름으로
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'tip', '위장 글')$$, 'row-level security');
select tests.expect_error($$insert into comments (post_id, author_id, content) values (tests.id('apost'), tests.id('alice'), '위장 댓글')$$, 'row-level security');
select tests.expect_error($$insert into likes (post_id, user_id) values (tests.id('bpost'), tests.id('alice'))$$, 'row-level security');
select tests.expect_error($$insert into messages (content, author_id, city_id) values ('위장 채팅', tests.id('alice'), 'seoul')$$, 'row-level security');
-- 막혀야 함: 없는 글에 댓글·좋아요
select tests.expect_error($$insert into comments (post_id, author_id, content) values (gen_random_uuid(), tests.id('carol'), '없는 글')$$, '23503');
select tests.expect_error($$insert into likes (post_id, user_id) values (gen_random_uuid(), tests.id('carol'))$$, '23503');
select tests.logout();
select tests.ok((select count(*) from posts) = 3 and (select count(*) from comments) = 2 and (select count(*) from likes) = 2 and (select count(*) from messages) = 2,
  '본인 이름으로 쓴 것만 남음');

-------------------------------------------------------------------------------
-- 지우기·고치기: 본인 것만
-------------------------------------------------------------------------------
select tests.login(tests.id('carol'));
-- 막혀야 함: 남의 글·댓글·좋아요, 도시 채팅(본인 것도 직접은 안 됨), 좋아요 옮기기
select pg_temp.blocked($$delete from posts where id = tests.id('apost')$$);
select pg_temp.blocked($$delete from posts where author_id <> tests.id('carol')$$);
select pg_temp.blocked($$delete from comments where id = tests.id('bcomment')$$);
select pg_temp.blocked($$delete from likes where user_id = tests.id('bob')$$);
select pg_temp.blocked($$update likes set post_id = tests.id('bpost') where user_id = tests.id('carol')$$);
select pg_temp.blocked($$update likes set user_id = tests.id('bob') where user_id = tests.id('carol')$$);
select pg_temp.blocked($$delete from messages where id = tests.id('bmsg')$$);
select pg_temp.blocked($$delete from messages where author_id = tests.id('carol')$$);
select pg_temp.blocked($$update messages set content = '고침' where id = tests.id('bmsg')$$);
select pg_temp.blocked($$update messages set content = '내 것 고침' where author_id = tests.id('carol')$$);
-- 비로그인
select tests.login_anon();
select pg_temp.blocked($$delete from posts$$);
select pg_temp.blocked($$delete from comments$$);
select pg_temp.blocked($$delete from likes$$);
select pg_temp.blocked($$delete from messages$$);
select pg_temp.blocked($$update messages set content = 'x'$$);
select tests.logout();
select tests.ok((select count(*) from posts) = 3 and (select count(*) from comments) = 2 and (select count(*) from likes) = 2 and (select count(*) from messages) = 2,
  '막힌 지우기 뒤 그대로');
select tests.ok((select content from messages where id = tests.id('bmsg')) = 'bob 채팅', '채팅 원문 그대로');

-- 본인 좋아요 취소 (usePostLike.ts), 본인 글 삭제 (usePostDelete.ts) → 달린 댓글·좋아요도 지워짐
select tests.login(tests.id('carol'));
select tests.expect_rows($$delete from likes where post_id = tests.id('apost') and user_id = tests.id('carol')$$, 1);
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from posts where id = tests.id('apost')$$, 1);
select tests.logout();
select tests.ok(not exists (select 1 from comments where post_id = tests.id('apost')) and not exists (select 1 from likes where post_id = tests.id('apost')),
  '글 삭제로 댓글·좋아요도 지워짐');

-------------------------------------------------------------------------------
-- 엣지: 길이 한도 정확히 N자는 되고 N+1자는 거부
-------------------------------------------------------------------------------
select tests.login(tests.id('bob'));
select tests.expect_rows(format($$insert into posts (author_id, city_id, category, content) values (tests.id('bob'), 'seoul', 'tip', %L)$$, repeat('가', 5000)), 1);
select tests.expect_error(format($$insert into posts (author_id, city_id, category, content) values (tests.id('bob'), 'seoul', 'tip', %L)$$, repeat('가', 5001)), 'posts_len');
select tests.expect_rows(format($$insert into comments (post_id, author_id, content) values (tests.id('bpost'), tests.id('bob'), %L)$$, repeat('가', 1000)), 1);
select tests.expect_error(format($$insert into comments (post_id, author_id, content) values (tests.id('bpost'), tests.id('bob'), %L)$$, repeat('가', 1001)), 'comments_len');
select tests.expect_rows(format($$insert into messages (content, author_id, city_id) values (%L, tests.id('bob'), 'seoul')$$, repeat('가', 1000)), 1);
select tests.expect_error(format($$insert into messages (content, author_id, city_id) values (%L, tests.id('bob'), 'seoul')$$, repeat('가', 1001)), 'messages_len');
select tests.expect_rows(format($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('bob'), tests.id('alice'), %L)$$, repeat('가', 2000)), 1);
select tests.expect_error(format($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('bob'), tests.id('alice'), %L)$$, repeat('가', 2001)), 'dm_len');
-- 이모지(서로게이트 쌍)도 한 글자
select tests.expect_rows(format($$insert into comments (post_id, author_id, content) values (tests.id('bpost'), tests.id('bob'), %L)$$, repeat('😀', 1000)), 1);
select tests.logout();

rollback;
