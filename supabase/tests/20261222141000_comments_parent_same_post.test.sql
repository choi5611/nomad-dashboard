-- 20261222141000_comments_parent_same_post: 답글의 부모(parent_id)는 같은 글의 댓글만 (N15)
begin;

-- 준비 (postgres): alice 글 2개, bob이 글1에 댓글
select tests.create_user('alice'), tests.create_user('bob');
insert into posts (id, author_id, city_id, category, content) values
  (tests.id('post1'), tests.id('alice'), 'seoul', 'free', '글1'),
  (tests.id('post2'), tests.id('alice'), 'seoul', 'free', '글2');
insert into comments (id, post_id, author_id, content) values (tests.id('c1'), tests.id('post1'), tests.id('bob'), '글1 댓글');

-- 되어야 함: 같은 글의 댓글에 답글, 부모 없는 댓글 (앱 CommentSection의 INSERT 모양)
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into comments (post_id, author_id, content, parent_id)
  values (tests.id('post1'), tests.id('alice'), '답글', tests.id('c1'))$$, 1);
select tests.expect_rows($$insert into comments (post_id, author_id, content, parent_id)
  values (tests.id('post1'), tests.id('alice'), '답글의 답글', (select id from comments where content = '답글'))$$, 1);
select tests.expect_rows($$insert into comments (post_id, author_id, content, parent_id)
  values (tests.id('post2'), tests.id('alice'), '부모 없음', null)$$, 1);

-- 막혀야 함: 다른 글의 댓글을 부모로, 없는 댓글을 부모로
select tests.expect_error($$insert into comments (post_id, author_id, content, parent_id)
  values (tests.id('post2'), tests.id('alice'), '다른 글 답글', tests.id('c1'))$$, '23503');
select tests.expect_error($$insert into comments (post_id, author_id, content, parent_id)
  values (tests.id('post1'), tests.id('alice'), '없는 부모', gen_random_uuid())$$, '23503');
-- 서비스 키·대시보드로 넣어도 막힘 (제약이라 RLS와 상관없음)
select tests.logout();
select tests.expect_error($$insert into comments (post_id, author_id, content, parent_id)
  values (tests.id('post2'), tests.id('bob'), '다른 글 답글', tests.id('c1'))$$, '23503');
select tests.ok((select count(*) from comments where post_id = tests.id('post2')) = 1, '글2에는 부모 없는 댓글만');

-- 엣지: 부모를 지우면 답글도 같이 지워짐 (기존 cascade 그대로), 글을 지우면 답글 사슬이 모두 지워짐
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from comments where id = tests.id('c1')$$, 1);
select tests.ok(not exists (select 1 from comments where content in ('답글', '답글의 답글')), '부모 삭제 → 답글·답글의 답글 삭제');
select tests.logout();
insert into comments (id, post_id, author_id, content) values (tests.id('c3'), tests.id('post1'), tests.id('bob'), '다시 댓글');
insert into comments (post_id, author_id, content, parent_id) values (tests.id('post1'), tests.id('alice'), '다시 답글', tests.id('c3'));
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from posts where id = tests.id('post1')$$, 1);
select tests.ok(not exists (select 1 from comments where post_id = tests.id('post1')), '글 삭제 → 댓글·답글 모두 삭제');

rollback;
