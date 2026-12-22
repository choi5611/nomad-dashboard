-- 기준 스냅숏: 운영 DB public·private 스키마의 구조(표·함수·뷰·제약·인덱스·트리거·RLS 정책·권한·Realtime)와 가입 트리거. 데이터 없음
-- 운영 supabase_migrations.schema_migrations가 20261222132100까지인 상태를 카탈로그 읽기로 옮김 (2026-12-22)
-- 운영에는 적용하지 않는다 (supabase/migrations/ 밖이라 migrate.sh가 읽지 않음). 이미 운영에 있는 마이그레이션은 아래 기록으로 건너뜀
--
-- 저장소만으로 빈 Postgres 17에 스키마 만들기:
--   psql "$DB" -v ON_ERROR_STOP=1 -f supabase/tests/setup/00_supabase_stub.sql   (Supabase가 주는 역할·auth·확장·publication 흉내)
--   psql "$DB" -v ON_ERROR_STOP=1 -f supabase/baseline.sql
--   bash supabase/migrate.sh "$DB"                                               (이 스냅숏 뒤의 마이그레이션)
-- CI db-test가 이 순서로 만든 DB와 운영 덤프 DB의 pg_dump를 비교한다 (다르면 실패)
-- 이 파일은 고치지 말고 바꿀 것은 새 마이그레이션으로. 저장 공간(storage 버킷·정책)은 Supabase storage 스키마라 여기 없음

create schema private;

