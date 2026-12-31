-- 20261227100000_rate_limit_count_deleted: 도배 제한이 지운 방·글·댓글과 방장을 넘긴 방도 만든 사람 수에 셈 (D-06)
--   기록은 만든 시각이 하루 안인 것만, 하루 지난 기록은 새로 기록할 때 지움, 탈퇴하면 지움
--   이 트랜잭션 안에서는 now()가 하나라 창은 postgres로 기록·행의 created_at을 옮겨 시험함
begin;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'); -- 글·채팅은 있는 도시에만 (20270101050000)

create function pg_temp.gone(who text, kind text) returns int language sql as $$
  select count(*)::int from private.rate_limit_gone where user_id = tests.id(who) and rate_limit_gone.kind = gone.kind
$$;

-- 준비 (postgres): 모두 1년 된 계정, erin만 새 계정(1시간). 댓글 받을 글은 owner 것
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave'),
  tests.create_user('erin'), tests.create_user('frank'), tests.create_user('henry'), tests.create_user('owner');
update auth.users set created_at = now() - interval '1 hour' where id = tests.id('erin');
insert into posts (id, author_id, city_id, category, content) values (tests.id('target'), tests.id('owner'), 'seoul', 'tip', '댓글 받을 글');

-------------------------------------------------------------------------------
-- 1. 방: 지운 라운지도 하루 5개에 셈 (회귀: 전에는 5개 만들고 2개 지우면 2개 더 됨)
-------------------------------------------------------------------------------
select tests.login(tests.id('alice'));
select public.create_chat_room('A' || i, null, null, true) from generate_series(1, 5) i;
select public.delete_room(tests.room('A1')), public.delete_room(tests.room('A2'));
select tests.expect_error($$select public.create_chat_room('A6', null, null, true)$$, 'rate_limited:lounges');
select tests.expect_error($$insert into chat_rooms (name, is_open, created_by) values ('A6 예전 앱', true, tests.id('alice'))$$, 'rate_limited:lounges');
-- 그룹은 따로 셈
select tests.expect_rows($$select public.create_chat_room('A 그룹', null, null, false)$$, 1);
select tests.logout();
select tests.ok(pg_temp.gone('alice', 'chat_rooms') = 2, '지운 라운지 2개 기록');
select tests.ok((select bool_and(is_anonymous) from private.rate_limit_gone where user_id = tests.id('alice')), '라운지로 기록');

-- 창: 하루 지난 방은 지워도 기록 안 함, 하루에서 1분 모자란 방은 기록
insert into chat_rooms (name, created_by, is_open, is_anonymous, created_at) values
  ('A 하루', tests.id('alice'), true, true, now() - interval '1 day'),
  ('A 하루 1분 전', tests.id('alice'), false, false, now() - interval '23 hours 59 minutes');
select tests.login(tests.id('alice'));
select public.delete_room(tests.room('A 하루')), public.delete_room(tests.room('A 하루 1분 전'));
select tests.logout();
select tests.ok(pg_temp.gone('alice', 'chat_rooms') = 3, '하루 된 방은 기록 안 함, 23시간 59분 된 방은 기록');
-- 기록을 정확히 하루 전으로 옮기면 창 밖 → 라운지 2개 더, 세 번째는 거부
update private.rate_limit_gone set created_at = now() - interval '1 day' where user_id = tests.id('alice') and is_anonymous;
select tests.login(tests.id('alice'));
select public.create_chat_room('A 다시 ' || i, null, null, true) from generate_series(1, 2) i;
select tests.expect_error($$select public.create_chat_room('A 다시 3', null, null, true)$$, 'rate_limited:lounges');
select tests.logout();

-- 새 계정: 라운지 하루 1개, 만들고 지워도 두 번째는 거부
select tests.login(tests.id('erin'));
select public.create_chat_room('E1', null, null, true);
select public.delete_room(tests.room('E1'));
select tests.expect_error($$select public.create_chat_room('E2', null, null, true)$$, 'rate_limited:new_account_lounges');
select tests.logout();

-------------------------------------------------------------------------------
-- 2. 방장을 넘긴 방도 만든 사람 수에 셈 (회귀: 전에는 넘기면 빠짐)
-------------------------------------------------------------------------------
select tests.login(tests.id('bob'));
select public.create_chat_room('B' || i, null, null, true) from generate_series(1, 5) i;
select tests.logout();
insert into room_members (room_id, user_id) values (tests.room('B1'), tests.id('carol'));
select tests.login(tests.id('bob'));
select public.transfer_room_owner(tests.room('B1'));
select tests.expect_error($$select public.create_chat_room('B6', null, null, true)$$, 'rate_limited:lounges');
select tests.logout();
select tests.ok((select created_by from chat_rooms where id = tests.room('B1')) = tests.id('carol'), 'B1 방장은 carol');
-- 넘겨받은 carol이 그 방을 지우면 carol 쪽에 기록 (bob 기록은 그대로)
select tests.login(tests.id('carol'));
select public.delete_room(tests.room('B1'));
select tests.logout();
select tests.ok(pg_temp.gone('bob', 'chat_rooms') = 1 and pg_temp.gone('carol', 'chat_rooms') = 1, '넘길 때 bob, 지울 때 carol');
-- 방장이 같은 값으로 바뀌는 update는 기록 안 함 (postgres)
update chat_rooms set created_by = created_by where id = tests.room('B2');
select tests.ok(pg_temp.gone('bob', 'chat_rooms') = 1, '같은 방장으로는 기록 안 함');

