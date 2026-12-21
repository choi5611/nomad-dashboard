-- 댓글 삭제 시 +5 환수는 작성자 본인이 직접 지울 때만 한다
-- comments.post_id·parent_id가 ON DELETE CASCADE라, 글(또는 부모 댓글)을 지우면 딸려 지워진 남의 댓글마다 그 작성자 XP가 -5 되던 문제
-- 동작 변화: 서비스 키·대시보드(auth.uid() 없음)로 지운 댓글은 환수하지 않음
--
-- 되돌리기: 20261101090005_xp_farming_guards.sql의 3) reclaim_xp_on_comment_delete 정의를 다시 실행

create or replace function public.reclaim_xp_on_comment_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is distinct from old.author_id then
    return old; -- cascade로 지워질 때 auth.uid()는 글·부모 댓글을 지운 사람
  end if;
  update profiles set xp = greatest(coalesce(xp, 0) - 5, 0) where id = old.author_id;
  return old;
end $$;
revoke execute on function public.reclaim_xp_on_comment_delete() from public, anon, authenticated;
