-- 20261229040000_recommended_feed: 추천 피드 get_feed — 점수(반응·관계·시간)·친구 고정·도배 방지·QA 제외·커서·비로그인·권한
begin;

select tests.ok((select not prosecdef and provolatile = 's' from pg_proc where oid = 'public.get_feed'::regproc), 'security invoker·stable');
select tests.ok(has_function_privilege('anon', 'public.get_feed(text,text,timestamptz,double precision,uuid,int,text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.get_feed(text,text,timestamptz,double precision,uuid,int,text)', 'EXECUTE'), '비로그인·로그인 실행 권한');
select tests.ok(not exists (select 1 from pg_proc, aclexplode(proacl) a where oid = 'public.get_feed'::regproc and a.grantee = 0),
  'public(모든 역할)에는 권한 없음');

select tests.create_user(n) from unnest(array['me', 'fr', 'st', 'tc', 'qa', 'au', 'a1', 'a2', 'a3', 'a4', 'a5']) n;
select tests.create_user('u' || g) from generate_series(1, 20) g;
update public.profiles set is_test = true where id = tests.id('qa');
insert into public.friendships (user_id, friend_id, status) values (tests.id('me'), tests.id('fr'), 'accepted');
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values
  ('tokyo', 'Tokyo', 35.7, 139.7, 'Asia/Tokyo', 'JP', 'JPY'), ('osaka', 'Osaka', 34.7, 135.5, 'Asia/Tokyo', 'JP', 'JPY'),
  ('seoul', 'Seoul', 37.6, 127.0, 'Asia/Seoul', 'KR', 'KRW');

-- 시험 글: 기준 시각(2027-01-01) age_h시간 전, 좋아요 likes명, 댓글 단 사람 commenters명 × 사람마다 per개 (u1, u2…)
-- 도배 제한·경험치·알림 트리거는 끄고 넣음 (점수 계산만 봄)
create function pg_temp.post(who text, body text, age_h float8, cat text default 'tip', city text default 'tokyo',
  likes int default 0, commenters int default 0, per int default 1) returns uuid language plpgsql as $$
declare pid uuid := gen_random_uuid();
begin
  insert into public.posts (id, author_id, city_id, category, content, created_at)
    values (pid, tests.id(who), city, cat, body, '2027-01-01 00:00:00+00'::timestamptz - make_interval(secs => age_h * 3600));
  insert into public.likes (post_id, user_id) select pid, tests.id('u' || g) from generate_series(1, likes) g;
  insert into public.comments (post_id, author_id, content)
    select pid, tests.id('u' || g), 'c' from generate_series(1, commenters) g, generate_series(1, per);
  return pid;
end $$;
create function pg_temp.reset() returns void language sql as $$
  delete from public.comments; delete from public.likes; delete from public.posts;
$$;
set local session_replication_role = replica;

-- 1. 시간·반응: 1시간 된 글 > 이틀 된 인기 글(좋아요 20) > 이틀 된 글
select pg_temp.post('st', 'new0', 1); select pg_temp.post('a1', 'old_pop', 48, likes => 20); select pg_temp.post('a2', 'old0', 48);
select tests.login(tests.id('me'));
select tests.ok(array(select content from public.get_feed(p_as_of => '2027-01-01Z')) = array['new0', 'old_pop', 'old0'],
  '시간이 지나면 내려가고, 같은 나이면 반응이 많은 글이 위');
select tests.logout();
select pg_temp.reset();

-- 2. 친구: 24시간 안 친구 글은 맨 위(+1000), 그보다 오래된 친구 글은 관계 2배지만 고정 아님. 친구 둘째 글은 × 0.7
select pg_temp.post('fr', 'fr_new', 10); select pg_temp.post('st', 'st_pop', 1, likes => 10);
select pg_temp.post('fr', 'fr_old', 30); select pg_temp.post('a1', 'st_old', 30);
select tests.login(tests.id('me'));
select tests.ok(array(select content from public.get_feed(p_as_of => '2027-01-01Z')) = array['fr_new', 'st_pop', 'fr_old', 'st_old'],
  '로그인: 친구의 24시간 안 글이 맨 위, 오래된 친구 글은 같은 나이 남의 글보다 위');
select tests.login_anon();
select tests.ok(array(select content from public.get_feed(p_as_of => '2027-01-01Z')) = array['st_pop', 'fr_new', 'st_old', 'fr_old'],
  '비로그인: 오류 없이 관계 가산점 0 (친구 고정 없음)');
