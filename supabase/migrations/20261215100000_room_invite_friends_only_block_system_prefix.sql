-- S-02 잔여: 방 개설자·멤버가 친구가 아닌 사람을 방에 넣을 수 없게 한다 (본인 가입 규칙은 그대로)
-- S-05: '[SYSTEM]' 접두 메시지는 API로 직접 보내도 거부한다 (화면의 공지 렌더링 위장 방지)
--
-- 되돌리기: rm_insert를 이전 정의(본인+공개방 / 개설자 / 기존 멤버)로 복원하고
--           drop trigger trg_block_system_prefix on public.direct_messages;
--           drop function public.block_system_prefix();

drop policy if exists rm_insert on public.room_members;
create policy rm_insert on public.room_members for insert with check (
  -- 본인 가입: 공개방이거나 내가 만든 방일 때만
  (
    user_id = auth.uid()
    and exists (
      select 1 from public.chat_rooms r
      where r.id = room_members.room_id and (r.is_open = true or r.created_by = auth.uid())
    )
  )
  or
  -- 남 초대: 내가 개설자이거나 이미 멤버이고, 상대가 나와 수락된 친구일 때만
  (
    (
      exists (select 1 from public.chat_rooms r where r.id = room_members.room_id and r.created_by = auth.uid())
      or public.is_room_member(room_id)
    )
    and exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and (
          (f.user_id = auth.uid() and f.friend_id = room_members.user_id)
          or (f.friend_id = auth.uid() and f.user_id = room_members.user_id)
        )
    )
  )
);

create or replace function public.block_system_prefix()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and left(ltrim(new.content), 8) = '[SYSTEM]' then
    raise exception 'reserved prefix' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists trg_block_system_prefix on public.direct_messages;
create trigger trg_block_system_prefix
  before insert or update of content on public.direct_messages
  for each row execute function public.block_system_prefix();
