-- 검색 결과 순서에서 개인정보를 뺌 (사용자 12-30 "개인정보 빼고"): 친구 관계·내 좋아요와 댓글·보는 도시를 쓰면 처리방침에 없는 새 이용이라 7일 전 알림이 필요함
-- 검색어가 있으면 맞는 정도 → 인기(전체 좋아요·댓글 수)·시간·도배 방지로만 정해, 로그인했든 아니든 누구나 같은 순서. 검색어가 없는 추천 피드는 그대로
-- 바뀐 것은 affinity 한 칸(검색이면 1)뿐, 나머지는 20261231000000_search_feed와 같음
create or replace function public.get_feed(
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
      case when p_query is not null then 1 else (1
        + case when p.author_id in (select f.id from friends f) then 1.0 else 0 end
        + case when p.author_id <> me.uid and p.author_id in (select t.author_id from touched t) then 0.5 else 0 end
        + case when p.category in (select fav.category from fav) then 0.3 else 0 end
        + case when p.city_id = lower(p_city) then 0.6
            when (select c.country_code from cities c where lower(c.display_name) = p.city_id order by c.id limit 1) = me.country then 0.2
            else 0 end)::float8 end as affinity, -- 검색은 누가 찾든 같은 순서 (개인정보를 안 씀)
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

-- 되돌리기: 20261231000000_search_feed.sql의 get_feed를 create or replace로 다시
