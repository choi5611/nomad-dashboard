-- 라운지(익명 방) 지난 메시지도 서버가 막음 (SEC-07): 앱 쿼리(useInfiniteMessages.ts)만 '들어오기 1시간 전부터'로 걸렀고,
--   서버는 라운지면 멤버에게 전부 보여 줘서 API로 들어오기 전 대화를 다 읽을 수 있었음
--   규칙은 앱과 같게: 라운지 방장은 전부, 멤버는 들어온 시각(joined_at, 클라이언트가 못 정함) 1시간 전부터. 실명 그룹·DM은 그대로
--
-- 되돌리기: can_see_group_message를 20261222090100 정의로 create or replace

create or replace function public.can_see_group_message(rid uuid, sent_at timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.chat_rooms r
    where r.id = rid
      and not (r.is_anonymous and coalesce(r.created_by = auth.uid(), false))
      and not exists (
        select 1 from public.room_members m
        where m.room_id = rid and m.user_id = auth.uid()
          and m.joined_at - case when r.is_anonymous then interval '1 hour' else interval '0' end <= sent_at
      )
  )
$$;