-------------------------------------------------------------------------------
-- 3. 글: 지운 글도 1시간 10개에 셈
-------------------------------------------------------------------------------
select tests.login(tests.id('dave'));
insert into posts (author_id, city_id, category, content) select auth.uid(), 'seoul', 'tip', 'D' || i from generate_series(1, 10) i;
select tests.expect_rows($$delete from posts where author_id = auth.uid() and content in ('D1', 'D2', 'D3')$$, 3);
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (auth.uid(), 'seoul', 'tip', 'D11')$$, 'rate_limited:posts');
select tests.logout();
-- 창: 지운 글 기록 1개는 정확히 1시간 전(밖), 1개는 59분 전(안) → 1개만 더 됨
update private.rate_limit_gone set created_at = now() - interval '1 hour'
  where ctid = (select ctid from private.rate_limit_gone where user_id = tests.id('dave') limit 1);
update private.rate_limit_gone set created_at = now() - interval '59 minutes'
  where ctid = (select ctid from private.rate_limit_gone where user_id = tests.id('dave') and created_at = now() limit 1);
select tests.login(tests.id('dave'));
select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (auth.uid(), 'seoul', 'tip', 'D11')$$, 1);
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (auth.uid(), 'seoul', 'tip', 'D12')$$, 'rate_limited:posts');
select tests.logout();

-- 새 계정: 하루 5개, 다 지워도 여섯 번째는 거부
select tests.login(tests.id('erin'));
insert into posts (author_id, city_id, category, content) select auth.uid(), 'seoul', 'tip', 'E' || i from generate_series(1, 5) i;
select tests.expect_rows($$delete from posts where author_id = auth.uid()$$, 5);
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (auth.uid(), 'seoul', 'tip', 'E6')$$, 'rate_limited:new_account_posts');
select tests.logout();

-------------------------------------------------------------------------------
-- 4. 댓글: 지운 댓글도 10분 30개에 셈, 남(서비스 키)이 지워도 셈
-------------------------------------------------------------------------------
select tests.login(tests.id('frank'));
insert into comments (post_id, author_id, content) select tests.id('target'), auth.uid(), 'F' || i from generate_series(1, 30) i;
select tests.expect_rows($$delete from comments where author_id = auth.uid() and content in (select 'F' || i from generate_series(1, 10) i)$$, 10);
select tests.expect_error($$insert into comments (post_id, author_id, content) values (tests.id('target'), auth.uid(), 'F31')$$, 'rate_limited:comments');
select tests.logout();
-- 글이 지워져 같이 지워진 댓글도 (postgres로 글 삭제)
delete from posts where id = tests.id('target');
select tests.ok(pg_temp.gone('frank', 'comments') = 30, '댓글 30개 모두 기록');
insert into posts (id, author_id, city_id, category, content) values (tests.id('target2'), tests.id('owner'), 'seoul', 'tip', '새 글');
select tests.login(tests.id('frank'));
select tests.expect_error($$insert into comments (post_id, author_id, content) values (tests.id('target2'), auth.uid(), 'F31')$$, 'rate_limited:comments');
select tests.logout();

-------------------------------------------------------------------------------
-- 5. 기록 정리: 하루 지난 기록은 다음 기록 때 지움, 탈퇴하면 지움
-------------------------------------------------------------------------------
insert into private.rate_limit_gone (kind, user_id, created_at) values
  ('posts', tests.id('carol'), now() - interval '2 days'),
  ('posts', tests.id('carol'), now() - interval '1 day'),
  ('posts', tests.id('carol'), now() - interval '23 hours');
select tests.login(tests.id('henry'));
insert into posts (author_id, city_id, category, content) values (auth.uid(), 'seoul', 'tip', 'H1');
select tests.expect_rows($$delete from posts where author_id = auth.uid()$$, 1);
select tests.logout();
select tests.ok(pg_temp.gone('carol', 'posts') = 1, '하루 된 기록 2개는 지우고 23시간 된 것은 둠');
select tests.ok(pg_temp.gone('henry', 'posts') = 1, 'henry 기록');
-- 탈퇴: 남은 기록은 지워지고, 탈퇴로 지워지는 글·방은 기록 안 함 (탈퇴가 실패하지 않음)
select tests.login(tests.id('henry'));
insert into posts (author_id, city_id, category, content) values (auth.uid(), 'seoul', 'tip', 'H2');
select public.create_chat_room('H 라운지', null, null, true);
select tests.logout();
delete from auth.users where id = tests.id('henry');
select tests.ok(not exists (select 1 from private.rate_limit_gone where user_id = tests.id('henry')), '탈퇴하면 기록 없음');

-------------------------------------------------------------------------------
-- 6. 막혀야 함: API로 기록을 읽거나 지우기, 함수 부르기
-------------------------------------------------------------------------------
select tests.login(tests.id('alice'));
select tests.expect_error($$select count(*) from private.rate_limit_gone$$, '42501');
select tests.expect_error($$delete from private.rate_limit_gone$$, '42501');
select tests.expect_error($$select private.gone_count(auth.uid(), 'posts', interval '1 day')$$, '42501');
select tests.logout();
select tests.login_anon();
select tests.expect_error($$select count(*) from private.rate_limit_gone$$, '42501');
select tests.logout();

rollback;
