-- 방장(chat_rooms.created_by) 넘기기·방장 나가기 차단·방장의 방 삭제, 방이 없어지면 그 방 메시지도 삭제
--   - 다른 멤버가 있는 방장은 나갈 수 없다 (넘긴 뒤 나감). 혼자 남은 방장의 나가기는 기존 트리거가 방을 지운다
--   - transfer_room_owner: 실명 그룹은 고른 멤버에게 넘김. 익명 라운지는 방장이 참여자를 고르지 않고(신원 노출 방지)
--     가장 오래 있던 참여자에게 넘기고 호출자는 나간다
--   - delete_room: 방장만. 멤버는 FK cascade, 메시지는 chat_rooms AFTER DELETE 트리거가 지운다 (마지막 멤버 퇴장으로 지워질 때도)
--   - 데이터 정리: 방장이 멤버가 아닌 방 → 가장 오래된 멤버를 방장으로(멤버 0명이면 삭제), 이미 없어진 방의 메시지 삭제
--     지우거나 바꾸는 행은 먼저 private 스키마(API에 노출 안 됨)에 복사해 둔다
--
-- 되돌리기 (순서대로):
--   drop trigger if exists trg_delete_room_messages on public.chat_rooms;
--   drop function if exists public.delete_room_messages();
--   drop function if exists public.delete_room(uuid);
--   drop function if exists public.transfer_room_owner(uuid, uuid);
--   drop policy if exists "Users can delete own room membership" on public.room_members;
--   create policy "Users can delete own room membership" on public.room_members for delete to authenticated using (auth.uid() = user_id);
--   drop function if exists public.is_room_owner_with_others(uuid);
--   -- 데이터 복원 (트리거·FK 검사를 끄고: 메시지 INSERT 트리거가 익명 여부를 다시 계산하지 않게)
--   set session_replication_role = replica;
--   insert into public.chat_rooms select * from private.chat_rooms_owner_fix_20261222 b where not exists (select 1 from public.chat_rooms r where r.id = b.id);
--   update public.chat_rooms r set created_by = b.created_by from private.chat_rooms_owner_fix_20261222 b where r.id = b.id;
--   insert into public.direct_messages select * from private.orphan_direct_messages_20261222;
--   insert into public.anonymous_message_senders select * from private.orphan_anonymous_message_senders_20261222;
--   set session_replication_role = origin;
--
-- TODO(2026-12-29): 문제없으면 백업 삭제
--   drop table private.chat_rooms_owner_fix_20261222, private.orphan_direct_messages_20261222, private.orphan_anonymous_message_senders_20261222;

-- 1. 방장 나가기 차단 (정책 안에서 room_members를 직접 읽으면 RLS 재귀 오류라 security definer 함수로)
create or replace function public.is_room_owner_with_others(rid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from chat_rooms r
    where r.id = rid and r.created_by = auth.uid()
      and exists (select 1 from room_members m where m.room_id = rid and m.user_id <> auth.uid())
  )
$$;
revoke execute on function public.is_room_owner_with_others(uuid) from public, anon;
grant execute on function public.is_room_owner_with_others(uuid) to authenticated;

drop policy if exists "Users can delete own room membership" on public.room_members;
create policy "Users can delete own room membership" on public.room_members for delete to authenticated
  using (auth.uid() = user_id and not public.is_room_owner_with_others(room_id));

