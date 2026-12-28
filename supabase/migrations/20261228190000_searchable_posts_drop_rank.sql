-- todo2 D-38: 글 검색 뷰의 author_xp·author_rank는 읽는 곳이 없고(웹은 칸 이름을 적어 읽고 둘은 안 읽음, 앱 nomad-app은 이 뷰를 안 씀),
-- 등급 규칙(1000·500·200·50)이 화면(src/utils/rankUtils.ts)과 따로 SQL에 한 벌 더 있어 둘이 어긋날 수 있었음 → 두 칸을 뺌
-- create or replace view는 칸을 뺄 수 없어 지우고 다시 만듦: security_invoker(읽는 사람의 RLS로 조회)와 권한을 전과 같게 다시 줌
-- 데이터는 없어지지 않음 (뷰는 posts·profiles를 그때그때 읽는 이름일 뿐)
drop view public.searchable_posts;

create view public.searchable_posts with (security_invoker = true) as
 select p.id,
    p.author_id,
    p.city_id,
    p.category,
    p.content,
    p.created_at,
    p.image_urls,
    pr.username as author_username,
    pr.avatar_url as author_avatar_url,
    coalesce(p.content, '') || ' ' || coalesce(pr.username, '') || ' ' ||
      coalesce((select string_agg(c.content, ' ') from public.comments c where c.post_id = p.id), '') as search_blob,
    (select count(*) from public.likes l where l.post_id = p.id) as likes_count,
    (select count(*) from public.comments c2 where c2.post_id = p.id) as comments_count
   from public.posts p
     left join public.profiles pr on p.author_id = pr.id;

grant all on table public.searchable_posts to anon;
grant all on table public.searchable_posts to authenticated;
grant all on table public.searchable_posts to service_role;

-- 되돌리기: 위 뷰를 drop하고 supabase/baseline.sql의 searchable_posts 정의(author_xp·author_rank 포함)와 grant 세 줄을 다시 실행
