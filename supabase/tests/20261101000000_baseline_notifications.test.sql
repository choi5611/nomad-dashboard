-- 기존 규칙: 알림은 DB 트리거만 만든다 (notify_on_like·notify_on_comment·notify_on_friend_request), 받은 사람만 읽고 읽음 표시
--   좋아요: 글 작성자에게, 자기 글 제외, 같은 사람·같은 글은 한 번만 / 댓글: 답글(부모 댓글 작성자) → 멘션 → 글 작성자, 한 사람에게 한 번, 본인 제외
--   친구 요청: 받은 사람에게. 멘션 글자 규칙은 20261222100100 테스트에 있음
-- + 20261222132100: 받은 사람은 읽음 표시(is_read)만 바꿈 → 내 알림을 고쳐 남의 좋아요 알림을 막을 수 없음
begin;

-- 받은 사람·종류별 알림 수 (RLS 무시, postgres로 셈)
create function pg_temp.n(receiver text, kind text) returns int language sql as $$
  select count(*)::int from public.notifications where receiver_id = tests.id(receiver) and type = kind
$$;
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
-- 로그인한 사람이 댓글 달기 (앱처럼 id는 서버가 정함), 만든 댓글 id를 돌려줌
create function pg_temp.comment(post text, body text, parent text default null) returns uuid language sql as $$
  insert into public.comments (post_id, author_id, content, parent_id)
  values (tests.id(post), auth.uid(), body, (select id from public.comments where content = parent))
  returning id
$$;

-- 준비 (postgres): alice 글, bob 글
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave');
insert into posts (id, author_id, city_id, category, content) values
  (tests.id('apost'), tests.id('alice'), 'seoul', 'free', 'alice 글'),
  (tests.id('bpost'), tests.id('bob'), 'seoul', 'free', 'bob 글');

-------------------------------------------------------------------------------
-- 좋아요
-------------------------------------------------------------------------------
select tests.login(tests.id('bob'));
insert into likes (post_id, user_id) values (tests.id('apost'), tests.id('bob'));
select tests.logout();
select tests.ok((select count(*) = 1 and bool_and(sender_id = tests.id('bob') and post_id = tests.id('apost') and comment_id is null and not is_read)
  from notifications where receiver_id = tests.id('alice') and type = 'like'), '좋아요 → 글 작성자에게 like 알림 (보낸 사람·글, 안 읽음)');
-- 자기 글 좋아요는 알림 없음
select tests.login(tests.id('alice'));
insert into likes (post_id, user_id) values (tests.id('apost'), tests.id('alice'));
select tests.logout();
select tests.ok(pg_temp.n('alice', 'like') = 1, '자기 글 좋아요는 알림 없음');
-- 눌렀다 뺐다 반복해도 한 번 (같은 사람·같은 글)
select tests.login(tests.id('bob'));
delete from likes where post_id = tests.id('apost') and user_id = tests.id('bob');
insert into likes (post_id, user_id) values (tests.id('apost'), tests.id('bob'));
delete from likes where post_id = tests.id('apost') and user_id = tests.id('bob');
insert into likes (post_id, user_id) values (tests.id('apost'), tests.id('bob'));
select tests.logout();
select tests.ok(pg_temp.n('alice', 'like') = 1, '좋아요 반복은 알림 한 번');
-- 다른 사람 좋아요는 따로
select tests.login(tests.id('carol'));
insert into likes (post_id, user_id) values (tests.id('apost'), tests.id('carol'));
select tests.logout();
select tests.ok(pg_temp.n('alice', 'like') = 2, '다른 사람 좋아요는 알림 하나 더');

-------------------------------------------------------------------------------
-- 댓글·답글
-------------------------------------------------------------------------------
-- 남의 글에 댓글 → 글 작성자에게 comment (comment_id 포함)
select tests.login(tests.id('bob'));
select pg_temp.comment('apost', 'bob 댓글');
select tests.logout();
select tests.ok((select count(*) = 1 and bool_and(sender_id = tests.id('bob') and post_id = tests.id('apost') and comment_id = (select id from comments where content = 'bob 댓글'))
  from notifications where receiver_id = tests.id('alice') and type = 'comment'), '댓글 → 글 작성자에게 comment 알림 (댓글 id 포함)');