-- 2. 방장 넘기기
create or replace function public.transfer_room_owner(p_room_id uuid, p_new_owner uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_anonymous boolean;
begin
  -- 방 행을 잠가 넘기기·삭제가 동시에 일어나지 않게
  select is_anonymous into v_anonymous from chat_rooms
  where id = p_room_id and created_by = auth.uid()
  for update;
  if not found then
    raise exception 'only the room owner can transfer ownership' using errcode = '42501';
  end if;

  if v_anonymous then
    if p_new_owner is not null then
      raise exception 'lounge ownership goes to the longest-staying member' using errcode = '22023';
    end if;
    -- 넘겨받을 멤버 행을 잠가 그 사람이 동시에 나가지 못하게
    select user_id into p_new_owner from room_members
    where room_id = p_room_id and user_id <> auth.uid()
    order by joined_at, id
    limit 1
    for share;
  else
    perform 1 from room_members
    where room_id = p_room_id and user_id = p_new_owner and user_id <> auth.uid()
    for share;
    if not found then
      p_new_owner := null;
    end if;
  end if;

  if p_new_owner is null then
    raise exception 'new owner must be another member of the room' using errcode = 'P0001';
  end if;

  update chat_rooms set created_by = p_new_owner where id = p_room_id;
  if v_anonymous then
    delete from room_members where room_id = p_room_id and user_id = auth.uid();
  end if;
end $$;
revoke execute on function public.transfer_room_owner(uuid, uuid) from public, anon;
grant execute on function public.transfer_room_owner(uuid, uuid) to authenticated;

-- 3. 방장의 방 삭제
create or replace function public.delete_room(p_room_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from chat_rooms where id = p_room_id and created_by = auth.uid();
  if not found then
    raise exception 'only the room owner can delete the room' using errcode = '42501';
  end if;
end $$;
revoke execute on function public.delete_room(uuid) from public, anon;
grant execute on function public.delete_room(uuid) to authenticated;

-- 4. 데이터 정리 (트리거를 만들기 전에: 여기서 지우는 방의 메시지도 아래 고아 메시지 백업에 들어가게)
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- 방장이 멤버가 아닌 방 (나간 방장에게 관리 권한이 남아 있던 방)
create table private.chat_rooms_owner_fix_20261222 as
  select r.* from public.chat_rooms r
  where not exists (select 1 from public.room_members m where m.room_id = r.id and m.user_id = r.created_by);

update public.chat_rooms r
set created_by = (
  select m.user_id from public.room_members m where m.room_id = r.id order by m.joined_at, m.id limit 1
)
from private.chat_rooms_owner_fix_20261222 b
where r.id = b.id and exists (select 1 from public.room_members m where m.room_id = r.id);

-- 멤버 0명 방 (만드는 중인 방은 건드리지 않게 1시간 지난 것만)
delete from public.chat_rooms r
using private.chat_rooms_owner_fix_20261222 b
where r.id = b.id and r.created_at < now() - interval '1 hour'
  and not exists (select 1 from public.room_members m where m.room_id = r.id);

-- 이미 없어진 방의 메시지 (anonymous_message_senders는 message_id FK cascade로 같이 지워지므로 함께 백업)
create table private.orphan_direct_messages_20261222 as
  select d.* from public.direct_messages d
  where d.room_id is not null and not exists (select 1 from public.chat_rooms r where r.id = d.room_id);
create table private.orphan_anonymous_message_senders_20261222 as
  select s.* from public.anonymous_message_senders s
  join private.orphan_direct_messages_20261222 b on b.id = s.message_id;
revoke all on all tables in schema private from public, anon, authenticated;

do $$
declare
  v_backed int;
  v_deleted int;
begin
  select count(*) into v_backed from private.orphan_direct_messages_20261222;
  delete from public.direct_messages d
  where d.room_id is not null and not exists (select 1 from public.chat_rooms r where r.id = d.room_id);
  get diagnostics v_deleted = row_count;
  if v_deleted <> v_backed then
    raise exception '고아 메시지 백업 % 행 ≠ 삭제 % 행, 전체 롤백', v_backed, v_deleted;
  end if;
  raise notice '방장 정리 % 방, 고아 메시지 삭제 % 행 (백업 private.*_20261222)',
    (select count(*) from private.chat_rooms_owner_fix_20261222), v_deleted;
end $$;

-- 5. 방이 지워지면 메시지도 (방장 삭제·마지막 멤버 퇴장·방장 계정 삭제 모두)
create or replace function public.delete_room_messages()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from direct_messages where room_id = old.id;
  return old;
end $$;
revoke execute on function public.delete_room_messages() from public, anon, authenticated;
drop trigger if exists trg_delete_room_messages on public.chat_rooms;
create trigger trg_delete_room_messages after delete on public.chat_rooms
  for each row execute function public.delete_room_messages();
