-- 20261231000000_search_feed: get_feed 검색(p_query) — 맞는 글 먼저·비슷한 글 아래, 찾는 범위, 글자 그대로, QA 제외, 커서
begin;

select tests.create_user(n) from unnest(array['me', 'fr', 'qa', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7']) n;
update public.profiles set is_test = true where id = tests.id('qa');
insert into public.friendships (user_id, friend_id, status) values (tests.id('me'), tests.id('fr'), 'accepted');
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code, names, aliases) values
  ('tokyo', 'Tokyo', 35.7, 139.7, 'Asia/Tokyo', 'JP', 'JPY', '{"ko":"도쿄","ja":"東京"}', array['동경']),
  ('paris', 'Paris', 48.9, 2.3, 'Europe/Paris', 'FR', 'EUR', '{"ko":"파리"}', '{}');

create function pg_temp.post(who text, body text, age_h float8 default 100, cat text default 'experience', city text default 'nowhere') returns uuid language sql as $$
  insert into public.posts (author_id, city_id, category, content, created_at)
    values (tests.id(who), city, cat, body, '2027-01-01Z'::timestamptz - make_interval(secs => age_h * 3600)) returning id;
$$;
create function pg_temp.found(q text) returns text[] language sql as $$
  select coalesce(array_agg(content || case when similar_post then '~' else '' end order by score desc, id desc), '{}') from public.get_feed(p_as_of => '2027-01-01Z', p_query => q);
$$;
create function pg_temp.reset() returns void language sql as $$
  delete from public.comments; delete from public.likes; delete from public.posts;
$$;
set local session_replication_role = replica;

-- 1. 순서: 태그가 딱 맞음 > 본문 > 댓글에만. 훨씬 새 글·친구 새 글이어도 맞는 정도가 먼저. 상관없는 글은 안 나옴
select pg_temp.post('a1', 'old #ramen', 5000); select pg_temp.post('a2', 'ramen body', 100);
select pg_temp.post('fr', 'talk', 1, city => 'c1'); select pg_temp.post('a3', 'other', 1, city => 'c2');
insert into public.comments (post_id, author_id, content) select id, tests.id('a4'), 'RAMEN!' from public.posts where content = 'talk';
select tests.login(tests.id('me'));
select tests.ok(pg_temp.found('Ramen') = array['old #ramen', 'ramen body', 'talk'], '태그 > 본문 > 댓글, 대소문자 무관, 상관없는 글 없음');
select tests.ok(pg_temp.found('#ramen') = array['old #ramen', 'ramen body', 'talk'], '#을 붙여도 같은 결과');
select tests.logout(); select tests.login_anon();
select tests.ok(pg_temp.found('ramen') = array['old #ramen', 'ramen body', 'talk'], '비로그인도 검색');
select tests.logout();
select pg_temp.reset();

-- 2. 비슷한 글은 맞는 글 아래: 태그 둘 겹침 > 하나 겹침·낱말 일부, 같은 도시. 셋 다 아니면 안 나옴
select pg_temp.post('a1', 'x #ramen #soup #noodle', 5000, city => 'tokyo');
select pg_temp.post('a2', 'y #soup #noodle', 1); select pg_temp.post('a3', 'z #soup', 1);
select pg_temp.post('a4', 'same city', 1, city => 'tokyo'); select pg_temp.post('a5', 'none #beach', 1);
select tests.login(tests.id('me'));
select tests.ok(pg_temp.found('ramen') = array['x #ramen #soup #noodle', 'y #soup #noodle~', 'z #soup~', 'same city~']
  or pg_temp.found('ramen') = array['x #ramen #soup #noodle', 'y #soup #noodle~', 'same city~', 'z #soup~'], '비슷한 글: 태그가 많이 겹칠수록 위, 같은 도시, 나머지 없음');
select tests.ok(pg_temp.found('ramen same') = array['same city~', 'x #ramen #soup #noodle~']
  or pg_temp.found('ramen same') = array['x #ramen #soup #noodle~', 'same city~'], '낱말 일부만 맞으면 비슷한 글');
select tests.ok(pg_temp.found('zzz') = '{}' and pg_temp.found('#') = '{}' and pg_temp.found('  ') = '{}', '맞는 것이 없거나 빈 검색어면 아무것도 (모든 글이 나오지 않게)');
select tests.logout();
select pg_temp.reset();

-- 3. 찾는 범위: 도시의 다른 언어 이름·다른 표기, 글 종류 이름, 닉네임. 낱말이 여러 칸에 나뉘어 있어도 맞는 글
select pg_temp.post('a1', 'p1', city => 'tokyo', cat => 'restaurant'); select pg_temp.post('a2', 'p2', city => 'paris', cat => 'cafe');
select tests.login(tests.id('me'));
select tests.ok(pg_temp.found('도쿄') = array['p1'] and pg_temp.found('동경') = array['p1'] and pg_temp.found('東京') = array['p1'] and pg_temp.found('tokyo') = array['p1'], '도시 이름: 어느 언어로든');
select tests.ok(pg_temp.found('맛집') = array['p1'] and pg_temp.found('food') = array['p1'] and pg_temp.found('카페') = array['p2'], '글 종류 이름 (탭 대신)');
select tests.ok(pg_temp.found('파리 카페') = array['p2'], '도시 + 종류를 같이');
select tests.ok((select pg_temp.found(username) = array['p1'] from public.profiles where id = tests.id('a1')), '닉네임');
select tests.logout();
select pg_temp.reset();

-- 4. %, _, \ 는 글자 그대로. QA 계정 글은 맞아도 안 나오고, 비슷한 글의 씨앗도 안 됨
select pg_temp.post('a1', '100% real', city => 'c1'); select pg_temp.post('a2', '100 real', city => 'c2'); select pg_temp.post('a3', 'a_b', city => 'c3'); select pg_temp.post('a4', 'aXb', city => 'c4');
select pg_temp.post('qa', 'secret #qa', city => 'c5'); select pg_temp.post('a5', 'near', city => 'c5');
select tests.login(tests.id('me'));
select tests.ok(pg_temp.found('100%') = array['100% real'] and pg_temp.found('a_b') = array['a_b'] and pg_temp.found('\') = '{}', '와일드카드 아님');
select tests.ok(pg_temp.found('secret') = '{}', 'QA 글 없음, QA 글과 비슷한 글도 없음');
select tests.logout();
select pg_temp.reset();

-- 5. 맞는 정도가 같으면 추천 점수: 친구 > 남, 새 글 > 오래된 글. 친구 새 글도 +1000 고정은 아님
select pg_temp.post('a1', 'sushi 1', 10); select pg_temp.post('fr', 'sushi 2', 10); select pg_temp.post('a2', 'sushi 3', 500); select pg_temp.post('a3', '#sushi', 5000);
select tests.login(tests.id('me'));
select tests.ok(pg_temp.found('sushi') = array['#sushi', 'sushi 2', 'sushi 1', 'sushi 3'], '친구·새 글이 위, 맞는 정도는 못 넘음');
select tests.ok((select bool_and(score < 13) from public.get_feed(p_as_of => '2027-01-01Z', p_query => 'sushi')), '검색 점수에는 친구 고정 없음');
-- 검색어가 없으면 전과 같은 추천 피드
select tests.ok((select count(*) = 4 and bool_and(similar_post is false) and max(score) > 1000 from public.get_feed(p_as_of => '2027-01-01Z')), '검색어 없음: 모든 글, 친구 새 글 고정 그대로');
select tests.logout();
select pg_temp.reset();

-- 6. 커서: 맞는 글과 비슷한 글이 섞여도 2개씩 넘기면 전체와 같은 순서, 빠짐·겹침 없음 (비슷한 글 판정이 페이지마다 같음)
select pg_temp.post('a1', 'm1 #t', 10); select pg_temp.post('a2', 'm2 #t #k', 10); select pg_temp.post('a3', 's1 #k', 10);
select pg_temp.post('a4', 's2 #k', 10); select pg_temp.post('a5', 's3', 10);
select tests.login(tests.id('me'));
create temp table pages as select 1 as page, * from public.get_feed(p_as_of => '2027-01-01Z', p_limit => 2, p_query => 't');
insert into pages select 2, f.* from (select score, id from pages where page = 1 order by score, id limit 1) last,
  public.get_feed(p_as_of => '2027-01-01Z', p_after_score => last.score, p_after_id => last.id, p_limit => 2, p_query => 't') f;
insert into pages select 3, f.* from (select score, id from pages where page = 2 order by score, id limit 1) last,
  public.get_feed(p_as_of => '2027-01-01Z', p_after_score => last.score, p_after_id => last.id, p_limit => 2, p_query => 't') f;
select tests.ok((select array_agg(id order by page, score desc, id desc) from pages)
  = array(select id from public.get_feed(p_as_of => '2027-01-01Z', p_query => 't')) and (select count(*) from pages) = 5, '페이지로 넘겨도 같은 순서');
select tests.ok((select array_agg(page order by page) from pages where not similar_post) = array[1, 1], '맞는 글이 첫 페이지');
select tests.logout();

rollback;