-- 차단하면 친구가 풀려(on_block) 고정되지 않음. 글은 남고 화면이 뺌(useInfinitePosts의 차단 거르기)
select tests.logout();
set local session_replication_role = origin;
select tests.login(tests.id('me'));
insert into public.user_blocks (blocked_id) values (tests.id('fr')); -- 웹처럼 차단할 사람만 (막는 사람은 서버가 채움)
select tests.ok((select score < 1000 from public.get_feed(p_as_of => '2027-01-01Z') where content = 'fr_new'), '차단한 친구 글은 맨 위 고정 아님');
select tests.logout();
set local session_replication_role = replica;
select pg_temp.reset();

-- 3. 댓글은 사람 수: 2명 > 1명이 5개 > 작성자 본인 댓글 3개(안 셈). 보이는 댓글 수는 그대로
select pg_temp.post('a1', 'two_people', 5, commenters => 2); select pg_temp.post('a2', 'many_one', 5, commenters => 1, per => 5);
select pg_temp.post('a3', 'self', 5);
insert into public.comments (post_id, author_id, content) select id, author_id, 'me' from public.posts, generate_series(1, 3) where content = 'self';
select tests.login(tests.id('me'));
select tests.ok(array(select content from public.get_feed(p_as_of => '2027-01-01Z')) = array['two_people', 'many_one', 'self'],
  '댓글 단 서로 다른 사람 수로 (한 사람이 여러 개·작성자 본인은 더 안 셈)');
select tests.ok((select array_agg(comments_count order by content) = array[5, 3, 2]::bigint[] and bool_and(likes_count = 0)
  from public.get_feed(p_as_of => '2027-01-01Z')), '돌려주는 댓글·좋아요 수는 실제 개수');
select tests.logout();
select pg_temp.reset();

-- 4. 내 반응: 90일 안에 좋아요한 작성자(0.5)·카테고리(0.3)가 위. 90일보다 오래된 좋아요는 안 셈
select pg_temp.post('tc', 'tc_liked', 500, cat => 'cafe');
insert into public.likes (post_id, user_id) select id, tests.id('me') from public.posts where content = 'tc_liked';
select pg_temp.post('tc', 'tc_post', 5); select pg_temp.post('a1', 'cafe_post', 5, cat => 'cafe'); select pg_temp.post('a2', 'plain', 5);
select tests.login(tests.id('me'));
select tests.ok(array(select content from public.get_feed(p_as_of => '2027-01-01Z')) = array['tc_post', 'cafe_post', 'plain', 'tc_liked'],
  '내가 좋아요한 사람의 글 > 내가 좋아요한 카테고리 글 > 보통 글');
select tests.ok((select max(score) filter (where content = 'tc_post') > max(score) filter (where content = 'cafe_post')
  and max(score) filter (where content = 'cafe_post') > max(score) filter (where content = 'plain')
  from public.get_feed(p_as_of => '2027-01-01Z')), '점수로도: 좋아요한 사람 > 좋아요한 카테고리 > 보통 (같은 점수면 순서가 우연히 맞을 수 있어서)');
select tests.logout();
update public.likes set created_at = '2027-01-01Z'::timestamptz - interval '100 days' where user_id = tests.id('me');
select tests.login(tests.id('me'));
select tests.ok((select count(distinct score) = 1 from public.get_feed(p_as_of => '2027-01-01Z') where content in ('tc_post', 'cafe_post', 'plain')),
  '90일보다 오래된 좋아요는 가산점 없음 (세 글 점수 같음)');
select tests.logout();
select pg_temp.reset();

-- 5. 보는 도시 0.6, 같은 나라 0.2. 도시 표에 없는 도시의 글도 빠지지 않음 (가산점만 0), 도시 이름 대소문자 무관
select pg_temp.post('a1', 'in_tokyo', 5, city => 'tokyo'); select pg_temp.post('a2', 'in_osaka', 5, city => 'osaka');
select pg_temp.post('a3', 'in_seoul', 5, city => 'seoul'); select pg_temp.post('a4', 'in_nowhere', 5, city => 'atlantis');
select tests.login(tests.id('me'));
select tests.ok((array(select content from public.get_feed(p_city => 'Tokyo', p_as_of => '2027-01-01Z')))[1:2] = array['in_tokyo', 'in_osaka'],
  '보는 도시 글 > 같은 나라 다른 도시 글');
select tests.ok((select count(*) = 4 and count(distinct score) filter (where content in ('in_seoul', 'in_nowhere')) = 1
  from public.get_feed(p_city => 'Tokyo', p_as_of => '2027-01-01Z')), '도시 표에 없는 도시 글도 나오고 다른 나라 글과 점수 같음');
