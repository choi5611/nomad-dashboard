-- 실명 그룹(chat_rooms.is_anonymous = false) 메시지는 내가 들어온 시각(room_members.joined_at, 같은 시각 포함) 이후 것만 보인다 (카카오톡처럼)
--   기존 멤버도 같은 규칙: 나중에 초대된 사람은 초대 전 대화가, 나갔다 다시 들어온 사람은 다시 들어오기 전 대화(자기 메시지 포함)가 안 보임
--   라운지(익명)·DM(room_id null)은 그대로 (라운지의 입장 -1시간 표시는 앱 useInfiniteMessages.ts가 정함)
--   joined_at·created_at은 클라이언트가 정할 수 없음 (컬럼 grant 없음, 기본값 now())
--   Realtime 새 메시지 이벤트도 SELECT 정책을 따르지만 새 메시지는 들어온 시각 이후라 그대로 받음
--   2026-12-22 운영 확인: 실명 그룹 3개 중 이 변경으로 안 보이게 되는 메시지가 있는 방 0개
--
-- 되돌리기:
--   drop policy if exists dm_select on public.direct_messages;
--   create policy dm_select on public.direct_messages for select using (
--     (auth.uid() = sender_id) or (auth.uid() = receiver_id) or ((room_id is not null) and is_room_member(room_id))
--   );
--   drop function if exists public.can_see_group_message(uuid, timestamptz);

-- 실명 그룹이면 내가 sent_at(같은 시각 포함) 전부터 멤버일 때만 true. 라운지·없는 방은 true (dm_select의 원래 조건에 맡김)
-- security definer: is_room_member처럼 정책 안에서 chat_rooms·room_members RLS를 다시 타지 않게. 조회는 pk·(room_id, user_id) 유니크 인덱스
-- 정책이 anon·authenticated로 호출하므로 execute 권한은 회수하지 않음 (is_room_member와 같음)
create or replace function public.can_see_group_message(rid uuid, sent_at timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.chat_rooms r
    where r.id = rid and not r.is_anonymous
      and not exists (
        select 1 from public.room_members m
        where m.room_id = rid and m.user_id = auth.uid() and m.joined_at <= sent_at
      )
  )
$$;

-- 원래 조건은 그대로 두고 그룹 조건만 and로 추가
drop policy if exists dm_select on public.direct_messages;
create policy dm_select on public.direct_messages for select using (
  ((auth.uid() = sender_id) or (auth.uid() = receiver_id) or ((room_id is not null) and public.is_room_member(room_id)))
  and (room_id is null or public.can_see_group_message(room_id, created_at))
);
