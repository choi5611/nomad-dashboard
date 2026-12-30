-- 커뮤니티 검색 (사용자 12-30 "비슷한 종류의 글들이나 사람, 추천게시물들 알고리즘으로 검색결과 ... 인스타그램처럼"): get_feed에 검색어(p_query)를 더함
-- p_query가 없으면 전과 똑같은 추천 피드. 있으면 도시 구분 없이
--   맞는 글: 검색어의 모든 낱말이 본문·닉네임·태그·도시 이름(모든 언어)·글 종류·댓글에 있음. 태그가 딱 맞음 > 본문·닉네임에 있음 > 나머지
--   비슷한 글(similar_post, 항상 맞는 글 아래): 낱말 일부만 있거나, 맞는 글과 태그가 겹치거나(많을수록 위) 도시가 같음
--   그 안에서는 추천 점수 순(친구·내 반응·인기·시간·도배 방지). 친구 새 글 맨 위 고정은 검색에선 안 함
-- 낱말은 position으로 찾아 %, _ 도 글자 그대로. 칸이 늘어(돌려주는 모양이 바뀜) drop 뒤 다시 만듦 — 이름으로 부르는 지금 화면은 그대로 동작
-- 글마다 댓글 전체를 훑던 것(comments.post_id 색인 없음)도 고침: 글 2,000·댓글 6,000개에서 추천 피드 4.7초 → 0.4초, 검색 6.6초 → 0.6초(로컬 PG17)
-- shortcut: 검색할 때마다 모든 글의 본문·댓글을 훑음, 글이 수천 개를 넘으면 pg_trgm 인덱스가 있는 검색용 칸으로 후보를 먼저 줄임
create index comments_post_id_idx on public.comments (post_id);

drop function public.get_feed(text, text, timestamptz, double precision, uuid, int);

