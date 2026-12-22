-- 알림은 받은 사람이 읽음 표시(is_read)만 바꾼다 (NotificationCenter.tsx)
-- 되돌리기: grant update on public.notifications to anon, authenticated;
revoke update on public.notifications from anon, authenticated;
grant update (is_read) on public.notifications to authenticated;
