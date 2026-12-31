-- 기존 규칙: 속도 제한 (enforce_rate_limit, guard_city_discovery). 본인 행만 세고, 서비스 키(auth.uid() 없음)는 제한 없음
--   글 1시간 10개, 댓글 10분 30개, 도시 채팅 1분 20개, 방 하루 5개(20261224110000부터 라운지 5개·그룹 20개 따로), 도시 발견 하루 3개
--   창은 created_at > now() - 기간 (정확히 기간 전 행은 안 셈). 이 트랜잭션 안에서는 now()가 하나라 지난 행은 postgres로 created_at을 정해 넣음
-- + 20261222132000: API 요청이 세션 시간대를 바꿔도(PostgREST Prefer: timezone) created_at은 지금 시각 → 속도 제한이 그대로 걸림
begin;

-- 로그인한 사람이 앱처럼 한 줄씩 n번 넣기
create function pg_temp.write_posts(n int, tag text) returns void language plpgsql as $$
begin
  for i in 1..n loop
    insert into public.posts (author_id, city_id, category, content) values (auth.uid(), 'seoul', 'tip', tag || i);
  end loop;
end $$;
create function pg_temp.write_comments(n int, tag text) returns void language plpgsql as $$
begin
  for i in 1..n loop
    insert into public.comments (post_id, author_id, content) values (tests.id('target'), auth.uid(), tag || i);
  end loop;
end $$;
create function pg_temp.write_messages(n int, tag text) returns void language plpgsql as $$
begin
  for i in 1..n loop
    -- 메시지마다 다른 채널: 한 방에 몰면 붐비는 방 느린 모드(20261228230000)가 먼저 막음
    insert into public.messages (content, author_id, city_id, channel) values (tag || i, auth.uid(), 'seoul', i);
  end loop;
end $$;
create function pg_temp.count_of(tbl text, col text, name text) returns int language plpgsql as $$
declare n int;
begin
  execute format('select count(*) from public.%I where %I = $1', tbl, col) into n using tests.id(name);
  return n;
end $$;

-- 준비 (postgres): 댓글을 달 dave의 글, 공식 도시 서울
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave'), tests.create_user('erin'), tests.create_user('gina');
insert into posts (id, author_id, city_id, category, content) values (tests.id('target'), tests.id('dave'), 'seoul', 'tip', '댓글 받을 글');
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code)
  values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW');
update profiles set country_code = 'KR' where id = tests.id('gina'); -- 방문 인증은 서버가 정한 나라의 도시만 (20261223100000)
-- carol: 창 안(1시간·10분·1분·하루에서 1초 모자람)에 한도보다 하나 적게, 창 경계(정확히 기간 전)·밖에 여러 개
insert into posts (author_id, city_id, category, content, created_at)
  select tests.id('carol'), 'seoul', 'tip', '창 안 ' || i, now() - interval '59 minutes 59 seconds' from generate_series(1, 9) i
  union all select tests.id('carol'), 'seoul', 'tip', '창 경계 ' || i, now() - interval '1 hour' from generate_series(1, 5) i
  union all select tests.id('carol'), 'seoul', 'tip', '창 밖 ' || i, now() - interval '2 hours' from generate_series(1, 5) i;
insert into comments (post_id, author_id, content, created_at)
  select tests.id('target'), tests.id('carol'), '창 안 ' || i, now() - interval '9 minutes 59 seconds' from generate_series(1, 29) i
  union all select tests.id('target'), tests.id('carol'), '창 경계 ' || i, now() - interval '10 minutes' from generate_series(1, 5) i;
insert into messages (content, author_id, city_id, created_at)
  select '창 안 ' || i, tests.id('carol'), 'seoul', now() - interval '59 seconds' from generate_series(1, 19) i
  union all select '창 경계 ' || i, tests.id('carol'), 'seoul', now() - interval '1 minute' from generate_series(1, 5) i;
