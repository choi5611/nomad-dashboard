-- 20261228110000_comment_xp_guard: 자기 글 댓글은 XP 0, 댓글 XP는 24시간에 100까지, 지울 때는 받은 만큼만 회수 (todo2 D-83)
begin;

create function pg_temp.xp(name text) returns int language sql as $$ select xp from public.profiles where id = tests.id(name) $$;
create function pg_temp.c(body text) returns uuid language sql security definer as $$ select id from public.comments where content = body $$;

-- 준비 (postgres): alice 글 2개, bob 글 1개
select tests.create_user('alice'), tests.create_user('bob');
insert into posts (id, author_id, city_id, category, content) values
  (tests.id('pa'), tests.id('alice'), 'seoul', 'tip', 'alice 글'), (tests.id('pa2'), tests.id('alice'), 'seoul', 'tip', 'alice 글2'),
  (tests.id('pb'), tests.id('bob'), 'seoul', 'tip', 'bob 글');
update profiles set xp = 0 where id in (tests.id('alice'), tests.id('bob'));

-- 남의 글 댓글 +5, 자기 글 댓글 0 (useCommentSubmit.ts 모양)
select tests.login(tests.id('bob'));
insert into comments (post_id, author_id, content) values (tests.id('pa'), tests.id('bob'), 'bob→alice 1');
insert into comments (post_id, author_id, content) values (tests.id('pb'), tests.id('bob'), 'bob 자기 글');
select tests.logout();
select tests.ok(pg_temp.xp('bob') = 5, '남의 글 댓글만 +5');
select tests.ok((select xp_awarded from comments where id = pg_temp.c('bob 자기 글')) = 0, '자기 글 댓글은 받은 XP 0으로 기록');
-- 자기 글 댓글을 지워도 받지 않은 5가 깎이지 않음 (예전: 무조건 -5)
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from comments where id = pg_temp.c('bob 자기 글')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('bob') = 5, '자기 글 댓글 삭제는 회수 없음');

-- 24시간 상한: 남의 글 댓글 20개(이미 1개 + 19개)까지 100, 21번째부터 0
select tests.login(tests.id('bob'));
insert into comments (post_id, author_id, content) select tests.id('pa'), tests.id('bob'), 'bob→alice ' || i from generate_series(2, 21) i;
select tests.logout();
select tests.ok(pg_temp.xp('bob') = 100, '하루 100에서 멈춤');
select tests.ok((select xp_awarded from comments where id = pg_temp.c('bob→alice 21')) = 0
  and (select xp_awarded from comments where id = pg_temp.c('bob→alice 20')) = 5, '21번째 댓글은 0');
-- 받지 않은 댓글을 지우면 그대로, 받은 댓글을 지우면 -5
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from comments where id = pg_temp.c('bob→alice 21')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('bob') = 100, 'XP 없는 댓글 삭제는 그대로');
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from comments where id = pg_temp.c('bob→alice 20')$$, 1);
-- 지워서 생긴 자리만큼은 다시 받음 (남은 댓글 XP 합계가 100을 넘지 않음)
insert into comments (post_id, author_id, content) values (tests.id('pa2'), tests.id('bob'), 'bob→alice 다시');
insert into comments (post_id, author_id, content) values (tests.id('pa2'), tests.id('bob'), 'bob→alice 넘침');
select tests.logout();
select tests.ok(pg_temp.xp('bob') = 100 and (select sum(xp_awarded) from comments where author_id = tests.id('bob')) = 100, '지우고 다시 달아도 합계 100');
-- 24시간이 지난 댓글은 셈에서 빠짐
update comments set created_at = now() - interval '25 hours' where author_id = tests.id('bob');
select tests.login(tests.id('bob'));
insert into comments (post_id, author_id, content) values (tests.id('pa'), tests.id('bob'), 'bob 다음 날');
select tests.logout();
select tests.ok(pg_temp.xp('bob') = 105, '24시간 지나면 다시 +5');

-- 막혀야 함: 앱이 받은 XP 칸을 정하거나 바꾸기
select tests.login(tests.id('bob'));
select tests.expect_error($$insert into comments (post_id, author_id, content, xp_awarded) values (md5('pa')::uuid, md5('bob')::uuid, '가짜', 5)$$, 'permission denied');
select tests.expect_error($$update comments set xp_awarded = 5 where content = 'bob→alice 넘침'$$, 'permission denied');
select tests.logout();
select tests.expect_error($$update comments set xp_awarded = 6 where content = 'bob 다음 날'$$, 'check constraint');

rollback;
