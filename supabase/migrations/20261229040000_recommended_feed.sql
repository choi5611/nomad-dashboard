-- todo2 D-42 (사용자 12-29 "사용자 피드 기반 추천을 보여주는게 낫지않나? 친구 ... 우선순위로"): 모든 도시 피드를 최신순 대신 추천순으로
-- 점수 = (1 + 좋아요 + 2 × 댓글 단 서로 다른 사람)^0.8 × 관계 / (나이(시간) + 2)^1.5  (todo.md 6부 2 설계, HN 중력 공식 방식)
--   댓글은 개수가 아니라 사람 수(작성자 빼고): 둘이 댓글을 주고받아 점수를 부풀리지 못하게
--   관계 = 1 + 친구 1.0 + 내가 90일 안에 좋아요·댓글한 작성자 0.5 + 내가 90일 안에 많이 좋아요한 카테고리(상위 2) 0.3
--          + 보고 있는 도시 0.6 / 같은 나라 0.2, 최대 3
--   친구가 24시간 안에 쓴 글은 맨 위(+1000), 같은 작성자의 k번째 글은 × 0.7^(k-1) (한 사람이 피드를 도배하지 못하게)
-- security invoker: 읽는 사람의 권한·RLS 그대로. QA 계정 글은 뺌(D-82), 내가 차단한 사람 글은 화면이 뺌(전과 같음)
-- 페이지: (score, id) 커서 + 첫 페이지의 as_of를 다음 페이지에 그대로 넘겨 나이 계산이 페이지마다 흔들리지 않게
-- 도시의 나라는 lower(cities.display_name) = posts.city_id (글의 도시 칸은 도시 이름 소문자). display_name엔 유일 제약이 없어
--   (다른 나라의 같은 이름 도시를 사용자가 발견할 수 있음) 조인 대신 한 개만 고르는 서브쿼리 — 오류·글 중복 없이, 없으면 가산점만 0
-- shortcut: 후보가 모든 글이고 요청마다 좋아요·댓글을 셈, 글이 수천 개를 넘으면 최근 N일 창 + 카운터 표(post_stats)로
create function public.get_feed(
  p_city text default null,
  p_category text default null,
  p_as_of timestamptz default null,
  p_after_score double precision default null,
  p_after_id uuid default null,
  p_limit int default 10
) returns table (
  id uuid, content text, category text, created_at timestamptz, author_id uuid, author_username text, author_avatar_url text,
  image_urls text[], likes_count bigint, comments_count bigint, city_id text, score double precision, as_of timestamptz
)
language sql stable security invoker set search_path = public as $$
  with me as (
    select coalesce(p_as_of, now()) as as_of, (select auth.uid()) as uid,
      (select c.country_code from cities c where lower(c.display_name) = lower(p_city) order by c.id limit 1) as country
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
            else 0 end)::float8 as affinity
    from posts p
      join profiles pr on pr.id = p.author_id
      cross join me
    where not pr.is_test and (p_category is null or p.category = p_category)
  ),
  scored as (
    select cand.*, power((1 + likes + 2 * commenters)::float8, 0.8) * least(affinity, 3) / power(age_h + 2, 1.5) as base from cand
  ),
  ranked as (
    select scored.*,
      base * power(0.7::float8, (row_number() over (partition by author_id order by base desc, id desc) - 1)::float8)
        + case when friend and age_h < 24 then 1000 else 0 end as score
    from scored
  )
  select r.id, r.content, r.category, r.created_at, r.author_id, r.username, r.avatar_url, r.image_urls, r.likes, r.comments,
    r.city_id, r.score, (select me.as_of from me)
  from ranked r
  where p_after_score is null or (r.score, r.id) < (p_after_score, p_after_id)
  order by r.score desc, r.id desc
  limit least(greatest(coalesce(p_limit, 10), 1), 50)
$$;

revoke execute on function public.get_feed(text, text, timestamptz, double precision, uuid, int) from public;
grant execute on function public.get_feed(text, text, timestamptz, double precision, uuid, int) to anon, authenticated;

-- 되돌리기: drop function public.get_feed(text, text, timestamptz, double precision, uuid, int);