insert into chat_rooms (name, created_by, created_at)
  select '창 안 ' || i, tests.id('carol'), now() - interval '23 hours 59 minutes 59 seconds' from generate_series(1, 4) i
  union all select '창 경계 ' || i, tests.id('carol'), now() - interval '1 day' from generate_series(1, 5) i;
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code, priority, is_official, discoverer_id, created_at)
  values ('inwindow', 'Inwindow', 10, 10, 'UTC', 'KR', 'KRW', 3, false, tests.id('carol'), now() - interval '23 hours 59 minutes 59 seconds'),
         ('onedge1', 'Onedge1', 11, 11, 'UTC', 'KR', 'KRW', 3, false, tests.id('carol'), now() - interval '1 day'),
         ('onedge2', 'Onedge2', 12, 12, 'UTC', 'KR', 'KRW', 3, false, tests.id('carol'), now() - interval '1 day');
update profiles set xp = 0;

-------------------------------------------------------------------------------
-- 글 1시간 10개
-------------------------------------------------------------------------------
-- 정확히 10번째까지 되고 11번째는 거부, 거부된 글은 안 남고 XP도 없음
select tests.login(tests.id('alice'));
select pg_temp.write_posts(10, 'alice 글 ');
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'tip', '11번째')$$, 'rate_limited:posts');
select tests.logout();
select tests.ok(pg_temp.count_of('posts', 'author_id', 'alice') = 10, '글 10개만 남음');
select tests.ok((select xp from profiles where id = tests.id('alice')) = 100, '거부된 글은 XP 없음');
-- 한도에 찬 사람도 다른 종류(댓글)는 씀, 다른 사람(bob)은 영향 없음
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into comments (post_id, author_id, content) values (tests.id('target'), tests.id('alice'), '글 한도여도 댓글은 됨')$$, 1);
select tests.login(tests.id('bob'));
select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (tests.id('bob'), 'seoul', 'tip', 'bob 글')$$, 1);
-- 창: 1초 모자란 9개는 세고, 정확히 1시간 전·그보다 전은 안 셈 → carol은 하나만 더
select tests.login(tests.id('carol'));
select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (tests.id('carol'), 'seoul', 'tip', 'carol 10번째')$$, 1);
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (tests.id('carol'), 'seoul', 'tip', 'carol 11번째')$$, 'rate_limited:posts');
-- 한 번에 여러 줄(배열 insert): 11줄이면 전체 거부
select tests.login(tests.id('erin'));
select tests.expect_error($$insert into posts (author_id, city_id, category, content) select tests.id('erin'), 'seoul', 'tip', 'erin ' || i from generate_series(1, 11) i$$, 'rate_limited:posts');
select tests.logout();
select tests.ok(pg_temp.count_of('posts', 'author_id', 'erin') = 0, '11줄 한 번에 → 하나도 안 남음');
-- 지운 글도 셈 (20261227100000부터, 전에는 하나 지우면 하나 더 씀)
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from posts where content = 'alice 글 1'$$, 1);
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'tip', '지운 자리')$$, 'rate_limited:posts');
select tests.logout();
-- 서비스 키는 제한 없음
insert into posts (author_id, city_id, category, content) select tests.id('alice'), 'seoul', 'tip', '서비스 ' || i from generate_series(1, 12) i;
select tests.ok(pg_temp.count_of('posts', 'author_id', 'alice') = 21, '서비스 키 글 12개 추가됨');

