-- 알림은 받은 사람이 읽음 표시(is_read)만 바꾼다 (NotificationCenter.tsx). 지금은 모든 컬럼이 바뀌어서
-- 내 알림을 (남, 남의 글) 좋아요처럼 고쳐 두면 notify_on_like 중복 검사에 걸려 그 사람의 좋아요 알림이 글 작성자에게 안 갔음
-- 되돌리기: grant update on public.notifications to anon, authenticated;
revoke update on public.notifications from anon, authenticated;
grant update (is_read) on public.notifications to authenticated;
