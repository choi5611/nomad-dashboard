-- 내 글 고치기: 내용과 카테고리만 (도시·사진·작성자·쓴 시각은 그대로). 고친 시각은 서버가 적어 화면에 '수정됨'으로 보임
-- 신고는 신고한 때의 내용(reports.snapshot)을 이미 따로 보관하므로, 신고된 뒤 고쳐도 운영자는 원래 글을 봄
-- 누구 글을 고칠 수 있는지는 있던 정책 "Users can update their own posts." 그대로. 20261221214457이 거둔 수정 권한 중 두 칸만 돌려줌
alter table public.posts add column edited_at timestamptz;
grant update (content, category) on public.posts to authenticated;

create function private.mark_post_edited() returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.content, new.category) is distinct from (old.content, old.category) then
    if new.content !~ '\S' then -- 빈칸·줄바꿈만 있는 글
      raise exception 'empty_post' using errcode = 'P0001';
    end if;
    new.edited_at := now();
  end if;
  return new;
end $$;
revoke execute on function private.mark_post_edited() from public;
create trigger trg_mark_post_edited before update on public.posts for each row execute function private.mark_post_edited();
create trigger trg_guard_suspended_edit before update of content, category on public.posts for each row execute function private.guard_suspended();

-- 목록에서 '수정됨'을 보이게 칸 하나씩 더함. 나머지는 그대로 (뷰는 20261228190000, 함수는 20261231010000과 같음)
create or replace view public.searchable_posts with (security_invoker = true) as
  select p.id, p.author_id, p.city_id, p.category, p.content, p.created_at, p.image_urls,
    pr.username as author_username, pr.avatar_url as author_avatar_url,
    coalesce(p.content, '') || ' ' || coalesce(pr.username, '') || ' ' || coalesce((select string_agg(c.content, ' ') from public.comments c where c.post_id = p.id), '') as search_blob,
    (select count(*) from public.likes l where l.post_id = p.id) as likes_count,
    (select count(*) from public.comments c2 where c2.post_id = p.id) as comments_count,
    coalesce(pr.is_test, false) as author_is_test,
    p.edited_at
  from public.posts p left join public.profiles pr on p.author_id = pr.id;

-- 돌려주는 칸이 늘면 바꿔 쓰기(create or replace)가 안 돼 지우고 다시 만듦 (한 트랜잭션이라 그 사이 비지 않음)
drop function public.get_feed(text, text, timestamptz, double precision, uuid, int, text);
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
  image_urls text[], likes_count bigint, comments_count bigint, city_id text, score double precision, as_of timestamptz, similar_post boolean, edited_at timestamptz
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
    select p.id, p.content, p.category, p.created_at, p.author_id, pr.username, pr.avatar_url, p.image_urls, p.city_id, p.edited_at,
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
    r.city_id, r.score, (select me.as_of from me), r.similar_post, r.edited_at
  from ranked r
  where p_after_score is null or (r.score, r.id) < (p_after_score, p_after_id)
  order by r.score desc, r.id desc
  limit least(greatest(coalesce(p_limit, 10), 1), 50)
$$;
revoke execute on function public.get_feed(text, text, timestamptz, double precision, uuid, int, text) from public;
grant execute on function public.get_feed(text, text, timestamptz, double precision, uuid, int, text) to anon, authenticated, service_role;