-------------------------------------------------------------------------------
-- 댓글 10분 30개
-------------------------------------------------------------------------------
select tests.login(tests.id('bob'));
select pg_temp.write_comments(30, 'bob 댓글 ');
select tests.expect_error($$insert into comments (post_id, author_id, content) values (tests.id('target'), tests.id('bob'), '31번째')$$, 'rate_limited:comments');
-- 답글도 같은 한도
select tests.expect_error($$insert into comments (post_id, author_id, content, parent_id) select tests.id('target'), tests.id('bob'), '31번째 답글', id from comments where content = 'bob 댓글 1'$$, 'rate_limited:comments');
select tests.login(tests.id('carol'));
select tests.expect_rows($$insert into comments (post_id, author_id, content) values (tests.id('target'), tests.id('carol'), 'carol 30번째')$$, 1);
select tests.expect_error($$insert into comments (post_id, author_id, content) values (tests.id('target'), tests.id('carol'), 'carol 31번째')$$, 'rate_limited:comments');
select tests.logout();
select tests.ok(pg_temp.count_of('comments', 'author_id', 'bob') = 30, '댓글 30개만 남음');
-- 댓글 XP는 남은 댓글이 받은 만큼만 (20261228110000부터 24시간 100까지라 30개 중 20개분)
select tests.ok((select xp from profiles where id = tests.id('bob')) = 10 + 100
  and (select sum(xp_awarded) from comments where author_id = tests.id('bob')) = 100, '거부된 댓글은 XP 없음');

-------------------------------------------------------------------------------
-- 도시 채팅 1분 20개
-------------------------------------------------------------------------------
select tests.login(tests.id('bob'));
select pg_temp.write_messages(20, 'bob 채팅 ');
select tests.expect_error($$insert into messages (content, author_id, city_id) values ('21번째', tests.id('bob'), 'seoul')$$, 'rate_limited:messages');
select tests.login(tests.id('carol'));
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('carol 20번째', tests.id('carol'), 'seoul')$$, 1);
select tests.expect_error($$insert into messages (content, author_id, city_id) values ('carol 21번째', tests.id('carol'), 'seoul')$$, 'rate_limited:messages');
select tests.logout();
select tests.ok(pg_temp.count_of('messages', 'author_id', 'bob') = 20, '채팅 20개만 남음');

-------------------------------------------------------------------------------
-- 방: 라운지 하루 5개, 실명 그룹 하루 20개 따로 (CreateChatModal.tsx 모양, 20261224110000에서 나눔)
-------------------------------------------------------------------------------
select tests.login(tests.id('bob'));
select tests.expect_rows(format($$insert into chat_rooms (name, description, tags, is_open, is_anonymous, created_by) values (%L, null, '{}', true, true, tests.id('bob'))$$, 'bob 라운지 ' || i), 1)
  from generate_series(1, 5) i;
select tests.expect_error($$insert into chat_rooms (name, description, tags, is_open, is_anonymous, created_by) values ('bob 6번째', null, '{}', true, true, tests.id('bob'))$$, 'rate_limited:lounges');
select tests.expect_rows($$insert into chat_rooms (name, created_by) values ('bob 그룹', tests.id('bob'))$$, 1);
-- carol: 창 안 그룹 4개는 세고 정확히 하루 전 5개는 안 셈 → 16개 더
select tests.login(tests.id('carol'));
select tests.expect_rows(format($$insert into chat_rooms (name, created_by) values (%L, tests.id('carol'))$$, 'carol ' || i || '번째'), 1)
  from generate_series(5, 20) i;
select tests.expect_error($$insert into chat_rooms (name, created_by) values ('carol 21번째', tests.id('carol'))$$, 'rate_limited:group_rooms');
select tests.logout();
select tests.ok(not exists (select 1 from chat_rooms where name in ('bob 6번째', 'carol 21번째')), '거부된 방은 안 남음');

-------------------------------------------------------------------------------
-- 도시 발견 하루 3개 (useStore.ts 모양)
-------------------------------------------------------------------------------
update profiles set country_code = 'KR' where id in (tests.id('bob'), tests.id('carol')); -- 새 도시는 그 나라에 있을 때만 (20270101000000)
select tests.login(tests.id('bob'));
select tests.expect_rows(format($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority) values (%L, %L, %s, 20, 'KR', 'UTC', 'KRW', 3)$$, 'bobcity' || i, 'Bobcity' || i, 20 + i), 1)
  from generate_series(1, 3) i;
