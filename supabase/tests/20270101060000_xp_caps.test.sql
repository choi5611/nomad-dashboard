-- 20270101060000_xp_caps: 댓글·좋아요 XP의 하루 상한은 지워진 것까지 세고, 회수는 준 만큼만
begin;
create function pg_temp.xp(name text) returns int language sql as $$ select xp from public.profiles where id = tests.id(name) $$;
create function pg_temp.likes(a int, b int, post text) returns void language sql as $$
  insert into public.likes (post_id, user_id) select tests.id(post), tests.id('f' || i) from generate_series(a, b) i $$;
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW');
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
do $$ begin perform tests.create_user('f' || i) from generate_series(1, 60) i; end $$;
insert into posts (id, author_id, city_id, category, content) select tests.id('p' || i), tests.id('alice'), 'seoul', 'tip', '글' || i from generate_series(1, 4) i;
insert into posts (id, author_id, city_id, category, content) values (tests.id('pc'), tests.id('carol'), 'seoul', 'tip', 'carol 글');
update profiles set xp = 0;

-- R1: bob이 상한까지 댓글을 달고 alice가 글을 지움 → bob XP는 그대로, 새 댓글은 0
select tests.login(tests.id('bob'));
insert into comments (post_id, author_id, content) select tests.id('p1'), tests.id('bob'), 'c' || i from generate_series(1, 20) i;
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from posts where id = tests.id('p1')$$, 1);
select tests.login(tests.id('bob'));
insert into comments (post_id, author_id, content) values (tests.id('pc'), tests.id('bob'), '상한 뒤');
select tests.logout();
select tests.ok(pg_temp.xp('bob') = 100, '글이 지워져도 받은 XP는 남고 더 받지는 않음: ' || pg_temp.xp('bob'));
-- 다른 사람의 상한은 따로
select tests.login(tests.id('carol'));
insert into comments (post_id, author_id, content) values (tests.id('p2'), tests.id('carol'), 'carol 댓글');
-- 본인이 지우면 회수하고 상한 자리도 돌아옴
select tests.expect_rows($$delete from comments where content = 'carol 댓글'$$, 1);
insert into comments (post_id, author_id, content) values (tests.id('p2'), tests.id('carol'), 'carol 다시');
select tests.logout();
select tests.ok(pg_temp.xp('carol') = 5 and private.gone_xp(tests.id('carol'), 'comments') = 0, '본인 삭제는 회수, 상한에서도 빠짐');
-- 하루가 지나면 지워진 것도 안 셈
update private.rate_limit_gone set created_at = now() - interval '24 hours';
select tests.login(tests.id('bob'));
insert into comments (post_id, author_id, content) values (tests.id('pc'), tests.id('bob'), '다음 날');
select tests.logout();
select tests.ok(pg_temp.xp('bob') = 105, '24시간 지나면 다시 +5: ' || pg_temp.xp('bob'));

-- R11: 좋아요는 글쓴이마다 하루 100 (50개), 여러 글을 합쳐서
update profiles set xp = 0;
select pg_temp.likes(1, 30, 'p2'), pg_temp.likes(1, 21, 'p3');
select tests.ok(pg_temp.xp('alice') = 100 and (select xp_awarded from likes where post_id = tests.id('p3') and user_id = tests.id('f21')) = 0, '51번째 좋아요는 0');
select pg_temp.likes(1, 1, 'pc');
select tests.ok(pg_temp.xp('carol') = 2, '다른 글쓴이의 상한은 따로');
-- XP를 안 준 좋아요는 취소해도 안 깎임, 준 좋아요는 -2 하고 자리가 돌아옴
select tests.login(tests.id('f21'));
select tests.expect_rows($$delete from likes where user_id = tests.id('f21') and post_id = tests.id('p3')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 100, 'XP 없는 좋아요 취소는 그대로');
select tests.login(tests.id('f1'));
select tests.expect_rows($$delete from likes where user_id = tests.id('f1') and post_id = tests.id('p3')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 98, '받은 좋아요 취소 -2');
select pg_temp.likes(22, 23, 'p3');
select tests.ok(pg_temp.xp('alice') = 100, '빈 자리만큼만 다시 +2');
-- 누른 사람이 탈퇴하면 XP는 남고 상한에도 계속 셈
delete from auth.users where id in (select tests.id('f' || i) from generate_series(2, 11) i);
select tests.ok(pg_temp.xp('alice') = 100 and private.gone_xp(tests.id('alice'), 'likes') = 40, '탈퇴한 사람의 좋아요 20개 XP는 남고 기억함');
select pg_temp.likes(40, 45, 'p4');
select tests.ok(pg_temp.xp('alice') = 100, '탈퇴한 자리로 더 받지 못함: ' || pg_temp.xp('alice'));
-- 글 삭제는 그 글이 실제로 준 만큼만 회수: p4의 좋아요 6개는 모두 0
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from posts where id = tests.id('p4')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 90, '글 삭제는 -10만 (안 준 좋아요 XP는 안 뺌): ' || pg_temp.xp('alice'));
-- 하루가 지나면 다시 (어제 받은 것이 100을 넘어도)
select pg_temp.likes(24, 49, 'p3');
update likes set created_at = now() - interval '24 hours', xp_awarded = 2;
select tests.ok((select count(*) from likes l join posts p on p.id = l.post_id where p.author_id = tests.id('alice')) > 50, '어제 좋아요가 50개 넘게 남아 있음');
update private.rate_limit_gone set created_at = now() - interval '24 hours';
select pg_temp.likes(50, 50, 'p3');
select tests.ok(pg_temp.xp('alice') = 92, '24시간 지나면 다시 +2');

-- 막혀야 함: 앱이 XP 칸을 정하거나 바꾸거나 기록을 보기
select tests.login(tests.id('bob'));
select tests.expect_error($$insert into likes (post_id, user_id, xp_awarded) values (tests.id('p3'), tests.id('bob'), 2)$$, 'permission denied');
select tests.expect_error($$select private.gone_xp(tests.id('alice'), 'likes')$$, '42501');
select tests.logout();
-- 탈퇴한 글쓴이는 기록을 남기지 않고 오류도 없음
delete from auth.users where id = tests.id('alice');
select tests.ok(not exists (select 1 from private.rate_limit_gone where user_id = tests.id('alice')), '글쓴이가 탈퇴하면 기록도 지워짐');
rollback;
