-- 친구 요청은 한 시간에 30개까지. 글·댓글·메시지·방·신고와 달리 제한이 없어, 계정 하나가 모든 회원에게 요청 알림을 뿌릴 수 있었음
--   보낸 사람 기준으로만 셈: 받은 요청을 수락·거절하는 것은 안 셈. 취소·거절·차단으로 지워진 요청도 셈 (보내고 취소하기를 되풀이하지 못하게)
--   운영에서 한 사람이 한 시간에 보낸 최대는 2개 (2027-01-01 확인)
-- 되돌리기: drop trigger trg_rl_friendships on public.friendships; drop trigger trg_rl_gone_friendships on public.friendships;
create trigger trg_rl_friendships before insert on public.friendships
  for each row execute function public.enforce_rate_limit('user_id', '30', '1 hour');
create trigger trg_rl_gone_friendships after delete on public.friendships
  for each row execute function private.remember_rate_limited_row('user_id');
