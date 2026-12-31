-- 20270101070000_reply_block: 차단 사이면 남의 글에서도 서로의 댓글에 답글 불가
begin;
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave');
insert into posts (id, author_id, city_id, category, content) values (tests.id('p'), tests.id('carol'), 'seoul', 'tip', 'carol 글');
insert into comments (id, post_id, author_id, content) values
  (tests.id('ca'), tests.id('p'), tests.id('alice'), 'alice 댓글'), (tests.id('cb'), tests.id('p'), tests.id('bob'), 'bob 댓글');
insert into comments (id, post_id, author_id, content, parent_id) values (tests.id('old'), tests.id('p'), tests.id('bob'), '차단 전 답글', tests.id('ca'));
create function pg_temp.reply(who text, parent text) returns text language sql as $$
  select format('insert into comments (post_id, author_id, content, parent_id) values (%L, %L, ''답글'', %L)', tests.id('p'), tests.id(who), tests.id(parent)) $$;

-- 차단 전에는 됨
select tests.login(tests.id('bob'));
select tests.expect_rows(pg_temp.reply('bob', 'ca'), 1);
select tests.logout();
insert into user_blocks (blocker_id, blocked_id) values (tests.id('alice'), tests.id('bob'));

-- 막혀야 함: 차단당한 쪽도, 차단한 쪽도, 이미 단 답글 고치기도
select tests.login(tests.id('bob'));
select tests.expect_error(pg_temp.reply('bob', 'ca'), 'row-level security');
select tests.expect_error($$update comments set content = '고친 답글' where id = tests.id('old')$$, 'row-level security');
-- 되어야 함: 같은 글에 새 댓글, 자기 댓글·남의 댓글에 답글, 자기 댓글 고치기, 이미 단 답글 지우기
select tests.expect_rows(format('insert into comments (post_id, author_id, content) values (%L, %L, ''새 댓글'')', tests.id('p'), tests.id('bob')), 1);
select tests.expect_rows(pg_temp.reply('bob', 'cb'), 1);
select tests.expect_rows($$update comments set content = '고친 댓글' where id = tests.id('cb')$$, 1);
select tests.expect_rows($$delete from comments where id = tests.id('old')$$, 1);
select tests.login(tests.id('alice'));
select tests.expect_error(pg_temp.reply('alice', 'cb'), 'row-level security');
select tests.login(tests.id('dave'));
select tests.expect_rows(pg_temp.reply('dave', 'ca'), 1);
select tests.expect_rows(pg_temp.reply('dave', 'cb'), 1);
-- 남의 이름으로는 여전히 안 됨
select tests.expect_error(pg_temp.reply('carol', 'ca'), 'row-level security');
select tests.logout();

-- 차단을 풀면 다시 됨, 부모 댓글이 지워진 뒤의 답글 고치기도 됨
delete from user_blocks;
select tests.login(tests.id('bob'));
select tests.expect_rows(pg_temp.reply('bob', 'ca'), 1);
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from comments where id = tests.id('ca')$$, 1);
select tests.login(tests.id('dave'));
select tests.expect_rows($$update comments set content = '부모 없는 답글' where author_id = tests.id('dave') and parent_id = tests.id('ca')$$, 1);
select tests.logout();
rollback;
