-- 20270101080000_edit_limit: 글·댓글 하나를 고치는 것은 24시간에 10번까지
begin;
select tests.create_user('alice'), tests.create_user('bob');
insert into posts (id, author_id, city_id, category, content) values (tests.id('p1'), tests.id('alice'), 'seoul', 'tip', '글'), (tests.id('p2'), tests.id('alice'), 'seoul', 'tip', '글2');
insert into comments (id, post_id, author_id, content) values (tests.id('c1'), tests.id('p1'), tests.id('alice'), '댓글');
create function pg_temp.edit(tbl text, name text, a int, b int) returns void language plpgsql as $$
begin
  for i in a..b loop
    perform tests.expect_rows(format('update %I set content = %L where id = %L', tbl, '고침 ' || i, tests.id(name)), 1);
  end loop;
end $$;

select tests.login(tests.id('alice'));
select pg_temp.edit('posts', 'p1', 1, 9);
-- 카테고리만 바꿔도 한 번, 그대로 저장하면 안 셈
select tests.expect_rows($$update posts set category = 'restaurant' where id = tests.id('p1')$$, 1);
select tests.expect_rows($$update posts set content = content, category = category where id = tests.id('p1')$$, 1);
-- 11번째는 막힘 (내용도 카테고리도), 막힌 것은 그대로
select tests.expect_error($$update posts set content = '11번째' where id = tests.id('p1')$$, '^rate_limited:edits$');
select tests.expect_error($$update posts set category = 'cafe' where id = tests.id('p1')$$, '^rate_limited:edits$');
select tests.ok((select content = '고침 9' and category = 'restaurant' from posts where id = tests.id('p1')), '막힌 수정은 안 남음');
-- 다른 글과 댓글은 따로 셈, 댓글도 10번까지
select pg_temp.edit('posts', 'p2', 1, 1), pg_temp.edit('comments', 'c1', 1, 10);
select tests.expect_error($$update comments set content = '11번째' where id = tests.id('c1')$$, '^rate_limited:edits$');
-- 남의 글은 여전히 못 고침(0행)이고 횟수도 안 씀
select tests.login(tests.id('bob'));
select tests.expect_rows($$update posts set content = '남' where id = tests.id('p2')$$, 0);
select tests.expect_error($$select 1 from private.recent_edits$$, '42501');
select tests.logout();
select tests.ok((select count(*) from private.recent_edits where target_id = tests.id('p2')) = 1, '남의 시도는 안 셈');
-- 대시보드로 고치는 것은 제외
select tests.expect_rows($$update posts set content = '운영자' where id = tests.id('p1')$$, 1);
-- 하루가 지나면 다시 됨, 지난 기록은 지워짐
update private.recent_edits set created_at = now() - interval '24 hours';
select tests.login(tests.id('alice'));
select pg_temp.edit('posts', 'p1', 20, 20);
select tests.logout();
select tests.ok(not has_any_column_privilege('authenticated', 'public.likes', 'UPDATE') and not has_any_column_privilege('anon', 'public.likes', 'UPDATE'), '좋아요는 고칠 권한이 없음');
select tests.ok((select count(*) from private.recent_edits) = 1, '하루 지난 기록은 지움');
rollback;
