-- 차단 사이면 남의 글에서도 서로의 댓글에 답글을 달거나 고칠 수 없음 (규칙 R4, 사용자 01-01)
--   전에는 글쓴이와의 차단만 봐서, 차단당한 사람이 남의 글에서는 나에게 답글을 달 수 있었음 (나에게는 안 보여도 다른 사람은 봄)
--   막히면 다른 차단과 같은 권한 오류. 이미 달린 답글을 지우는 것은 그대로
-- shortcut: 답글의 답글은 맨 위 댓글에 달리는 모양이라(useCommentSubmit), 맨 위 댓글 작성자와의 차단만 봄. @이름으로 부르는 글자는 안 막음(알림은 원래 안 감)
-- 되돌리기: 두 정책의 with check에서 parent_id 줄을 뺌 (20261231070000 이후 정의)
alter policy "Comments Auth Insert" on public.comments with check (
  (select auth.uid()) = author_id
  and not private.is_blocked_between(author_id, (select p.author_id from public.posts p where p.id = comments.post_id))
  and not private.is_blocked_between(author_id, (select c.author_id from public.comments c where c.id = comments.parent_id)));
alter policy "Comments Auth Update" on public.comments with check (
  (select auth.uid()) = author_id
  and not private.is_blocked_between(author_id, (select p.author_id from public.posts p where p.id = comments.post_id))
  and not private.is_blocked_between(author_id, (select c.author_id from public.comments c where c.id = comments.parent_id)));
