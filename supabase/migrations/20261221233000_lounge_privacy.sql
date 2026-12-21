-- 방의 익명 여부(is_anonymous)와 라운지 목록 노출(is_open)을 분리한다
-- is_anonymous는 방을 만들 때 정해지고 바뀌지 않는다(익명 라운지 / 실명 그룹). is_open은 "라운지 목록에 보임(누구나 입장)"만 뜻한다
-- 라운지는 숨김/보임 전환 가능, 실명 그룹은 목록에 올릴 수 없다. 메시지의 익명 여부는 서버가 방 값으로 정한다(예전 앱이 is_open으로 방 종류를 판단해도 익명이 풀리지 않게)
-- 남을 방에 넣는 초대는 실명 그룹에서만 허용한다(동의 없이 라운지에 넣으면 소수 방에서 익명이 특정됨)
--
-- 되돌리기 (순서대로):
--   drop policy if exists rm_insert on public.room_members;
--   create policy rm_insert on public.room_members for insert with check (
--     (
--       user_id = auth.uid()
--       and exists (
--         select 1 from public.chat_rooms r
--         where r.id = room_members.room_id and (r.is_open = true or r.created_by = auth.uid())
--       )
--     )
--     or
--     (
--       (
--         exists (select 1 from public.chat_rooms r where r.id = room_members.room_id and r.created_by = auth.uid())
--         or public.is_room_member(room_id)
--       )
--       and exists (
--         select 1 from public.friendships f
--         where f.status = 'accepted'
--           and (
--             (f.user_id = auth.uid() and f.friend_id = room_members.user_id)
--             or (f.friend_id = auth.uid() and f.user_id = room_members.user_id)
--           )
--       )
--     )
--   );
--   create or replace function public.hide_anonymous_sender()
--   returns trigger language plpgsql security definer set search_path = public as $$
--   begin
--     if new.is_anonymous then
--       if new.room_id is null or not exists (select 1 from chat_rooms where id = new.room_id and is_open) then
--         raise exception 'anonymous messages are only allowed in open rooms' using errcode = 'P0001';
--       end if;
--       new.sender_id := null;
--     end if;
--     return new;
--   end $$;
--   drop trigger if exists trg_room_is_anonymous on public.chat_rooms;
--   drop function if exists public.set_room_is_anonymous();
--   alter table public.chat_rooms drop column if exists is_anonymous;  -- 제약·컬럼 grant도 같이 사라짐

alter table public.chat_rooms add column if not exists is_anonymous boolean;
update public.chat_rooms set is_anonymous = coalesce(is_open, false) where is_anonymous is null;
alter table public.chat_rooms alter column is_anonymous set not null;

-- 예전 앱은 is_anonymous 없이 방을 만든다 → 공개 여부로 채움 (NOT NULL·CHECK는 BEFORE 트리거 뒤에 검사됨)
create or replace function public.set_room_is_anonymous()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.is_anonymous := coalesce(new.is_anonymous, new.is_open, false);
  return new;
end $$;
revoke execute on function public.set_room_is_anonymous() from public, anon, authenticated;
drop trigger if exists trg_room_is_anonymous on public.chat_rooms;
create trigger trg_room_is_anonymous before insert on public.chat_rooms
  for each row execute function public.set_room_is_anonymous();

-- 실명 그룹은 목록에 올릴 수 없음 (실명 대화가 모르는 사람에게 노출되지 않게)
alter table public.chat_rooms drop constraint if exists chat_rooms_listed_only_anonymous;
alter table public.chat_rooms add constraint chat_rooms_listed_only_anonymous check (is_anonymous or not coalesce(is_open, false));

-- 만들 때만 넣을 수 있음 (UPDATE grant는 주지 않음)
grant insert (is_anonymous) on public.chat_rooms to authenticated;

-- 메시지의 익명 여부는 방이 정한다 (DM은 항상 실명)
create or replace function public.hide_anonymous_sender()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.is_anonymous := new.room_id is not null
    and coalesce((select is_anonymous from chat_rooms where id = new.room_id), false);
  if new.is_anonymous then
    new.sender_id := null;
    new.nickname := coalesce(nullif(btrim(new.nickname), ''), '익명');
  end if;
  return new;
end $$;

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
  -- 남 초대: 실명 그룹이고, 내가 개설자이거나 이미 멤버이고, 상대가 나와 수락된 친구일 때만
  (
    exists (select 1 from public.chat_rooms r where r.id = room_members.room_id and r.is_anonymous is not true)
    and (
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
