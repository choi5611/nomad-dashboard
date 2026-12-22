-- 라운지 만들기를 함수 하나로 + 라운지 목록을 서버에서 검색·개수 제한
--   1. create_chat_room: 방과 내 멤버 행이 한 트랜잭션 (멤버 넣기가 실패하면 방도 남지 않음, create_group_room과 같은 모양)
--      CreateChatModal의 라운지·실명 그룹 둘 다. 호출자 권한(security invoker)이라 기존 정책·트리거
--      (하루 5개, 방장 = 나, 이름·설명 길이, 실명 그룹은 목록에 못 올림)를 그대로 거침. 예전 앱의 직접 insert도 그대로 됨
--   2. search_open_rooms: 목록에 보이는 라운지를 최신순으로 p_limit개(1~100, 기본 50)까지.
--      검색어는 이름·설명·태그에 대소문자 무시 부분 일치 (앱이 받아 와서 거르던 것과 같음). 호출자 권한이라 chat_rooms 정책을 그대로 탐
--
-- 되돌리기:
--   drop function if exists public.create_chat_room(text, text, text[], boolean), public.search_open_rooms(text, integer);

-- 1. 방 만들기
create or replace function public.create_chat_room(p_name text, p_description text, p_tags text[], p_is_lounge boolean)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_room uuid;
begin
  if auth.uid() is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if coalesce(btrim(p_name), '') = '' or p_is_lounge is null then
    raise exception 'room name and type are required' using errcode = '22023';
  end if;
  insert into public.chat_rooms (name, description, tags, is_open, is_anonymous, created_by)
    values (p_name, p_description, coalesce(p_tags, '{}'), p_is_lounge, p_is_lounge, auth.uid())
    returning id into v_room;
  insert into public.room_members (room_id, user_id) values (v_room, auth.uid());
  return v_room;
end $$;

revoke execute on function public.create_chat_room(text, text, text[], boolean) from public, anon;
grant execute on function public.create_chat_room(text, text, text[], boolean) to authenticated;

-- 2. 라운지 목록·검색 (비로그인도 목록은 봄)
create or replace function public.search_open_rooms(p_term text default null, p_limit integer default 50)
returns table (id uuid, name text, description text, is_open boolean, is_anonymous boolean, tags text[])
language sql stable set search_path = '' as $$
  select r.id, r.name, r.description, r.is_open, r.is_anonymous, r.tags
  from public.chat_rooms r
  where r.is_open
    and (
      coalesce(btrim(p_term), '') = ''
      or strpos(lower(r.name), lower(btrim(p_term))) > 0
      or strpos(lower(coalesce(r.description, '')), lower(btrim(p_term))) > 0
      or exists (select 1 from unnest(r.tags) t where strpos(lower(t), lower(btrim(p_term))) > 0)
    )
  order by r.created_at desc, r.id
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
$$;

revoke execute on function public.search_open_rooms(text, integer) from public;
grant execute on function public.search_open_rooms(text, integer) to anon, authenticated;
