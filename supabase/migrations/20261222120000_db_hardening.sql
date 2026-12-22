-- DB 보강 세 가지
--   1. 닉네임 형식(2~15자 한글·영문·숫자·_)을 서버에서도 검사 (앱 useProfileUpdate.ts와 같은 규칙). 운영 기존 닉네임은 모두 규칙에 맞음(2026-12-22 개수 확인)
--   2. 그룹 만들기를 함수 하나로: 방과 멤버(나 + 친구)가 한 트랜잭션이라 멤버 넣기가 실패하면 방도 남지 않음
--      호출자 권한(security invoker)으로 돌아 기존 정책·트리거(하루 5개, 친구만 초대, 방장 = 나, 이름 길이)를 그대로 거침. 예전 앱의 직접 insert도 그대로 됨
--   3. "나에게만 보이는 방 이름"(room_members.custom_name)은 본인만: 컬럼 SELECT 권한에서 빼고 내 것은 my_room_custom_names()로
--      실명 그룹 멤버끼리 행은 계속 보임(멤버 목록·초대). 실시간 페이로드도 컬럼 권한으로 걸러짐. 본인 행 UPDATE는 그대로
--      앱이 room_members의 새 컬럼을 읽게 되면 아래 grant select 목록에 추가해야 함
--
-- 되돌리기:
--   alter table public.profiles drop constraint profiles_username_format, alter column username drop not null;
--   drop function if exists public.create_group_room(text, uuid[]), public.my_room_custom_names();
--   grant select on public.room_members to anon, authenticated;

-- 1. 닉네임
alter table public.profiles
  alter column username set not null,
  add constraint profiles_username_format check (username ~ '^[a-zA-Z0-9가-힣_]{2,15}$');

-- 2. 그룹 만들기
create or replace function public.create_group_room(p_name text, p_member_ids uuid[])
returns uuid language plpgsql set search_path = '' as $$
declare
  v_room uuid;
begin
  if auth.uid() is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if coalesce(btrim(p_name), '') = '' or coalesce(cardinality(p_member_ids), 0) = 0 then
    raise exception 'room name and members are required' using errcode = '22023';
  end if;
  insert into public.chat_rooms (name, created_by, is_open) values (p_name, auth.uid(), false) returning id into v_room;
  insert into public.room_members (room_id, user_id)
    select distinct v_room, u from unnest(p_member_ids || auth.uid()) u;
  return v_room;
end $$;

revoke execute on function public.create_group_room(text, uuid[]) from public, anon;
grant execute on function public.create_group_room(text, uuid[]) to authenticated;

-- 3. 나에게만 보이는 방 이름
revoke select on public.room_members from anon, authenticated;
grant select (id, room_id, user_id, joined_at, created_at) on public.room_members to anon, authenticated;

create or replace function public.my_room_custom_names()
returns table (room_id uuid, custom_name text) language sql stable security definer set search_path = '' as $$
  select m.room_id, m.custom_name from public.room_members m where m.user_id = auth.uid() and m.custom_name is not null
$$;

revoke execute on function public.my_room_custom_names() from public, anon;
grant execute on function public.my_room_custom_names() to authenticated;