-- 내 글에 내 댓글은 알림 없음
select tests.login(tests.id('alice'));
select pg_temp.comment('apost', 'alice 자기 글 댓글');
select tests.logout();
select tests.ok((select count(*) from notifications where sender_id = tests.id('alice')) = 0, '자기 글 댓글은 알림 없음');
-- 남의 댓글에 답글 → 부모 댓글 작성자에게 reply, 글 작성자에게 comment
select tests.login(tests.id('carol'));
select pg_temp.comment('apost', 'carol 답글', 'bob 댓글');
select tests.logout();
select tests.ok(pg_temp.n('bob', 'reply') = 1 and pg_temp.n('alice', 'comment') = 2, '답글 → 부모 작성자 reply + 글 작성자 comment');
-- 글 작성자의 댓글에 답글 → 글 작성자는 reply 하나만 (comment 중복 없음)
select tests.login(tests.id('dave'));
select pg_temp.comment('apost', 'dave 답글', 'alice 자기 글 댓글');
select tests.logout();
select tests.ok(pg_temp.n('alice', 'reply') = 1 and pg_temp.n('alice', 'comment') = 2, '글 작성자 댓글에 답글 → reply 하나만');
-- 내 댓글에 내가 답글 → 글 작성자에게 comment만
select tests.login(tests.id('bob'));
select pg_temp.comment('apost', 'bob 자기 답글', 'bob 댓글');
select tests.logout();
select tests.ok(pg_temp.n('bob', 'reply') = 1 and pg_temp.n('alice', 'comment') = 3, '자기 댓글에 답글 → 본인 알림 없음, 글 작성자 comment');
-- 글 작성자가 남의 댓글에 답글 → 부모 작성자에게 reply만
select tests.login(tests.id('alice'));
select pg_temp.comment('apost', 'alice 답글', 'bob 댓글');
select tests.logout();
select tests.ok(pg_temp.n('bob', 'reply') = 2 and (select count(*) from notifications where sender_id = tests.id('alice')) = 1, '글 작성자 답글 → 부모 작성자 reply만');
-- 답글 + 멘션 + 글 작성자가 모두 같은 사람이어도 한 번 (bob 글의 bob 댓글에 carol이 @bob 답글)
select tests.login(tests.id('bob'));
select pg_temp.comment('bpost', 'bob 글 bob 댓글');
select tests.login(tests.id('carol'));
select pg_temp.comment('bpost', '@bob 확인', 'bob 글 bob 댓글');
select tests.logout();
select tests.ok((select count(*) from notifications where receiver_id = tests.id('bob') and sender_id = tests.id('carol') and post_id = tests.id('bpost')) = 1
  and (select type from notifications where receiver_id = tests.id('bob') and sender_id = tests.id('carol') and post_id = tests.id('bpost')) = 'reply',
  '답글·멘션·글 작성자가 같으면 reply 한 번');

-------------------------------------------------------------------------------
-- 친구 요청 (UserProfileModal.tsx 모양)
-------------------------------------------------------------------------------
select tests.login(tests.id('carol'));
insert into friendships (user_id, friend_id) values (tests.id('carol'), tests.id('dave'));
select tests.logout();
select tests.ok((select count(*) = 1 and bool_and(sender_id = tests.id('carol') and post_id is null) from notifications where receiver_id = tests.id('dave') and type = 'friend_request'),
  '친구 요청 → 받은 사람에게 friend_request');
-- 수락은 새 알림 없음
select tests.login(tests.id('dave'));
update friendships set status = 'accepted' where user_id = tests.id('carol') and friend_id = tests.id('dave');
select tests.logout();
select tests.ok((select count(*) from notifications where type = 'friend_request') = 1 and (select count(*) from notifications where receiver_id = tests.id('carol')) = 0, '수락은 알림 없음');

