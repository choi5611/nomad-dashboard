-- todo2 D-42: 피드의 "모든 도시"(도시 구분 없이 최신순)에서 QA 계정 글을 빼려고 글 검색 뷰 끝에 작성자 QA 표시 칸을 더함
-- create or replace view는 끝에 칸을 더하는 것만 허용 — 앞 칸·security_invoker·권한은 그대로 남음
-- 읽는 사람의 profiles.is_test 칸 권한이 필요함 (지금 anon·authenticated 모두 있음). 그 칸 권한을 줄이면(todo2 D-27 3단계) 이 뷰가 깨지니 같이 고칠 것
create or replace view public.searchable_posts with (security_invoker = true) as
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
    (select count(*) from public.comments c2 where c2.post_id = p.id) as comments_count,
    coalesce(pr.is_test, false) as author_is_test
   from public.posts p
     left join public.profiles pr on p.author_id = pr.id;

-- 되돌리기: 20261228190000_searchable_posts_drop_rank.sql처럼 뷰를 drop하고 author_is_test 없이 다시 만든 뒤 grant 세 줄
