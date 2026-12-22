-- 익명 라운지 방장은 방장 본인만 안다
--   - chat_rooms SELECT는 created_by를 뺀 컬럼 grant (select *·RETURNING *은 권한 오류라 앱은 컬럼을 적는다, 실시간 페이로드도 컬럼 권한으로 걸러짐)
--     앱이 chat_rooms의 새 컬럼을 읽게 되면 아래 grant select 목록에 추가해야 함
--   - 방장 여부는 함수로: is_room_owner(방 하나, 본인만) / my_room_owners(내 방, 실명 그룹은 방장 id, 라운지는 내가 방장일 때만)
--   - 라운지 참여자는 다른 참여자의 room_members 행을 못 봄 (방장 추정 방지). 인원은 room_member_count
--   - created_by를 호출자 권한으로 읽던 rm_insert 정책 → is_room_owner, 속도 제한 트리거 함수 → security definer
--   - 라운지 닉네임의 나라 접두어("US의 ") 제거: 새 메시지는 트리거가, 저장된 메시지는 private 백업 후 UPDATE
--
-- 되돌리기 (순서대로):
--   grant select on public.chat_rooms to anon, authenticated;
--   alter function public.enforce_rate_limit() security invoker;
--   drop policy if exists rm_select_room_members on public.room_members;
--   create policy rm_select_room_members on public.room_members for select using (is_room_member(room_id));
--   -- rm_insert·hide_anonymous_sender는 20261221233000_lounge_privacy.sql의 정의로 다시 만든 뒤
--   drop function if exists public.is_room_owner(uuid), public.my_room_owners(), public.room_member_count(uuid);
--   update public.direct_messages d set nickname = b.nickname from private.direct_messages_nickname_fix_20261222 b where d.id = b.id;
--
-- TODO(2026-12-29): 문제없으면 백업 삭제
--   drop table private.direct_messages_nickname_fix_20261222;

-- 1. 방장 여부 (chat_rooms.created_by 대신)
create or replace function public.is_room_owner(rid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_rooms where id = rid and created_by = auth.uid())
$$;

create or replace function public.my_room_owners()
returns table (room_id uuid, owner_id uuid) language sql stable security definer set search_path = '' as $$
  select r.id, case when not r.is_anonymous or r.created_by = auth.uid() then r.created_by end
  from public.chat_rooms r
  join public.room_members m on m.room_id = r.id and m.user_id = auth.uid()
$$;

create or replace function public.room_member_count(rid uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select case when public.is_room_member(rid) then (select count(*)::int from public.room_members where room_id = rid) else 0 end
$$;

revoke execute on function public.is_room_owner(uuid), public.my_room_owners(), public.room_member_count(uuid) from public, anon;
grant execute on function public.is_room_owner(uuid), public.my_room_owners(), public.room_member_count(uuid) to authenticated;

-- 2. 정책 안 서브쿼리는 호출자의 컬럼 권한으로 검사되므로 created_by 대신 is_room_owner (조건은 그대로)
drop policy if exists rm_insert on public.room_members;
create policy rm_insert on public.room_members for insert with check (
  -- 본인 가입: 공개방이거나 내가 방장인 방일 때만
  (
    user_id = auth.uid()
    and exists (
      select 1 from public.chat_rooms r
      where r.id = room_members.room_id and (r.is_open = true or public.is_room_owner(r.id))
    )
  )
  or
  -- 남 초대: 실명 그룹이고, 내가 방장이거나 이미 멤버이고, 상대가 나와 수락된 친구일 때만
  (
    exists (select 1 from public.chat_rooms r where r.id = room_members.room_id and r.is_anonymous is not true)
    and (public.is_room_owner(room_id) or public.is_room_member(room_id))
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

-- 3. 속도 제한 트리거(trg_rl_rooms 등)가 created_by를 셀 수 있게
alter function public.enforce_rate_limit() security definer;

-- 4. chat_rooms는 created_by를 뺀 컬럼만 읽음 (정책·트리거·security definer 함수는 그대로 씀)
revoke select on public.chat_rooms from anon, authenticated;
grant select (id, name, created_at, description, is_open, tags, is_anonymous) on public.chat_rooms to anon, authenticated;

-- 5. 라운지에선 내 멤버십 행만 보임 (내 행은 "Enable read for own membership"), 실명 그룹은 그대로 서로 보임
drop policy if exists rm_select_room_members on public.room_members;
create policy rm_select_room_members on public.room_members for select using (
  public.is_room_member(room_id)
  and exists (select 1 from public.chat_rooms r where r.id = room_members.room_id and not r.is_anonymous)
);

-- 6. 라운지 닉네임의 나라 접두어 제거 ("US의 용감한 노마드" → "용감한 노마드", 예전 앱이 보내도)
create or replace function public.hide_anonymous_sender()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.is_anonymous := new.room_id is not null
    and coalesce((select is_anonymous from chat_rooms where id = new.room_id), false);
  if new.is_anonymous then
    new.sender_id := null;
    new.nickname := coalesce(nullif(regexp_replace(btrim(new.nickname), '^[A-Za-z]{2}의 (\S+ \S+)$', '\1'), ''), '익명');
  end if;
  return new;
end $$;

-- 7. 이미 저장된 라운지 메시지 닉네임 (바꾸기 전 값은 private 스키마(API에 노출 안 됨)에 복사)
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.direct_messages_nickname_fix_20261222 as
  select id, nickname from public.direct_messages
  where is_anonymous and nickname ~ '^[A-Za-z]{2}의 \S+ \S+$';
revoke all on private.direct_messages_nickname_fix_20261222 from public, anon, authenticated;

do $$
declare
  v_backed int;
  v_updated int;
begin
  select count(*) into v_backed from private.direct_messages_nickname_fix_20261222;
  update public.direct_messages d
  set nickname = regexp_replace(b.nickname, '^[A-Za-z]{2}의 (\S+ \S+)$', '\1')
  from private.direct_messages_nickname_fix_20261222 b
  where d.id = b.id;
  get diagnostics v_updated = row_count;
  if v_updated <> v_backed then
    raise exception '닉네임 백업 % 행 ≠ 수정 % 행, 전체 롤백', v_backed, v_updated;
  end if;
  raise notice '라운지 닉네임 나라 접두어 제거 % 행 (백업 private.direct_messages_nickname_fix_20261222)', v_updated;
end $$;