-- 표 (private은 마이그레이션이 남긴 백업 표, 12-29 이후 삭제 예정)
create table private.chat_rooms_owner_fix_20261222 (
  id uuid,
  name text,
  created_by uuid,
  created_at timestamp with time zone,
  description text,
  is_open boolean,
  tags text[],
  is_anonymous boolean
);
create table private.direct_messages_nickname_fix_20261222 (
  id uuid,
  nickname text
);
create table private.orphan_anonymous_message_senders_20261222 (
  message_id uuid,
  room_id uuid,
  sender_id uuid
);
create table private.orphan_direct_messages_20261222 (
  id uuid,
  sender_id uuid,
  receiver_id uuid,
  room_id uuid,
  content text,
  is_anonymous boolean,
  nickname text,
  created_at timestamp with time zone,
  deleted_at timestamp with time zone
);
create table public.anonymous_message_senders (
  message_id uuid not null,
  room_id uuid not null,
  sender_id uuid not null
);
create table public.chat_rooms (
  id uuid default gen_random_uuid() not null,
  name text not null,
  created_by uuid not null,
  created_at timestamp with time zone default now() not null,
  description text,
  is_open boolean default false,
  tags text[] default '{}'::text[],
  is_anonymous boolean not null
);
create table public.cities (
  id uuid default gen_random_uuid() not null,
  name text not null,
  display_name text not null,
  lat double precision not null,
  lng double precision not null,
  timezone text not null,
  country_code text not null,
  currency_code text not null,
  priority integer default 1,
  is_official boolean default true,
  discoverer_id uuid,
  created_at timestamp with time zone default now()
);
create table public.comments (
  id uuid default extensions.uuid_generate_v4() not null,
  post_id uuid not null,
  author_id uuid not null,
  content text not null,
  created_at timestamp with time zone default now(),
  parent_id uuid
);
create table public.direct_messages (
  id uuid default gen_random_uuid() not null,
  sender_id uuid,
  receiver_id uuid,
  room_id uuid,
  content text not null,
  is_anonymous boolean default false,
  nickname text,
  created_at timestamp with time zone default now(),
  deleted_at timestamp with time zone
);
create table public.fcm_tokens (
  user_id uuid,
  token text not null,
  device_type text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.friendships (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  friend_id uuid not null,
  status text default 'pending'::text,
  created_at timestamp with time zone default now()
);
create table public.keep_alive (
  id integer default 1 not null,
  pinged_at timestamp with time zone default now() not null
);
create table public.likes (
  id uuid default extensions.uuid_generate_v4() not null,
  post_id uuid not null,
  user_id uuid not null,
  created_at timestamp with time zone default now()
);
create table public.messages (
  id uuid default gen_random_uuid() not null,
  created_at timestamp with time zone default now() not null,
  content text not null,
  author_id uuid not null,
  city_id text not null,
  deleted_at timestamp with time zone
);
create table public.notifications (
  id uuid default gen_random_uuid() not null,
  created_at timestamp with time zone default now() not null,
  receiver_id uuid not null,
  sender_id uuid not null,
  type text not null,
  post_id uuid,
  is_read boolean default false not null,
  comment_id uuid
);
create table public.posts (
  id uuid default extensions.uuid_generate_v4() not null,
  author_id uuid not null,
  city_id text not null,
  category text not null,
  content text not null,
  created_at timestamp with time zone default now(),
  image_urls text[] default '{}'::text[]
);
create table public.profiles (
  id uuid not null,
  username text not null,
  avatar_url text,
  bio text,
  updated_at timestamp with time zone default now(),
  username_updated_at timestamp with time zone,
  country_code text default 'KR'::text,
  xp integer default 0,
  is_stealth_mode boolean default false,
  is_private_log boolean default false,
  badges jsonb default '[]'::jsonb,
  created_at timestamp with time zone default now() not null
);
create table public.room_members (
  id uuid default gen_random_uuid() not null,
  room_id uuid not null,
  user_id uuid not null,
  joined_at timestamp with time zone default now() not null,
  custom_name text,
  created_at timestamp with time zone default now()
);
create table public.visits (
  id uuid default gen_random_uuid() not null,
  user_id uuid,
  city_id text not null,
  visited_at timestamp with time zone default now() not null,
  created_at timestamp with time zone default now()
);

-- 함수
CREATE OR REPLACE FUNCTION public.avatar_url_ok(url text, uid uuid)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select url is null or coalesce(
    url ~ ('^https://yoqfswdtfhnrdktgndvk\.supabase\.co/storage/v1/object/public/avatars/' || uid::text || '/[A-Za-z0-9_-]+\.[A-Za-z0-9]+$')
    or url = 'https://api.dicebear.com/7.x/avataaars/svg?seed=' || uid::text
    or url ~ '^https://lh[0-9]+\.googleusercontent\.com/'
    or url ~ '^https://avatars\.githubusercontent\.com/',
    false)
$function$
;
CREATE OR REPLACE FUNCTION public.award_xp_on_city()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is not null then
    update profiles set xp = coalesce(xp, 0) + 100 where id = auth.uid();
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.award_xp_on_comment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update profiles set xp = coalesce(xp, 0) + 5 where id = new.author_id;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.award_xp_on_like()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_author uuid;
begin
  select author_id into v_author from posts where id = new.post_id;
  if v_author is not null and v_author <> new.user_id then
    update profiles set xp = coalesce(xp, 0) + 2 where id = v_author;
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.award_xp_on_post()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update profiles set xp = coalesce(xp, 0) + 10 where id = new.author_id;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.block_system_prefix()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is not null and left(ltrim(new.content), 8) = '[SYSTEM]' then
    raise exception 'reserved prefix' using errcode = 'P0001';
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.can_see_group_message(rid uuid, sent_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select not exists (
    select 1 from public.chat_rooms r
    where r.id = rid and not r.is_anonymous
      and not exists (
        select 1 from public.room_members m
        where m.room_id = rid and m.user_id = auth.uid() and m.joined_at <= sent_at
      )
  )
$function$
;
CREATE OR REPLACE FUNCTION public.check_visit_city()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if not exists (select 1 from cities where lower(display_name) = new.city_id) then
    raise exception 'unknown city: %', new.city_id using errcode = '23503';
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.create_group_room(p_name text, p_member_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
end $function$
;
CREATE OR REPLACE FUNCTION public.delete_empty_room_on_exit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- OLD.room_id는 방금 멤버가 나간 그 방의 ID입니다.
  -- room_members 테이블에서 해당 room_id를 가진 멤버가 존재하는지 확인합니다.
  IF NOT EXISTS (
    SELECT 1 FROM public.room_members 
    WHERE room_id = OLD.room_id
  ) THEN
    -- 멤버가 하나도 없으면 방을 삭제합니다.
    DELETE FROM public.chat_rooms 
    WHERE id = OLD.room_id;
  END IF;
  
  RETURN OLD;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.delete_own_message(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_table text;
  v_owner uuid;
  v_created_at timestamptz;
  v_deleted_at timestamptz;
begin
  -- 익명 라운지 메시지는 sender_id가 비어 있어 실제 작성자 기록(anonymous_message_senders)으로 본인 확인
  select 'direct_messages', coalesce(m.sender_id, s.sender_id), m.created_at, m.deleted_at
    into v_table, v_owner, v_created_at, v_deleted_at
    from direct_messages m
    left join anonymous_message_senders s on s.message_id = m.id
    where m.id = p_id
    for update of m;
  if not found then
    select 'messages', author_id, created_at, deleted_at
      into v_table, v_owner, v_created_at, v_deleted_at
      from messages
      where id = p_id
      for update;
  end if;

  -- 없는 메시지와 남의 메시지는 같은 오류 (남의 메시지 id가 있는지 알려 주지 않게)
  if (v_owner = auth.uid()) is not true then
    raise exception 'not_your_message' using errcode = '42501';
  end if;
  if v_deleted_at is not null then
    raise exception 'already_deleted' using errcode = 'P0001';
  end if;
  if (v_created_at > now() - interval '5 minutes') is not true then
    raise exception 'delete_window_expired' using errcode = 'P0001';
  end if;

  if v_table = 'direct_messages' then
    update direct_messages set deleted_at = now(), content = '삭제된 메시지입니다' where id = p_id;
  else
    update messages set deleted_at = now(), content = '삭제된 메시지입니다' where id = p_id;
  end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.delete_room(p_room_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  delete from chat_rooms where id = p_room_id and created_by = auth.uid();
  if not found then
    raise exception 'only the room owner can delete the room' using errcode = '42501';
  end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.delete_room_messages()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  delete from direct_messages where room_id = old.id;
  return old;
end $function$
;
CREATE OR REPLACE FUNCTION public.enforce_rate_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_n int;
begin
  if auth.uid() is null then
    return new;
  end if;

  execute format(
    'select count(*) from public.%I where %I = $1 and created_at > now() - $2::interval',
    tg_table_name, tg_argv[0]
  ) into v_n using auth.uid(), tg_argv[2];

  if v_n >= tg_argv[1]::int then
    raise exception 'rate_limited:%', tg_table_name using errcode = 'P0001';
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.enforce_username_cooldown()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.username is distinct from old.username then
    if old.username_updated_at is not null and old.username_updated_at > now() - interval '30 days' then
      raise exception 'username can be changed once every 30 days' using errcode = 'P0001';
    end if;
    new.username_updated_at := now();
  else
    new.username_updated_at := old.username_updated_at;
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.guard_city_discovery()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null then
    return new; -- 대시보드/서비스 키로 넣는 공식 도시는 제한 없음
  end if;
  new.priority := 3;
  new.is_official := false;
  new.discoverer_id := auth.uid();
  if (select count(*) from cities where discoverer_id = auth.uid() and created_at > now() - interval '1 day') >= 3 then
    raise exception 'daily city discovery limit reached' using errcode = 'P0001';
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uname text := left(regexp_replace(
    coalesce(new.raw_user_meta_data->>'username', new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1), ''),
    '[^A-Za-z0-9가-힣_]', '', 'g'), 10);
begin
  if length(uname) < 2 then
    uname := 'nomad';
  end if;
  if exists (select 1 from public.profiles where lower(username) = lower(uname)) then
    uname := uname || '_' || left(new.id::text, 4);
  end if;

  insert into public.profiles (id, username, avatar_url)
  values (
    new.id,
    uname,
    coalesce(new.raw_user_meta_data->>'avatar_url', 'https://api.dicebear.com/7.x/avataaars/svg?seed=' || new.id)
  );
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.handle_visit_xp_reward()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- 방문 인증 성공 시 해당 유저에게 50 XP 지급
  update public.profiles
  set xp = coalesce(xp, 0) + 50
  where id = new.user_id;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.hide_anonymous_sender()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  new.is_anonymous := new.room_id is not null
    and coalesce((select is_anonymous from chat_rooms where id = new.room_id), false);
  if new.is_anonymous then
    new.sender_id := null;
    new.nickname := coalesce(nullif(regexp_replace(btrim(new.nickname), '^[A-Za-z]{2}의 (\S+ \S+)$', '\1'), ''), '익명');
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.is_room_member(rid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from room_members
    where room_id = rid and user_id = auth.uid()
  );
$function$
;
CREATE OR REPLACE FUNCTION public.is_room_owner_with_others(rid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from chat_rooms r
    where r.id = rid and r.created_by = auth.uid()
      and exists (select 1 from room_members m where m.room_id = rid and m.user_id <> auth.uid())
  )
$function$
;
CREATE OR REPLACE FUNCTION public.is_room_owner(rid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.chat_rooms where id = rid and created_by = auth.uid())
$function$
;
CREATE OR REPLACE FUNCTION public.my_room_custom_names()
 RETURNS TABLE(room_id uuid, custom_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.room_id, m.custom_name from public.room_members m where m.user_id = auth.uid() and m.custom_name is not null
$function$
;
CREATE OR REPLACE FUNCTION public.my_room_owners()
 RETURNS TABLE(room_id uuid, owner_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select r.id, case when not r.is_anonymous or r.created_by = auth.uid() then r.created_by end
  from public.chat_rooms r
  join public.room_members m on m.room_id = r.id and m.user_id = auth.uid()
$function$
;
CREATE OR REPLACE FUNCTION public.notify_on_comment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_notified uuid[] := array[new.author_id];
  v_target uuid;
begin
  if new.parent_id is not null then
    select author_id into v_target from comments where id = new.parent_id;
    if v_target is not null and not v_target = any(v_notified) then
      insert into notifications (receiver_id, sender_id, type, post_id, comment_id)
      values (v_target, new.author_id, 'reply', new.post_id, new.id);
      v_notified := v_notified || v_target;
    end if;
  end if;

  for v_target in
    select p.id from profiles p
    where p.username in (select (regexp_matches(new.content, '(?<![A-Za-z0-9_])@([A-Za-z0-9_가-힣]+)', 'g'))[1])
  loop
    if not v_target = any(v_notified) then
      insert into notifications (receiver_id, sender_id, type, post_id, comment_id)
      values (v_target, new.author_id, 'mention', new.post_id, new.id);
      v_notified := v_notified || v_target;
    end if;
  end loop;

  select author_id into v_target from posts where id = new.post_id;
  if v_target is not null and not v_target = any(v_notified) then
    insert into notifications (receiver_id, sender_id, type, post_id, comment_id)
    values (v_target, new.author_id, 'comment', new.post_id, new.id);
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.notify_on_friend_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status = 'pending' then
    insert into notifications (receiver_id, sender_id, type)
    values (new.friend_id, new.user_id, 'friend_request');
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.notify_on_like()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_author uuid;
begin
  select author_id into v_author from posts where id = new.post_id;
  -- 좋아요를 눌렀다 뺐다 반복해도 같은 사람의 같은 글 좋아요 알림은 한 번만
  if v_author is not null and v_author <> new.user_id and not exists (
    select 1 from notifications where type = 'like' and sender_id = new.user_id and post_id = new.post_id
  ) then
    insert into notifications (receiver_id, sender_id, type, post_id)
    values (v_author, new.user_id, 'like', new.post_id);
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.post_media_urls_ok(urls text[], author uuid)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select coalesce(bool_and(coalesce(
    u ~ ('^https://yoqfswdtfhnrdktgndvk\.supabase\.co/storage/v1/object/public/post-(images|videos)/' || author::text || '/[A-Za-z0-9_-]+\.[A-Za-z0-9]+$'),
    false)), true)
  from unnest(urls) u
$function$
;
CREATE OR REPLACE FUNCTION public.profiles_default_avatar()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if not public.avatar_url_ok(new.avatar_url, new.id) then
    new.avatar_url := 'https://api.dicebear.com/7.x/avataaars/svg?seed=' || new.id::text;
  end if;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.reclaim_xp_on_comment_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is distinct from old.author_id then
    return old; -- cascade로 지워질 때 auth.uid()는 글·부모 댓글을 지운 사람
  end if;
  update profiles set xp = greatest(coalesce(xp, 0) - 5, 0) where id = old.author_id;
  return old;
end $function$
;
CREATE OR REPLACE FUNCTION public.reclaim_xp_on_post_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update profiles set xp = greatest(coalesce(xp, 0) - 10, 0) where id = old.author_id;
  return old;
end $function$
;
CREATE OR REPLACE FUNCTION public.reclaim_xp_on_unlike()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_author uuid;
begin
  select author_id into v_author from posts where id = old.post_id;
  if v_author is not null and v_author <> old.user_id then
    update profiles set xp = greatest(coalesce(xp, 0) - 2, 0) where id = v_author;
  end if;
  return old;
end $function$
;
CREATE OR REPLACE FUNCTION public.record_anonymous_sender()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.is_anonymous then
    insert into anonymous_message_senders (message_id, room_id, sender_id)
    values (new.id, new.room_id, auth.uid());
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.room_member_count(rid uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when public.is_room_member(rid) then (select count(*)::int from public.room_members where room_id = rid) else 0 end
$function$
;
CREATE OR REPLACE FUNCTION public.set_room_is_anonymous()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  new.is_anonymous := coalesce(new.is_anonymous, new.is_open, false);
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.transfer_room_owner(p_room_id uuid, p_new_owner uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

-- 뷰
create view public.searchable_posts with (security_invoker=true) as
 SELECT p.id,
    p.author_id,
    p.city_id,
    p.category,
    p.content,
    p.created_at,
    p.image_urls,
    pr.username AS author_username,
    pr.avatar_url AS author_avatar_url,
    pr.xp AS author_xp,
        CASE
            WHEN (pr.xp >= 1000) THEN 'Grand Nomad'::text
            WHEN (pr.xp >= 500) THEN 'Elite Explorer'::text
            WHEN (pr.xp >= 200) THEN 'Steady Traveler'::text
            WHEN (pr.xp >= 50) THEN 'Active Voyager'::text
            ELSE 'Newcomer'::text
        END AS author_rank,
    ((((COALESCE(p.content, ''::text) || ' '::text) || COALESCE(pr.username, ''::text)) || ' '::text) || COALESCE(( SELECT string_agg(c.content, ' '::text) AS string_agg
           FROM public.comments c
          WHERE (c.post_id = p.id)), ''::text)) AS search_blob,
    ( SELECT count(*) AS count
           FROM public.likes l
          WHERE (l.post_id = p.id)) AS likes_count,
    ( SELECT count(*) AS count
           FROM public.comments c2
          WHERE (c2.post_id = p.id)) AS comments_count
   FROM (public.posts p
     LEFT JOIN public.profiles pr ON ((p.author_id = pr.id)));

-- 제약 (외래 키는 마지막)
alter table only public.anonymous_message_senders add constraint anonymous_message_senders_pkey PRIMARY KEY (message_id);
alter table only public.chat_rooms add constraint chat_rooms_listed_only_anonymous CHECK ((is_anonymous OR (NOT COALESCE(is_open, false))));
alter table only public.chat_rooms add constraint chat_rooms_pkey PRIMARY KEY (id);
alter table only public.chat_rooms add constraint rooms_len CHECK (((char_length(name) <= 50) AND (char_length(COALESCE(description, ''::text)) <= 300))) NOT VALID;
alter table only public.cities add constraint cities_coords_check CHECK ((((lat >= ('-90'::integer)::double precision) AND (lat <= (90)::double precision)) AND ((lng >= ('-180'::integer)::double precision) AND (lng <= (180)::double precision))));
alter table only public.cities add constraint cities_display_name_check CHECK (((btrim(display_name) <> ''::text) AND (char_length(display_name) <= 60) AND (display_name !~ '[[:cntrl:]]'::text)));
alter table only public.cities add constraint cities_name_check CHECK (((btrim(name) <> ''::text) AND (char_length(name) <= 60)));
alter table only public.cities add constraint cities_name_key UNIQUE (name);
alter table only public.cities add constraint cities_pkey PRIMARY KEY (id);
alter table only public.comments add constraint comments_len CHECK ((char_length(content) <= 1000)) NOT VALID;
alter table only public.comments add constraint comments_pkey PRIMARY KEY (id);
alter table only public.direct_messages add constraint direct_messages_pkey PRIMARY KEY (id);
alter table only public.direct_messages add constraint dm_len CHECK ((char_length(content) <= 2000)) NOT VALID;
alter table only public.fcm_tokens add constraint fcm_tokens_pkey PRIMARY KEY (token);
alter table only public.friendships add constraint friendships_pkey PRIMARY KEY (id);
alter table only public.friendships add constraint friendships_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'rejected'::text])));
alter table only public.friendships add constraint friendships_user_id_friend_id_key UNIQUE (user_id, friend_id);
alter table only public.keep_alive add constraint keep_alive_pkey PRIMARY KEY (id);
alter table only public.keep_alive add constraint single_row CHECK ((id = 1));
alter table only public.likes add constraint likes_pkey PRIMARY KEY (id);
alter table only public.likes add constraint likes_post_id_user_id_key UNIQUE (post_id, user_id);
alter table only public.messages add constraint messages_len CHECK ((char_length(content) <= 1000)) NOT VALID;
alter table only public.messages add constraint messages_pkey PRIMARY KEY (id);
alter table only public.notifications add constraint notifications_pkey PRIMARY KEY (id);
alter table only public.posts add constraint posts_image_urls_allowed CHECK (((cardinality(image_urls) <= 12) AND public.post_media_urls_ok(image_urls, author_id)));
alter table only public.posts add constraint posts_len CHECK ((char_length(content) <= 5000)) NOT VALID;
alter table only public.posts add constraint posts_pkey PRIMARY KEY (id);
alter table only public.profiles add constraint profiles_avatar_url_allowed CHECK (public.avatar_url_ok(avatar_url, id));
alter table only public.profiles add constraint profiles_pkey PRIMARY KEY (id);
alter table only public.profiles add constraint profiles_username_format CHECK ((username ~ '^[a-zA-Z0-9가-힣_]{2,15}$'::text));
alter table only public.profiles add constraint profiles_username_key UNIQUE (username);
alter table only public.room_members add constraint room_members_pkey PRIMARY KEY (id);
alter table only public.room_members add constraint room_members_room_id_user_id_key UNIQUE (room_id, user_id);
alter table only public.visits add constraint visits_pkey PRIMARY KEY (id);
alter table only public.visits add constraint visits_user_id_city_id_key UNIQUE (user_id, city_id);
alter table only public.anonymous_message_senders add constraint anonymous_message_senders_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.direct_messages(id) ON DELETE CASCADE;
alter table only public.anonymous_message_senders add constraint anonymous_message_senders_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table only public.chat_rooms add constraint chat_rooms_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table only public.cities add constraint cities_discoverer_id_fkey FOREIGN KEY (discoverer_id) REFERENCES public.profiles(id);
alter table only public.comments add constraint comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table only public.comments add constraint comments_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.comments(id) ON DELETE CASCADE;
alter table only public.comments add constraint comments_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.posts(id) ON DELETE CASCADE;
alter table only public.direct_messages add constraint direct_messages_receiver_id_fkey FOREIGN KEY (receiver_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table only public.direct_messages add constraint direct_messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table only public.fcm_tokens add constraint fcm_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table only public.friendships add constraint friendships_friend_id_fkey FOREIGN KEY (friend_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table only public.friendships add constraint friendships_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table only public.likes add constraint likes_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.posts(id) ON DELETE CASCADE;
alter table only public.likes add constraint likes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table only public.messages add constraint messages_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table only public.notifications add constraint notifications_comment_id_fkey FOREIGN KEY (comment_id) REFERENCES public.comments(id) ON DELETE CASCADE;
alter table only public.notifications add constraint notifications_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.posts(id) ON DELETE CASCADE;
alter table only public.notifications add constraint notifications_receiver_id_fkey FOREIGN KEY (receiver_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table only public.notifications add constraint notifications_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table only public.posts add constraint posts_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
alter table only public.profiles add constraint profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table only public.room_members add constraint room_members_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.chat_rooms(id) ON DELETE CASCADE;
alter table only public.room_members add constraint room_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table only public.visits add constraint visits_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- 인덱스 (제약이 만드는 것 말고)
CREATE UNIQUE INDEX friendships_pair_undirected_uniq ON public.friendships USING btree (LEAST(user_id, friend_id), GREATEST(user_id, friend_id));
CREATE UNIQUE INDEX profiles_username_lower_uq ON public.profiles USING btree (lower(username));

alter table only public.direct_messages replica identity full;

-- 트리거
CREATE TRIGGER trg_delete_room_messages AFTER DELETE ON public.chat_rooms FOR EACH ROW EXECUTE FUNCTION public.delete_room_messages();
CREATE TRIGGER trg_rl_rooms BEFORE INSERT ON public.chat_rooms FOR EACH ROW EXECUTE FUNCTION public.enforce_rate_limit('created_by', '5', '1 day');
CREATE TRIGGER trg_room_is_anonymous BEFORE INSERT ON public.chat_rooms FOR EACH ROW EXECUTE FUNCTION public.set_room_is_anonymous();
CREATE TRIGGER trg_city_discovery_guard BEFORE INSERT ON public.cities FOR EACH ROW EXECUTE FUNCTION public.guard_city_discovery();
CREATE TRIGGER trg_xp_city_insert AFTER INSERT ON public.cities FOR EACH ROW EXECUTE FUNCTION public.award_xp_on_city();
CREATE TRIGGER trg_notify_comment AFTER INSERT ON public.comments FOR EACH ROW EXECUTE FUNCTION public.notify_on_comment();
CREATE TRIGGER trg_rl_comments BEFORE INSERT ON public.comments FOR EACH ROW EXECUTE FUNCTION public.enforce_rate_limit('author_id', '30', '10 minutes');
CREATE TRIGGER trg_xp_comment_delete AFTER DELETE ON public.comments FOR EACH ROW EXECUTE FUNCTION public.reclaim_xp_on_comment_delete();
CREATE TRIGGER trg_xp_comment_insert AFTER INSERT ON public.comments FOR EACH ROW EXECUTE FUNCTION public.award_xp_on_comment();
CREATE TRIGGER trg_block_system_prefix BEFORE INSERT OR UPDATE OF content ON public.direct_messages FOR EACH ROW EXECUTE FUNCTION public.block_system_prefix();
CREATE TRIGGER trg_hide_anonymous_sender BEFORE INSERT ON public.direct_messages FOR EACH ROW EXECUTE FUNCTION public.hide_anonymous_sender();
CREATE TRIGGER trg_record_anonymous_sender AFTER INSERT ON public.direct_messages FOR EACH ROW EXECUTE FUNCTION public.record_anonymous_sender();
CREATE TRIGGER trg_notify_friend_request AFTER INSERT ON public.friendships FOR EACH ROW EXECUTE FUNCTION public.notify_on_friend_request();
CREATE TRIGGER trg_notify_like AFTER INSERT ON public.likes FOR EACH ROW EXECUTE FUNCTION public.notify_on_like();
CREATE TRIGGER trg_xp_like_delete AFTER DELETE ON public.likes FOR EACH ROW EXECUTE FUNCTION public.reclaim_xp_on_unlike();
CREATE TRIGGER trg_xp_like_insert AFTER INSERT ON public.likes FOR EACH ROW EXECUTE FUNCTION public.award_xp_on_like();
CREATE TRIGGER trg_rl_messages BEFORE INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.enforce_rate_limit('author_id', '20', '1 minute');
CREATE TRIGGER trg_rl_posts BEFORE INSERT ON public.posts FOR EACH ROW EXECUTE FUNCTION public.enforce_rate_limit('author_id', '10', '1 hour');
CREATE TRIGGER trg_xp_post_delete AFTER DELETE ON public.posts FOR EACH ROW EXECUTE FUNCTION public.reclaim_xp_on_post_delete();
CREATE TRIGGER trg_xp_post_insert AFTER INSERT ON public.posts FOR EACH ROW EXECUTE FUNCTION public.award_xp_on_post();
CREATE TRIGGER trg_profiles_default_avatar BEFORE INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_default_avatar();
CREATE TRIGGER trg_username_cooldown BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.enforce_username_cooldown();
CREATE TRIGGER on_room_member_exit AFTER DELETE ON public.room_members FOR EACH ROW EXECUTE FUNCTION public.delete_empty_room_on_exit();
CREATE TRIGGER on_visit_verify AFTER INSERT ON public.visits FOR EACH ROW EXECUTE FUNCTION public.handle_visit_xp_reward();
CREATE TRIGGER trg_visit_city_check BEFORE INSERT ON public.visits FOR EACH ROW EXECUTE FUNCTION public.check_visit_city();
-- 가입하면 프로필 만들기 (auth 스키마라 CI 덤프 비교에는 안 들어감)
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- RLS·정책
alter table public.anonymous_message_senders enable row level security;
alter table public.chat_rooms enable row level security;
alter table public.cities enable row level security;
alter table public.comments enable row level security;
alter table public.direct_messages enable row level security;
alter table public.fcm_tokens enable row level security;
alter table public.friendships enable row level security;
alter table public.keep_alive enable row level security;
alter table public.likes enable row level security;
alter table public.messages enable row level security;
alter table public.notifications enable row level security;
alter table public.posts enable row level security;
alter table public.profiles enable row level security;
alter table public.room_members enable row level security;
alter table public.visits enable row level security;
create policy "Senders can see their own anonymous messages" on public.anonymous_message_senders for select to public
  using ((auth.uid() = sender_id));
create policy "Users can update their own rooms" on public.chat_rooms for update to public
  using ((auth.uid() = created_by))
  with check ((auth.uid() = created_by));
create policy allow_insert_chat_rooms on public.chat_rooms for insert to authenticated
  with check ((auth.uid() = created_by));
create policy cr_select on public.chat_rooms for select to public
  using (((is_open = true) OR (created_by = auth.uid()) OR public.is_room_member(id)));
create policy "Anyone can view cities" on public.cities for select to public
  using (true);
create policy "Authenticated users can discover cities" on public.cities for insert to public
  with check ((auth.uid() IS NOT NULL));
create policy "Comments Auth Delete" on public.comments for delete to public
  using ((auth.uid() = author_id));
create policy "Comments Auth Insert" on public.comments for insert to public
  with check ((auth.uid() = author_id));
create policy "Comments Auth Update" on public.comments for update to public
  using ((auth.uid() = author_id));
create policy "Comments are viewable by everyone" on public.comments for select to public
  using (true);
create policy dm_insert on public.direct_messages for insert to public
  with check ((((auth.uid() = sender_id) AND (((receiver_id IS NOT NULL) AND (room_id IS NULL)) OR ((room_id IS NOT NULL) AND public.is_room_member(room_id)))) OR (is_anonymous AND (sender_id IS NULL) AND (room_id IS NOT NULL) AND public.is_room_member(room_id))));
create policy dm_select on public.direct_messages for select to public
  using ((((auth.uid() = sender_id) OR (auth.uid() = receiver_id) OR ((room_id IS NOT NULL) AND public.is_room_member(room_id))) AND ((room_id IS NULL) OR public.can_see_group_message(room_id, created_at))));
create policy "Users can manage their own tokens" on public.fcm_tokens for all to public
  using ((auth.uid() = user_id));
create policy "Users can delete friendships" on public.friendships for delete to public
  using (((auth.uid() = user_id) OR (auth.uid() = friend_id)));
create policy "Users can send friend requests" on public.friendships for insert to public
  with check (((auth.uid() = user_id) AND (friend_id <> user_id) AND (status = 'pending'::text)));
create policy "Users can view their own friendships" on public.friendships for select to public
  using (((auth.uid() = user_id) OR (auth.uid() = friend_id)));
create policy fr_update_recipient on public.friendships for update to public
  using ((auth.uid() = friend_id))
  with check ((auth.uid() = friend_id));
create policy keep_alive_anon_select on public.keep_alive for select to anon
  using (true);
create policy keep_alive_anon_update on public.keep_alive for update to anon
  using (true)
  with check (true);
create policy "Likes Auth Delete" on public.likes for delete to public
  using ((auth.uid() = user_id));
create policy "Likes Auth Insert" on public.likes for insert to public
  with check ((auth.uid() = user_id));
create policy "Likes are viewable by everyone" on public.likes for select to public
  using (true);
create policy "Authenticated users can insert messages" on public.messages for insert to public
  with check ((auth.uid() = author_id));
create policy "Messages are viewable by everyone" on public.messages for select to public
  using (true);
create policy "Users can update their own notifications" on public.notifications for update to public
  using ((auth.uid() = receiver_id));
create policy "Users can view their own notifications" on public.notifications for select to public
  using ((auth.uid() = receiver_id));
create policy "Public posts are viewable by everyone." on public.posts for select to public
  using (true);
create policy "Users can delete their own posts" on public.posts for delete to public
  using ((auth.uid() = author_id));
create policy "Users can insert their own posts." on public.posts for insert to public
  with check ((auth.uid() = author_id));
create policy "Users can update their own posts." on public.posts for update to public
  using ((auth.uid() = author_id));
create policy "Public profiles are viewable by everyone" on public.profiles for select to public
  using (true);
create policy "Users can update own profile" on public.profiles for update to authenticated
  using ((auth.uid() = id))
  with check ((auth.uid() = id));
create policy "Enable read for own membership" on public.room_members for select to public
  using ((auth.uid() = user_id));
create policy "Users can delete own room membership" on public.room_members for delete to authenticated
  using (((auth.uid() = user_id) AND (NOT public.is_room_owner_with_others(room_id))));
create policy "Users can update their own room_members" on public.room_members for update to public
  using ((auth.uid() = user_id))
  with check ((auth.uid() = user_id));
create policy rm_insert on public.room_members for insert to public
  with check ((((user_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM public.chat_rooms r
  WHERE ((r.id = room_members.room_id) AND ((r.is_open = true) OR public.is_room_owner(r.id)))))) OR ((EXISTS ( SELECT 1
   FROM public.chat_rooms r
  WHERE ((r.id = room_members.room_id) AND (r.is_anonymous IS NOT TRUE)))) AND (public.is_room_owner(room_id) OR public.is_room_member(room_id)) AND (EXISTS ( SELECT 1
   FROM public.friendships f
  WHERE ((f.status = 'accepted'::text) AND (((f.user_id = auth.uid()) AND (f.friend_id = room_members.user_id)) OR ((f.friend_id = auth.uid()) AND (f.user_id = room_members.user_id)))))))));
create policy rm_select_room_members on public.room_members for select to public
  using ((public.is_room_member(room_id) AND (EXISTS ( SELECT 1
   FROM public.chat_rooms r
  WHERE ((r.id = room_members.room_id) AND (NOT r.is_anonymous))))));
create policy "Users can insert their own visits" on public.visits for insert to public
  with check ((auth.uid() = user_id));
create policy "Visits viewable unless travel log is private" on public.visits for select to public
  using (((auth.uid() = user_id) OR (EXISTS ( SELECT 1
   FROM public.profiles p
  WHERE ((p.id = visits.user_id) AND (p.is_private_log IS FALSE))))));

-- 표 권한 (운영 권한 배열 순서대로)
grant all on table public.anonymous_message_senders to anon;
grant all on table public.anonymous_message_senders to authenticated;
grant all on table public.anonymous_message_senders to service_role;
grant delete, truncate, references, trigger, maintain on table public.chat_rooms to anon;
grant delete, truncate, references, trigger, maintain on table public.chat_rooms to authenticated;
grant all on table public.chat_rooms to service_role;
grant select, truncate, references, trigger, maintain on table public.cities to anon;
grant select, truncate, references, trigger, maintain on table public.cities to authenticated;
grant all on table public.cities to service_role;
grant select, delete, truncate, references, trigger, maintain on table public.comments to anon;
grant select, delete, truncate, references, trigger, maintain on table public.comments to authenticated;
grant all on table public.comments to service_role;
grant select, update, delete, truncate, references, trigger, maintain on table public.direct_messages to anon;
grant select, update, delete, truncate, references, trigger, maintain on table public.direct_messages to authenticated;
grant all on table public.direct_messages to service_role;
grant all on table public.fcm_tokens to anon;
grant all on table public.fcm_tokens to authenticated;
grant all on table public.fcm_tokens to service_role;
grant select, delete, truncate, references, trigger, maintain on table public.friendships to anon;
grant select, delete, truncate, references, trigger, maintain on table public.friendships to authenticated;
grant all on table public.friendships to service_role;
grant all on table public.keep_alive to service_role;
grant select on table public.keep_alive to anon;
grant select, update, delete, truncate, references, trigger, maintain on table public.likes to anon;
grant select, update, delete, truncate, references, trigger, maintain on table public.likes to authenticated;
grant all on table public.likes to service_role;
grant select, update, delete, truncate, references, trigger, maintain on table public.messages to anon;
grant select, update, delete, truncate, references, trigger, maintain on table public.messages to authenticated;
grant all on table public.messages to service_role;
grant select, delete, truncate, references, trigger, maintain on table public.notifications to anon;
grant select, delete, truncate, references, trigger, maintain on table public.notifications to authenticated;
grant all on table public.notifications to service_role;
grant select, delete, truncate, references, trigger, maintain on table public.posts to anon;
grant select, delete, truncate, references, trigger, maintain on table public.posts to authenticated;
grant all on table public.posts to service_role;
grant select, delete, truncate, references, trigger, maintain on table public.profiles to anon;
grant select, delete, truncate, references, trigger, maintain on table public.profiles to authenticated;
grant all on table public.profiles to service_role;
grant delete, truncate, references, trigger, maintain on table public.room_members to anon;
grant delete, truncate, references, trigger, maintain on table public.room_members to authenticated;
grant all on table public.room_members to service_role;
grant all on table public.searchable_posts to anon;
grant all on table public.searchable_posts to authenticated;
grant all on table public.searchable_posts to service_role;
grant select, truncate, references, trigger, maintain on table public.visits to anon;
grant select, truncate, references, trigger, maintain on table public.visits to authenticated;
grant all on table public.visits to service_role;

-- 열 권한
grant select (id) on table public.chat_rooms to anon;
grant select (id) on table public.chat_rooms to authenticated;
grant insert (name), select (name), update (name) on table public.chat_rooms to authenticated;
grant select (name) on table public.chat_rooms to anon;
grant insert (created_by) on table public.chat_rooms to authenticated;
grant select (created_at) on table public.chat_rooms to anon;
grant select (created_at) on table public.chat_rooms to authenticated;
grant insert (description), select (description), update (description) on table public.chat_rooms to authenticated;
grant select (description) on table public.chat_rooms to anon;
grant insert (is_open), select (is_open), update (is_open) on table public.chat_rooms to authenticated;
grant select (is_open) on table public.chat_rooms to anon;
grant insert (tags), select (tags), update (tags) on table public.chat_rooms to authenticated;
grant select (tags) on table public.chat_rooms to anon;
grant insert (is_anonymous), select (is_anonymous) on table public.chat_rooms to authenticated;
grant select (is_anonymous) on table public.chat_rooms to anon;
grant insert (name) on table public.cities to authenticated;
grant insert (display_name) on table public.cities to authenticated;
grant insert (lat) on table public.cities to authenticated;
grant insert (lng) on table public.cities to authenticated;
grant insert (timezone) on table public.cities to authenticated;
grant insert (country_code) on table public.cities to authenticated;
grant insert (currency_code) on table public.cities to authenticated;
grant insert (priority) on table public.cities to authenticated;
grant insert (post_id) on table public.comments to authenticated;
grant insert (author_id) on table public.comments to authenticated;
grant insert (content) on table public.comments to authenticated;
grant insert (parent_id) on table public.comments to authenticated;
grant insert (sender_id) on table public.direct_messages to authenticated;
grant insert (receiver_id) on table public.direct_messages to authenticated;
grant insert (room_id) on table public.direct_messages to authenticated;
grant insert (content) on table public.direct_messages to authenticated;
grant insert (is_anonymous) on table public.direct_messages to authenticated;
grant insert (nickname) on table public.direct_messages to authenticated;
grant insert (user_id) on table public.friendships to authenticated;
grant insert (friend_id) on table public.friendships to authenticated;
grant update (status) on table public.friendships to authenticated;
grant update (pinged_at) on table public.keep_alive to anon;
grant insert (post_id) on table public.likes to authenticated;
grant insert (user_id) on table public.likes to authenticated;
grant insert (content) on table public.messages to authenticated;
grant insert (author_id) on table public.messages to authenticated;
grant insert (city_id) on table public.messages to authenticated;
grant update (is_read) on table public.notifications to authenticated;
grant insert (author_id) on table public.posts to authenticated;
grant insert (city_id) on table public.posts to authenticated;
grant insert (category) on table public.posts to authenticated;
grant insert (content) on table public.posts to authenticated;
grant insert (image_urls) on table public.posts to authenticated;
grant update (username) on table public.profiles to authenticated;
grant update (avatar_url) on table public.profiles to authenticated;
grant update (bio) on table public.profiles to authenticated;
grant update (updated_at) on table public.profiles to authenticated;
grant update (username_updated_at) on table public.profiles to authenticated;
grant update (country_code) on table public.profiles to authenticated;
grant update (is_stealth_mode) on table public.profiles to authenticated;
grant update (is_private_log) on table public.profiles to authenticated;
grant select (id) on table public.room_members to anon;
grant select (id) on table public.room_members to authenticated;
grant insert (room_id), select (room_id) on table public.room_members to authenticated;
grant select (room_id) on table public.room_members to anon;
grant insert (user_id), select (user_id) on table public.room_members to authenticated;
grant select (user_id) on table public.room_members to anon;
grant select (joined_at) on table public.room_members to anon;
grant select (joined_at) on table public.room_members to authenticated;
grant update (custom_name) on table public.room_members to authenticated;
grant select (created_at) on table public.room_members to anon;
grant select (created_at) on table public.room_members to authenticated;
grant insert (user_id) on table public.visits to authenticated;
grant insert (city_id) on table public.visits to authenticated;

-- 함수 권한
grant execute on function public.avatar_url_ok(text,uuid) to anon;
grant execute on function public.avatar_url_ok(text,uuid) to authenticated;
grant execute on function public.avatar_url_ok(text,uuid) to service_role;
revoke all on function public.award_xp_on_city() from public;
grant execute on function public.award_xp_on_city() to service_role;
revoke all on function public.award_xp_on_comment() from public;
grant execute on function public.award_xp_on_comment() to service_role;
revoke all on function public.award_xp_on_like() from public;
grant execute on function public.award_xp_on_like() to service_role;
revoke all on function public.award_xp_on_post() from public;
grant execute on function public.award_xp_on_post() to service_role;
revoke all on function public.block_system_prefix() from public;
grant execute on function public.block_system_prefix() to service_role;
grant execute on function public.can_see_group_message(uuid,timestamp with time zone) to anon;
grant execute on function public.can_see_group_message(uuid,timestamp with time zone) to authenticated;
grant execute on function public.can_see_group_message(uuid,timestamp with time zone) to service_role;
revoke all on function public.check_visit_city() from public;
grant execute on function public.check_visit_city() to service_role;
revoke all on function public.create_group_room(text,uuid[]) from public;
grant execute on function public.create_group_room(text,uuid[]) to authenticated;
grant execute on function public.create_group_room(text,uuid[]) to service_role;
revoke all on function public.delete_empty_room_on_exit() from public;
grant execute on function public.delete_empty_room_on_exit() to service_role;
revoke all on function public.delete_own_message(uuid) from public;
grant execute on function public.delete_own_message(uuid) to authenticated;
grant execute on function public.delete_own_message(uuid) to service_role;
revoke all on function public.delete_room(uuid) from public;
grant execute on function public.delete_room(uuid) to authenticated;
grant execute on function public.delete_room(uuid) to service_role;
revoke all on function public.delete_room_messages() from public;
grant execute on function public.delete_room_messages() to service_role;
revoke all on function public.enforce_rate_limit() from public;
grant execute on function public.enforce_rate_limit() to service_role;
revoke all on function public.enforce_username_cooldown() from public;
grant execute on function public.enforce_username_cooldown() to service_role;
revoke all on function public.guard_city_discovery() from public;
grant execute on function public.guard_city_discovery() to service_role;
revoke all on function public.handle_new_user() from public;
grant execute on function public.handle_new_user() to service_role;
revoke all on function public.handle_visit_xp_reward() from public;
grant execute on function public.handle_visit_xp_reward() to service_role;
revoke all on function public.hide_anonymous_sender() from public;
grant execute on function public.hide_anonymous_sender() to service_role;
grant execute on function public.is_room_member(uuid) to anon;
grant execute on function public.is_room_member(uuid) to authenticated;
grant execute on function public.is_room_member(uuid) to service_role;
revoke all on function public.is_room_owner(uuid) from public;
grant execute on function public.is_room_owner(uuid) to authenticated;
grant execute on function public.is_room_owner(uuid) to service_role;
revoke all on function public.is_room_owner_with_others(uuid) from public;
grant execute on function public.is_room_owner_with_others(uuid) to authenticated;
grant execute on function public.is_room_owner_with_others(uuid) to service_role;
revoke all on function public.my_room_custom_names() from public;
grant execute on function public.my_room_custom_names() to authenticated;
grant execute on function public.my_room_custom_names() to service_role;
revoke all on function public.my_room_owners() from public;
grant execute on function public.my_room_owners() to authenticated;
grant execute on function public.my_room_owners() to service_role;
revoke all on function public.notify_on_comment() from public;
grant execute on function public.notify_on_comment() to service_role;
revoke all on function public.notify_on_friend_request() from public;
grant execute on function public.notify_on_friend_request() to service_role;
revoke all on function public.notify_on_like() from public;
grant execute on function public.notify_on_like() to service_role;
grant execute on function public.post_media_urls_ok(text[],uuid) to anon;
grant execute on function public.post_media_urls_ok(text[],uuid) to authenticated;
grant execute on function public.post_media_urls_ok(text[],uuid) to service_role;
grant execute on function public.profiles_default_avatar() to anon;
grant execute on function public.profiles_default_avatar() to authenticated;
grant execute on function public.profiles_default_avatar() to service_role;
revoke all on function public.reclaim_xp_on_comment_delete() from public;
grant execute on function public.reclaim_xp_on_comment_delete() to service_role;
revoke all on function public.reclaim_xp_on_post_delete() from public;
grant execute on function public.reclaim_xp_on_post_delete() to service_role;
revoke all on function public.reclaim_xp_on_unlike() from public;
grant execute on function public.reclaim_xp_on_unlike() to service_role;
revoke all on function public.record_anonymous_sender() from public;
grant execute on function public.record_anonymous_sender() to service_role;
revoke all on function public.room_member_count(uuid) from public;
grant execute on function public.room_member_count(uuid) to authenticated;
grant execute on function public.room_member_count(uuid) to service_role;
revoke all on function public.set_room_is_anonymous() from public;
grant execute on function public.set_room_is_anonymous() to service_role;
revoke all on function public.transfer_room_owner(uuid,uuid) from public;
grant execute on function public.transfer_room_owner(uuid,uuid) to authenticated;
grant execute on function public.transfer_room_owner(uuid,uuid) to service_role;

grant usage on schema public to postgres;
grant usage on schema public to anon;
grant usage on schema public to authenticated;
grant usage on schema public to service_role;

-- Realtime
alter publication supabase_realtime add table only public.chat_rooms;
alter publication supabase_realtime add table only public.direct_messages;
alter publication supabase_realtime add table only public.friendships;
alter publication supabase_realtime add table only public.messages;
alter publication supabase_realtime add table only public.notifications;
alter publication supabase_realtime add table only public.room_members;

-- 기본 권한 (이 뒤에 만드는 표·함수에 적용되므로 마지막에)
alter default privileges for role postgres in schema public grant all on sequences to postgres;
alter default privileges for role postgres in schema public grant all on sequences to anon;
alter default privileges for role postgres in schema public grant all on sequences to authenticated;
alter default privileges for role postgres in schema public grant all on sequences to service_role;
alter default privileges for role postgres in schema public grant all on functions to postgres;
alter default privileges for role postgres in schema public grant all on functions to anon;
alter default privileges for role postgres in schema public grant all on functions to authenticated;
alter default privileges for role postgres in schema public grant all on functions to service_role;
alter default privileges for role postgres in schema public grant all on tables to postgres;
alter default privileges for role postgres in schema public grant all on tables to anon;
alter default privileges for role postgres in schema public grant all on tables to authenticated;
alter default privileges for role postgres in schema public grant all on tables to service_role;
alter default privileges for role supabase_admin in schema public grant all on sequences to postgres;
alter default privileges for role supabase_admin in schema public grant all on sequences to anon;
alter default privileges for role supabase_admin in schema public grant all on sequences to authenticated;
alter default privileges for role supabase_admin in schema public grant all on sequences to service_role;
alter default privileges for role supabase_admin in schema public grant all on functions to postgres;
alter default privileges for role supabase_admin in schema public grant all on functions to anon;
alter default privileges for role supabase_admin in schema public grant all on functions to authenticated;
alter default privileges for role supabase_admin in schema public grant all on functions to service_role;
alter default privileges for role supabase_admin in schema public grant all on tables to postgres;
alter default privileges for role supabase_admin in schema public grant all on tables to anon;
alter default privileges for role supabase_admin in schema public grant all on tables to authenticated;
alter default privileges for role supabase_admin in schema public grant all on tables to service_role;

-- 이 스냅숏에 이미 들어 있는 마이그레이션 (운영 기록 그대로)
insert into supabase_migrations.schema_migrations (version, name) values
  ('20260711025157', 'enable_rls_keep_alive'),
  ('20260711025313', 'keep_alive_anon_select_policy'),
  ('20260712004345', 'lock_down_xp_column_and_increment_rpc'),
  ('20260712004603', 'revoke_execute_on_xp_trigger_functions'),
  ('20261101090001', 'notifications_comment_id'),
  ('20261101090002', 'realtime_rooms_publication'),
  ('20261101090003', 'visits_respect_private_log'),
  ('20261101090004', 'friend_requests_pending_only'),
  ('20261101090005', 'xp_farming_guards'),
  ('20261101090006', 'storage_upload_limits'),
  ('20261101090007', 'profiles_created_at'),
  ('20261101090008', 'cleanup_dead_db_objects'),
  ('20261101090009', 'notifications_via_triggers'),
  ('20261101090010', 'anonymous_lounge_messages'),
  ('20261215100000', 'room_invite_friends_only_block_system_prefix'),
  ('20261215100100', 'rate_limit_and_length_limits'),
  ('20261215100200', 'storage_delete_policy_and_mime_types'),
  ('20261221214457', 'restrict_update_columns'),
  ('20261221223000', 'handle_new_user_unique_name'),
  ('20261221223100', 'comment_xp_reclaim_own_only'),
  ('20261221230000', 'restrict_insert_columns'),
  ('20261221233000', 'lounge_privacy'),
  ('20261222090000', 'room_owner_transfer_and_delete'),
  ('20261222090100', 'group_history_after_join'),
  ('20261222090200', 'delete_own_message_5min'),
  ('20261222100000', 'lounge_owner_privacy'),
  ('20261222100100', 'mention_trailing_punctuation'),
  ('20261222110000', 'qa_test_accounts'),
  ('20261222120000', 'db_hardening'),
  ('20261222130000', 'security_round2'),
  ('20261222131000', 'storage_url_only'),
  ('20261222132000', 'timestamp_defaults_now'),
  ('20261222132100', 'notifications_update_is_read_only');