select tests.expect_error($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority) values ('bobcity4', 'Bobcity4', 24, 20, 'KR', 'UTC', 'KRW', 3)$$, 'daily city discovery limit');
-- carol: 1초 모자란 1개는 세고 정확히 하루 전 2개는 안 셈 → 2개 더
select tests.login(tests.id('carol'));
select tests.expect_rows($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority) values ('carolcity1', 'Carolcity1', 30, 30, 'KR', 'UTC', 'KRW', 3)$$, 1);
select tests.expect_rows($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority) values ('carolcity2', 'Carolcity2', 31, 30, 'KR', 'UTC', 'KRW', 3)$$, 1);
select tests.expect_error($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority) values ('carolcity3', 'Carolcity3', 32, 30, 'KR', 'UTC', 'KRW', 3)$$, 'daily city discovery limit');
select tests.logout();
select tests.ok(not exists (select 1 from cities where name in ('bobcity4', 'carolcity3')), '거부된 도시는 안 남음');
-- 서비스 키로 넣는 공식 도시는 제한 없음
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code)
  select 'official' || i, 'Official' || i, i, i, 'UTC', 'KR', 'KRW' from generate_series(1, 5) i;
select tests.ok((select count(*) from cities where is_official) = 6, '공식 도시 5개 추가됨');

-------------------------------------------------------------------------------
-- 20261222132000: 세션 시간대를 바꿔도 시각 기본값은 지금 (PostgREST가 Prefer: timezone=…을 set local timezone으로 적용)
-------------------------------------------------------------------------------
-- 시간대를 +14시간으로: 예전엔 created_at이 14시간 전으로 들어가 속도 제한 창 밖 → 글 11개째도 됐음
select tests.login(tests.id('gina'));
set local timezone = 'Etc/GMT-14';
select pg_temp.write_posts(10, 'gina 글 ');
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (tests.id('gina'), 'seoul', 'tip', 'gina 11번째')$$, 'rate_limited:posts');
select pg_temp.write_comments(30, 'gina 댓글 ');
select tests.expect_error($$insert into comments (post_id, author_id, content) values (tests.id('target'), tests.id('gina'), 'gina 31번째')$$, 'rate_limited:comments');
select pg_temp.write_messages(20, 'gina 채팅 ');
select tests.expect_error($$insert into messages (content, author_id, city_id) values ('gina 21번째', tests.id('gina'), 'seoul')$$, 'rate_limited:messages');
select tests.expect_rows($$insert into likes (post_id, user_id) values ((select id from posts where content = 'bob 글'), tests.id('gina'))$$, 1);
select tests.expect_rows($$insert into visits (user_id, city_id) values (tests.id('gina'), 'seoul')$$, 1);
-- 시간대를 -12시간으로: 예전엔 created_at이 12시간 뒤로 들어가 피드 맨 위에 머묾
set local timezone = 'Etc/GMT+12';
select tests.login(tests.id('erin'));
select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (tests.id('erin'), 'seoul', 'tip', 'erin 미래 글')$$, 1);
select tests.logout();
select tests.create_user('frank'); -- 가입 트리거의 profiles.updated_at
reset timezone;
select tests.ok((select bool_and(created_at = now()) from posts where author_id = tests.id('gina') or content = 'erin 미래 글'), '글 created_at = 지금');
select tests.ok((select bool_and(created_at = now()) from comments where author_id = tests.id('gina')), '댓글 created_at = 지금');
select tests.ok((select bool_and(created_at = now()) from messages where author_id = tests.id('gina')), '채팅 created_at = 지금');
select tests.ok((select created_at = now() from likes where user_id = tests.id('gina')), '좋아요 created_at = 지금');
select tests.ok((select created_at = now() from notifications where sender_id = tests.id('gina') and type = 'like'), '좋아요 알림 created_at = 지금');
select tests.ok((select visited_at = now() from visits where user_id = tests.id('gina')), '방문 visited_at = 지금');
select tests.ok((select updated_at = now() from profiles where id = tests.id('frank')), '가입 profiles.updated_at = 지금');

rollback;