select tests.logout();
select pg_temp.reset();

-- 5-2. 이름이 같은 도시가 둘이어도(사용자가 발견한 다른 나라 산호세) 오류 없이 글이 한 번씩만 (display_name에는 유일 제약이 없음)
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values
  ('san_jose_us', 'San Jose', 37.3, -121.9, 'America/Los_Angeles', 'US', 'USD'), ('san_jose_cr', 'San Jose', 9.9, -84.1, 'America/Costa_Rica', 'CR', 'CRC');
select pg_temp.post('a1', 'in_sanjose', 5, city => 'san jose'); select pg_temp.post('a2', 'in_tokyo2', 5, city => 'tokyo');
select tests.login(tests.id('me'));
select tests.ok((select count(*) = 2 and count(distinct id) = 2 from public.get_feed(p_city => 'San Jose', p_as_of => '2027-01-01Z'))
  and (select count(*) = 2 and count(distinct id) = 2 from public.get_feed(p_as_of => '2027-01-01Z')),
  '같은 이름 도시 둘: 그 도시를 봐도 오류 없고, 글이 두 번 나오지 않음');
select tests.logout();
select pg_temp.reset();

-- 6. 도배 방지: 같은 사람의 둘째 글은 × 0.7이라 다른 사람의 조금 오래된 글보다 아래
select pg_temp.post('au', 'au1', 2); select pg_temp.post('au', 'au2', 2.1); select pg_temp.post('a1', 'other', 3);
select tests.login(tests.id('me'));
select tests.ok(array(select content from public.get_feed(p_as_of => '2027-01-01Z')) = array['au1', 'other', 'au2'], '같은 작성자 둘째 글은 내려감');
select tests.logout();
select pg_temp.reset();

-- 7. QA 계정 글은 빠지고, 카테고리를 주면 그 카테고리만
select pg_temp.post('qa', 'qa_post', 1); select pg_temp.post('a1', 'tip_post', 2); select pg_temp.post('a2', 'cafe2', 2, cat => 'cafe');
select tests.login(tests.id('me'));
select tests.ok(array(select content from public.get_feed(p_as_of => '2027-01-01Z')) = array['tip_post', 'cafe2']
  or array(select content from public.get_feed(p_as_of => '2027-01-01Z')) = array['cafe2', 'tip_post'], 'QA 계정 글 없음');
select tests.ok(array(select content from public.get_feed(p_category => 'cafe', p_as_of => '2027-01-01Z')) = array['cafe2'], '카테고리 거르기');
select tests.logout();
select pg_temp.reset();

-- 8. 커서: 점수가 같은 글이 섞여도(같은 나이 4개) 2개씩 넘기면 빠짐·겹침 없이 전체와 같은 순서
select pg_temp.post('a1', 'p_new', 1); select pg_temp.post('a2', 'tie1', 3); select pg_temp.post('a3', 'tie2', 3);
select pg_temp.post('a4', 'tie3', 3); select pg_temp.post('a5', 'tie4', 3);
select tests.login(tests.id('me'));
create temp table pages as select 1 as page, * from public.get_feed(p_as_of => '2027-01-01Z', p_limit => 2);
insert into pages select 2, f.* from (select score, id from pages where page = 1 order by score, id limit 1) last,
  public.get_feed(p_as_of => '2027-01-01Z', p_after_score => last.score, p_after_id => last.id, p_limit => 2) f;
insert into pages select 3, f.* from (select score, id from pages where page = 2 order by score, id limit 1) last,
  public.get_feed(p_as_of => '2027-01-01Z', p_after_score => last.score, p_after_id => last.id, p_limit => 2) f;
select tests.ok((select array_agg(id order by page, score desc, id desc) from pages)
  = array(select id from public.get_feed(p_as_of => '2027-01-01Z')) and (select count(*) from pages where page = 3) = 1,
  '2·2·1개로 넘겨도 전체와 같은 순서, 겹침 없음');
select tests.ok((select bool_and(as_of = '2027-01-01Z') from pages), '돌려준 as_of는 넘긴 기준 시각 (다음 페이지에 그대로)');
select tests.ok((select bool_and(as_of = now()) from public.get_feed()), '기준 시각을 안 주면 지금');
select tests.ok((select count(*) = 1 from public.get_feed(p_limit => 0)) and (select count(*) = 5 from public.get_feed(p_limit => null)),
  '한 번에 최소 1개, 안 주면 기본(10개까지)');
select tests.logout();

rollback;
