-- 글을 지우면 그 글이 받은 좋아요 XP도 회수 (todo2 D-85)
-- 전: 글 삭제는 -10만. 좋아요는 글과 함께 지워질 때 글이 이미 없어 회수 트리거가 작성자를 못 찾아, 좋아요 받고 지우고 다시 쓰기를 되풀이하면 XP가 쌓였음
-- 후: 글이 지워지기 전(BEFORE)에 남이 누른 좋아요 수를 세어 -10 - 2×좋아요를 한 번에 회수 (0 아래로는 안 내려감).
--   함께 지워지는 좋아요의 회수 트리거는 여전히 글을 못 찾아 아무것도 안 함 → 두 번 깎이지 않음
--   운영자(서비스 키) 삭제도 회수. 탈퇴로 글이 지워질 때는 작성자 프로필이 먼저 없어져 해당 없음
-- 되돌리기: reclaim_xp_on_post_delete를 baseline.sql 정의로, drop trigger trg_xp_post_delete on public.posts;
--   create trigger trg_xp_post_delete after delete on public.posts for each row execute function public.reclaim_xp_on_post_delete();

create or replace function public.reclaim_xp_on_post_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update profiles
  set xp = greatest(coalesce(xp, 0) - 10
    - 2 * (select count(*) from likes where post_id = old.id and user_id <> old.author_id), 0)
  where id = old.author_id;
  return old;
end $$;
revoke execute on function public.reclaim_xp_on_post_delete() from public, anon, authenticated;

drop trigger trg_xp_post_delete on public.posts;
create trigger trg_xp_post_delete before delete on public.posts
  for each row execute function public.reclaim_xp_on_post_delete();
