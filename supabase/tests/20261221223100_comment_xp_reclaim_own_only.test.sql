-- 20261221223100_comment_xp_reclaim_own_only: 댓글 삭제 시 -5 환수는 작성자 본인이 직접 지울 때만
--   (글·부모 댓글 삭제의 cascade로 지워지는 남의 댓글은 환수하지 않음, 0 아래로 내려가지 않음)
-- 운영 트리거 기준 XP: 글 작성 +10 / 글 삭제 -10(작성자) / 댓글 작성 +5 / 본인 댓글 삭제 -5, 모두 0 미만 없음
begin;

create function pg_temp.xp(name text) returns int language sql as $$
  select xp from public.profiles where id = tests.id(name)
$$;

-- 준비 (postgres로 넣어도 XP 지급 트리거는 돎 → 아래에서 기준값 100으로 맞춤)
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
insert into posts (id, author_id, city_id, category, content) values
  (tests.id('post1'), tests.id('alice'), 'seoul', 'tip', '글1'),
  (tests.id('post2'), tests.id('alice'), 'seoul', 'tip', '글2');
insert into comments (id, post_id, author_id, content, parent_id) values
  -- post1: bob 댓글, 그 댓글에 carol 답글, alice 본인 댓글 → alice가 글을 지울 때
  (tests.id('p1-bob'), tests.id('post1'), tests.id('bob'), 'bob 댓글', null),
  (tests.id('p1-carol-reply'), tests.id('post1'), tests.id('carol'), 'carol 답글', tests.id('p1-bob')),
  (tests.id('p1-alice'), tests.id('post1'), tests.id('alice'), 'alice 댓글', null),
  -- post2: bob 단독 댓글 / carol 답글이 달린 bob 댓글 / 0 밑으로 테스트용 bob 댓글 / 서비스 키 삭제용 carol 댓글
  (tests.id('p2-bob-alone'), tests.id('post2'), tests.id('bob'), 'bob 단독', null),
  (tests.id('p2-bob-parent'), tests.id('post2'), tests.id('bob'), 'bob 부모', null),
  (tests.id('p2-carol-reply'), tests.id('post2'), tests.id('carol'), 'carol 답글2', tests.id('p2-bob-parent')),
  (tests.id('p2-bob-floor'), tests.id('post2'), tests.id('bob'), 'bob 바닥', null),
  (tests.id('p2-carol-service'), tests.id('post2'), tests.id('carol'), 'carol 서비스 삭제', null);
-- 자기 글에 단 댓글은 0 (20261228110000): alice 본인 댓글은 XP 없음
select tests.ok(pg_temp.xp('alice') = 10 + 10 and pg_temp.xp('bob') = 5 * 4 and pg_temp.xp('carol') = 5 * 3, '작성 XP 지급 (글 +10, 남의 글 댓글 +5)');
update profiles set xp = 100 where id in (tests.id('alice'), tests.id('bob'), tests.id('carol'));

-- 남의 댓글 삭제 시도: RLS로 0행, 댓글·XP 그대로
select tests.login(tests.id('carol'));
select tests.expect_rows($$delete from comments where id = tests.id('p1-bob')$$, 0);
select tests.login(tests.id('alice')); -- 글 작성자라도 남의 댓글은 직접 못 지움
select tests.expect_rows($$delete from comments where id = tests.id('p1-bob')$$, 0);
select tests.logout();
select tests.ok(exists (select 1 from comments where id = tests.id('p1-bob')), '남이 지우려 한 댓글은 남아 있음');
select tests.ok(pg_temp.xp('bob') = 100, '남이 지우려 해도 작성자 XP 그대로');

-- anon은 댓글을 지울 수 없음
select tests.login_anon();
select tests.expect_rows($$delete from comments$$, 0);
select tests.logout();
select tests.ok((select count(*) from comments) = 8 and pg_temp.xp('bob') = 100, 'anon 삭제 시도 뒤에도 댓글·XP 그대로');

-- 본인 댓글 삭제: -5
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from comments where id = tests.id('p2-bob-alone')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('bob') = 95, '본인 댓글 삭제 -5');

-- 본인 부모 댓글 삭제: 본인만 -5, cascade로 지워진 carol 답글의 XP는 그대로
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from comments where id = tests.id('p2-bob-parent')$$, 1);
select tests.logout();
select tests.ok(not exists (select 1 from comments where id = tests.id('p2-carol-reply')), '부모 댓글 삭제로 답글도 지워짐');
select tests.ok(pg_temp.xp('bob') = 90, '부모 댓글 작성자 -5');
select tests.ok(pg_temp.xp('carol') = 100, '딸려 지워진 남의 답글 작성자 XP 그대로');

-- 글 작성자가 글 삭제: 글 -10만 (자기 글 댓글은 받은 XP가 0), 다른 사람 댓글·답글 작성자 XP 그대로
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from posts where id = tests.id('post1')$$, 1);
select tests.logout();
select tests.ok(not exists (select 1 from comments where post_id = tests.id('post1')), '글 삭제로 댓글 모두 지워짐');
select tests.ok(pg_temp.xp('bob') = 90, '글 삭제로 지워진 남의 댓글 작성자 XP 그대로');
select tests.ok(pg_temp.xp('carol') = 100, '글 삭제로 지워진 남의 답글 작성자 XP 그대로');
select tests.ok(pg_temp.xp('alice') = 100 - 10, '글 작성자는 글 -10, 자기 글에 단 본인 댓글은 받은 XP가 없어 회수도 없음');

-- 0 아래로 안 내려감
update profiles set xp = 2 where id = tests.id('bob');
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from comments where id = tests.id('p2-bob-floor')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('bob') = 0, 'XP 2에서 본인 댓글 삭제 → 0 (음수 아님)');

-- 서비스 키·대시보드(auth.uid() 없음)로 지운 댓글은 환수 안 함 (마이그레이션에 적힌 동작 변화)
delete from comments where id = tests.id('p2-carol-service');
select tests.ok(pg_temp.xp('carol') = 100, 'auth.uid() 없는 삭제는 환수 안 함');

rollback;
