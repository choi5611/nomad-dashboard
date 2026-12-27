-- 도배 제한이 지운 방·글·댓글도 셈 (D-06). 지금까지는 남아 있는 행만 세서, 만들고 지우기를 되풀이하면 한도를 넘었음
--   방은 방장을 넘겨도 만든 사람 수에서 빠졌음 → 넘길 때도 기록
--   기록은 만든 시각이 하루 안인 것만(가장 긴 창이 하루) 두고, 새로 기록할 때 하루 지난 것은 지움. 탈퇴하면 지움
--   메시지(도시 채팅·1:1·방)는 지워도 행이 남아(deleted_at) 그대로. 방을 지우면 그 방 메시지는 1분 창에서 빠지지만 방 한도가 막음
--
-- 되돌리기:
--   drop trigger trg_rl_gone_posts on public.posts; drop trigger trg_rl_gone_comments on public.comments;
--   drop trigger trg_rl_gone_rooms on public.chat_rooms; drop trigger trg_rl_gone_room_owner on public.chat_rooms;
--   enforce_rate_limit는 20261224110000, enforce_new_account_post_limit·enforce_room_rate_limit는 20261224120000 정의로 create or replace;
--   drop function private.remember_rate_limited_row(), private.gone_count(uuid, text, interval, boolean); drop table private.rate_limit_gone;

create table private.rate_limit_gone (
  kind text not null,       -- 테이블 이름
  user_id uuid not null references auth.users (id) on delete cascade, -- 만든 사람 (지울 때·방장을 넘길 때의 값)
  is_anonymous boolean,     -- 방만: 라운지인지
  created_at timestamptz not null
);
create index rate_limit_gone_user_kind_created_at_idx on private.rate_limit_gone (user_id, kind, created_at);

create function private.remember_rate_limited_row()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (to_jsonb(old) ->> tg_argv[0])::uuid;
begin
  -- 탈퇴로 지워지는 행은 건너뜀 (그 계정은 이미 없어 기록할 수 없음)
  if v_uid is not null and old.created_at > now() - interval '1 day'
     and exists (select 1 from auth.users u where u.id = v_uid) then
    delete from private.rate_limit_gone where created_at <= now() - interval '1 day';
    insert into private.rate_limit_gone (kind, user_id, is_anonymous, created_at)
      values (tg_table_name, v_uid, (to_jsonb(old) ->> 'is_anonymous')::boolean, old.created_at);
  end if;
  return null;
end $$;

create function private.gone_count(p_uid uuid, p_kind text, p_window interval, p_anonymous boolean default null)
returns int language sql stable set search_path = '' as $$
  select count(*)::int from private.rate_limit_gone g
  where g.user_id = p_uid and g.kind = p_kind and g.created_at > now() - p_window
    and (p_anonymous is null or g.is_anonymous = p_anonymous)
$$;

revoke all on function private.remember_rate_limited_row(), private.gone_count(uuid, text, interval, boolean) from public, anon, authenticated;

create trigger trg_rl_gone_posts after delete on public.posts
  for each row execute function private.remember_rate_limited_row('author_id');
create trigger trg_rl_gone_comments after delete on public.comments
  for each row execute function private.remember_rate_limited_row('author_id');
create trigger trg_rl_gone_rooms after delete on public.chat_rooms
  for each row execute function private.remember_rate_limited_row('created_by');
create trigger trg_rl_gone_room_owner after update of created_by on public.chat_rooms
  for each row when (old.created_by is distinct from new.created_by)
  execute function private.remember_rate_limited_row('created_by');

-- 글·댓글·도시 채팅 (나머지는 20261224110000 그대로)
create or replace function public.enforce_rate_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_n int;
begin
  if auth.uid() is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('rl:' || tg_table_name), hashtext(auth.uid()::text));

  execute format(
    'select count(*) from public.%I where %I = $1 and created_at > now() - $2::interval',
    tg_table_name, tg_argv[0]
  ) into v_n using auth.uid(), tg_argv[2];

  if v_n + private.gone_count(auth.uid(), tg_table_name, tg_argv[2]::interval) >= tg_argv[1]::int then
    raise exception 'rate_limited:%', tg_table_name using errcode = 'P0001';
  end if;
  return new;
end $$;

-- 새 계정 글 (나머지는 20261224120000 그대로)
create or replace function public.enforce_new_account_post_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not private.is_new_account(v_uid) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('rl:posts'), hashtext(v_uid::text));
  if (select count(*) from public.posts p where p.author_id = v_uid and p.created_at > now() - interval '1 day')
     + private.gone_count(v_uid, 'posts', interval '1 day') >= 5 then
    raise exception 'rate_limited:new_account_posts' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- 방 (나머지는 20261224120000 그대로)
create or replace function public.enforce_room_rate_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  -- set_room_is_anonymous와 같은 판정 (이 트리거가 그보다 먼저 돎)
  v_lounge boolean := coalesce(new.is_anonymous, new.is_open, false);
  v_new boolean;
  v_max int;
begin
  if v_uid is null then
    return new;
  end if;
  v_new := private.is_new_account(v_uid);
  v_max := case when v_lounge then (case when v_new then 1 else 5 end) else (case when v_new then 5 else 20 end) end;
  perform pg_advisory_xact_lock(hashtext('rl:chat_rooms'), hashtext(v_uid::text));
  if (select count(*) from public.chat_rooms r
        where r.created_by = v_uid and r.is_anonymous = v_lounge and r.created_at > now() - interval '1 day')
     + private.gone_count(v_uid, 'chat_rooms', interval '1 day', v_lounge) >= v_max then
    raise exception 'rate_limited:%', case when v_new then 'new_account_' else '' end || case when v_lounge then 'lounges' else 'group_rooms' end
      using errcode = 'P0001';
  end if;
  return new;
end $$;
