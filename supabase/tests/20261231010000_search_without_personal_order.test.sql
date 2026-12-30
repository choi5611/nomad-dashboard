-- 20261231010000_search_without_personal_order: 검색 순서는 친구·내 좋아요와 댓글·좋아하는 종류·보는 도시와 상관없이 누구나 같음, 추천 피드는 그대로 개인 순서
begin;
select tests.create_user(n) from unnest(array['me', 'fr', 'li', 'co', 'a1', 'a2', 'a3']) n;
insert into public.friendships (user_id, friend_id, status) values (tests.id('me'), tests.id('fr'), 'accepted');
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values
  ('Seoul', 'Seoul', 37.5, 127, 'Asia/Seoul', 'KR', 'KRW'), ('Busan', 'Busan', 35.1, 129, 'Asia/Seoul', 'KR', 'KRW');
create function pg_temp.post(who text, body text, age_h float8, cat text default 'experience', city text default 'nowhere') returns uuid language sql as $$
  insert into public.posts (author_id, city_id, category, content, created_at)
    values (tests.id(who), city, cat, body, '2027-01-01Z'::timestamptz - make_interval(secs => age_h * 3600)) returning id;
$$;
create function pg_temp.names(q text) returns text[] language sql as $$
  select array_agg(content order by score desc, id desc) from public.get_feed(p_city => 'Seoul', p_as_of => '2027-01-01Z', p_query => q);
$$;
create function pg_temp.scores(q text) returns text language sql as $$
  select string_agg(content || '=' || score, ',' order by content) from public.get_feed(p_city => 'Seoul', p_as_of => '2027-01-01Z', p_query => q);
$$;
set local session_replication_role = replica;

-- 개인 신호가 하나씩 있는 글을 아무 신호 없는 글(plain)보다 조금 더 오래되게. 신호를 쓰면 plain 위로 올라감
select pg_temp.post('a1', 'tea plain', 48);
select pg_temp.post('fr', 'tea friend', 49);
select pg_temp.post('li', 'tea liked author', 50);
select pg_temp.post('co', 'tea commented author', 51);
select pg_temp.post('a2', 'tea liked category', 52, cat => 'cafe');
select pg_temp.post('a3', 'tea city', 53, city => 'seoul');
select pg_temp.post('a1', 'tea country', 400, city => 'busan');
-- 내 좋아요·댓글은 검색에 안 걸리는 다른 글에 (전체 좋아요 수로 순서가 바뀌지 않게)
insert into public.likes (post_id, user_id, created_at) select pg_temp.post('li', 'x', 900, cat => 'cafe', city => 'c1'), tests.id('me'), '2026-12-30Z';
insert into public.comments (post_id, author_id, content, created_at) select pg_temp.post('co', 'y', 900, city => 'c2'), tests.id('me'), 'hi', '2026-12-30Z';

create temp table seen (who text, scores text, names text[]);
grant all on seen to anon, authenticated;
select tests.login(tests.id('me'));
insert into seen select 'me', pg_temp.scores('tea'), pg_temp.names('tea');
-- 추천 피드에는 그 신호가 그대로 있음 (이 테스트의 신호가 진짜로 점수를 바꾼다는 확인)
select tests.ok((select bool_and(f.score > p.score) from public.get_feed(p_city => 'Seoul', p_as_of => '2027-01-01Z') f,
  (select score from public.get_feed(p_city => 'Seoul', p_as_of => '2027-01-01Z') where content = 'tea plain') p
  where f.content in ('tea friend', 'tea liked author', 'tea commented author', 'tea liked category', 'tea city')), '추천 피드는 개인 신호가 있는 글이 위');
select tests.logout(); select tests.login_anon();
insert into seen select 'anon', pg_temp.scores('tea'), pg_temp.names('tea');
select tests.logout();
select tests.ok((select count(distinct scores) = 1 and count(*) = 2 from seen), '검색 점수가 나와 비로그인이 똑같음');
select tests.ok((select bool_and(names = array['tea plain', 'tea friend', 'tea liked author', 'tea commented author', 'tea liked category', 'tea city', 'tea country']) from seen), '시간 순서 그대로');

-- 전체 좋아요·댓글 수(인기)는 그대로 씀
insert into public.likes (post_id, user_id) select id, tests.id(n) from public.posts, unnest(array['a2', 'a3', 'li', 'co']) n where content = 'tea city';
select tests.login(tests.id('me'));
select tests.ok((pg_temp.names('tea'))[1] = 'tea city', '좋아요가 많은 글이 위');
select tests.logout();
rollback;