-------------------------------------------------------------------------------
-- 읽기·읽음 표시 (NotificationCenter.tsx 모양)
-------------------------------------------------------------------------------
-- 받은 사람만 읽음
select tests.login(tests.id('alice'));
select tests.ok((select count(*) from notifications) = (select pg_temp.n('alice', 'like') + pg_temp.n('alice', 'comment') + pg_temp.n('alice', 'reply')), 'alice: 내 알림만 보임');
select tests.ok(not exists (select 1 from notifications where receiver_id <> tests.id('alice')), 'alice: 남의 알림 안 보임');
select tests.login_anon();
select tests.ok((select count(*) from notifications) = 0, 'anon: 알림 안 보임');
-- 읽음 표시: 하나 / 전부
select tests.login(tests.id('alice'));
select tests.expect_rows($$update notifications set is_read = true where id = (select id from notifications where type = 'reply')$$, 1);
select tests.expect_rows($$update notifications set is_read = true where receiver_id = tests.id('alice') and is_read = false$$, 5);
-- 막혀야 함: 남의 알림 읽음 표시·지우기
select pg_temp.blocked($$update notifications set is_read = true where receiver_id = tests.id('bob')$$);
select pg_temp.blocked($$delete from notifications where receiver_id = tests.id('bob')$$);
select tests.login_anon();
select pg_temp.blocked($$update notifications set is_read = true$$);
select tests.logout();
select tests.ok((select bool_and(not is_read) from notifications where receiver_id = tests.id('bob')) and pg_temp.n('bob', 'reply') = 3, 'bob 알림 그대로');
select tests.ok((select bool_and(is_read) from notifications where receiver_id = tests.id('alice')), 'alice 알림 모두 읽음');

-- 막혀야 함 (20261222132100): 받은 사람도 읽음 표시 말고는 못 바꿈
-- 예전엔 bob이 자기 알림을 (carol, alice 글) 좋아요처럼 고쳐 두면 notify_on_like 중복 검사에 걸려 carol 좋아요 알림이 alice에게 안 갔음
insert into posts (id, author_id, city_id, category, content) values (tests.id('apost2'), tests.id('alice'), 'seoul', 'free', 'alice 글2');
select tests.login(tests.id('bob'));
select pg_temp.blocked($$update notifications set sender_id = tests.id('carol'), post_id = tests.id('apost2'), type = 'like' where receiver_id = tests.id('bob')$$);
select pg_temp.blocked($$update notifications set type = 'like' where receiver_id = tests.id('bob')$$);
select pg_temp.blocked($$update notifications set created_at = now() + interval '1 year' where receiver_id = tests.id('bob')$$);
select tests.login(tests.id('carol'));
insert into likes (post_id, user_id) values (tests.id('apost2'), tests.id('carol'));
select tests.logout();
select tests.ok(exists (select 1 from notifications where receiver_id = tests.id('alice') and sender_id = tests.id('carol') and post_id = tests.id('apost2') and type = 'like'),
  '남의 좋아요 알림은 막을 수 없음');

-------------------------------------------------------------------------------
-- 엣지: 지운 글·댓글의 알림은 함께 지워짐 (눌러도 빈 화면이 안 나오게)
-------------------------------------------------------------------------------
select tests.login(tests.id('carol'));
delete from comments where content = 'carol 답글';
select tests.logout();
select tests.ok(not exists (select 1 from notifications where comment_id is not null and comment_id not in (select id from comments)), '지운 댓글의 알림 없음');
select tests.ok(pg_temp.n('bob', 'reply') = 2, 'carol 답글의 reply 알림 지워짐');
select tests.login(tests.id('alice'));
delete from posts where id = tests.id('apost');
select tests.logout();
select tests.ok(not exists (select 1 from notifications where post_id = tests.id('apost')), '지운 글의 알림 모두 지워짐');

rollback;