create function public.get_feed(
  p_city text default null,
  p_category text default null,
  p_as_of timestamptz default null,
  p_after_score double precision default null,
  p_after_id uuid default null,
  p_limit int default 10,
  p_query text default null
) returns table (
  id uuid, content text, category text, created_at timestamptz, author_id uuid, author_username text, author_avatar_url text,
  image_urls text[], likes_count bigint, comments_count bigint, city_id text, score double precision, as_of timestamptz, similar_post boolean
)
language sql stable security invoker set search_path = public as $$
  with me as (
    select coalesce(p_as_of, now()) as as_of, (select auth.uid()) as uid,
      (select c.country_code from cities c where lower(c.display_name) = lower(p_city) order by c.id limit 1) as country,
      -- 검색어: 소문자, 띄어쓰기로 나눔, 앞의 #은 뗌. 검색이 아니면 null
      case when p_query is not null then array(select distinct ltrim(t, '#') from regexp_split_to_table(lower(left(p_query, 100)), '\s+') t
        where ltrim(t, '#') <> '') end as terms
  ),
  friends as (
    select case when f.user_id = me.uid then f.friend_id else f.user_id end as id
    from friendships f, me where f.status = 'accepted' and me.uid in (f.user_id, f.friend_id)
  ),
  touched as (
    select p.author_id from likes l join posts p on p.id = l.post_id, me
      where l.user_id = me.uid and l.created_at > me.as_of - interval '90 days'
    union
    select p.author_id from comments cm join posts p on p.id = cm.post_id, me
      where cm.author_id = me.uid and cm.created_at > me.as_of - interval '90 days'
  ),
  fav as (
    select p.category from likes l join posts p on p.id = l.post_id, me
      where l.user_id = me.uid and l.created_at > me.as_of - interval '90 days'
      group by p.category order by count(*) desc, p.category limit 2
  ),
  cand as (
    select p.id, p.content, p.category, p.created_at, p.author_id, pr.username, pr.avatar_url, p.image_urls, p.city_id,
      (select count(*) from likes l where l.post_id = p.id) as likes,
      (select count(*) from comments cm where cm.post_id = p.id) as comments,
      (select count(distinct cm.author_id) from comments cm where cm.post_id = p.id and cm.author_id <> p.author_id) as commenters,
      greatest(extract(epoch from me.as_of - p.created_at)::float8 / 3600, 0) as age_h,
      p.author_id in (select f.id from friends f) as friend,
      (1
        + case when p.author_id in (select f.id from friends f) then 1.0 else 0 end
        + case when p.author_id <> me.uid and p.author_id in (select t.author_id from touched t) then 0.5 else 0 end
        + case when p.category in (select fav.category from fav) then 0.3 else 0 end
        + case when p.city_id = lower(p_city) then 0.6
            when (select c.country_code from cities c where lower(c.display_name) = p.city_id order by c.id limit 1) = me.country then 0.2
            else 0 end)::float8 as affinity,
      case when p_query is not null then array(select distinct lower(m[1]) from regexp_matches(p.content, '#([^\s#@]+)', 'g') m) end as tags,
      case when p_query is not null then lower(concat_ws(' ', p.content, pr.username)) end as body,
      -- 본문·닉네임 말고도 찾는 것: 도시(모든 언어 이름), 글 종류(화면의 이름, src/i18n feed.category와 같게), 댓글
      case when p_query is not null then lower(concat_ws(' ', p.city_id,
        (select concat_ws(' ', (select string_agg(n.value, ' ') from jsonb_each_text(c.names) n), array_to_string(c.aliases, ' '))
          from cities c where lower(c.display_name) = p.city_id order by c.id limit 1),
        case p.category when 'experience' then '경험담 experience' when 'restaurant' then '맛집 food' when 'cafe' then '카페 cafe' when 'tip' then '팁 tip' end,
        (select string_agg(cm.content, ' ') from comments cm where cm.post_id = p.id))) end as extra
    from posts p
      join profiles pr on pr.id = p.author_id
      cross join me
    where not pr.is_test and (p_category is null or p.category = p_category)
  ),
  hit as (
    select cand.*,
      (select count(*) from me, unnest(me.terms) t where position(t in cand.body) > 0 or position(t in cand.extra) > 0) as hits,
      (select count(*) from me, unnest(me.terms) t where position(t in cand.body) > 0) as body_hits,
      cardinality(me.terms) as n_terms, cand.tags && me.terms as tag_hit
    from cand cross join me
  ),
  -- 맞는 글들의 태그와 도시: 이것이 겹치면 비슷한 글
  seed as (
    select array(select distinct t from hit, unnest(hit.tags) t where hits = n_terms and n_terms > 0) as tags,
      array(select distinct hit.city_id from hit where hits = n_terms and n_terms > 0) as cities
  ),
  found as (
    select hit.*, p_query is not null and (n_terms = 0 or hits < n_terms) as similar_post,
      case when p_query is null then null
        when n_terms > 0 and hits = n_terms then 10 + case when tag_hit then 2 when body_hits = n_terms then 1 else 0 end
        else case when hits > 0 then 3 else 0 end
          + least((select count(*) from unnest(hit.tags) t where t = any(seed.tags)), 3)
          + case when hit.city_id = any(seed.cities) then 1 else 0 end
      end as relevance
    from hit cross join seed
  ),
  scored as (
    select found.*, power((1 + likes + 2 * commenters)::float8, 0.8) * least(affinity, 3) / power(age_h + 2, 1.5) as base from found
    where relevance is null or relevance > 0
  ),
  ranked as (
    select d.*, case when relevance is null then diverse + case when friend and age_h < 24 then 1000 else 0 end
      else relevance + diverse / (1 + diverse) end as score -- 검색은 맞는 정도가 먼저, 추천 점수(0~1로 줄임)는 그 안에서만
    from (select scored.*, base * power(0.7::float8, (row_number() over (partition by author_id order by base desc, id desc) - 1)::float8) as diverse
      from scored) d
  )
  select r.id, r.content, r.category, r.created_at, r.author_id, r.username, r.avatar_url, r.image_urls, r.likes, r.comments,
    r.city_id, r.score, (select me.as_of from me), r.similar_post
  from ranked r
  where p_after_score is null or (r.score, r.id) < (p_after_score, p_after_id)
  order by r.score desc, r.id desc
  limit least(greatest(coalesce(p_limit, 10), 1), 50)
$$;

revoke execute on function public.get_feed(text, text, timestamptz, double precision, uuid, int, text) from public;
grant execute on function public.get_feed(text, text, timestamptz, double precision, uuid, int, text) to anon, authenticated;

-- 되돌리기: drop index public.comments_post_id_idx; drop function public.get_feed(text, text, timestamptz, double precision, uuid, int, text); 뒤에 20261229040000_recommended_feed.sql의 함수와 권한을 다시
