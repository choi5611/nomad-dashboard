-- 새 계정은 도배 제한 숫자만 더 작게 (기능은 막지 않음). 새 계정 = 가입 후 3일(구글·깃허브), 그 밖(이메일 등)은 7일
--   글 하루 5개 (모두에게 있는 1시간 10개와 같이), DM·방 메시지 1분 10개(보통 30), 라운지 하루 1개(보통 5), 실명 그룹 하루 5개(보통 20)
--   댓글·도시 채팅은 그대로. 서비스 키(auth.uid() 없음)는 제한 없음
-- shortcut: 가입 기간만 봄, 활동·신고로 단계를 정하는 account_standing은 신고 기능 때 이 함수를 바꿈
--
-- 되돌리기:
--   drop trigger trg_new_account_posts on public.posts; drop function public.enforce_new_account_post_limit();
--   enforce_dm_rate_limit·enforce_room_rate_limit는 20261224110000 정의로 create or replace; drop function private.is_new_account(uuid);

-- 가입 시각이 없거나 계정을 못 찾으면 새 계정으로 봄
create function private.is_new_account(p_uid uuid) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((
    select u.created_at > now() - case when u.raw_app_meta_data ->> 'provider' in ('google', 'github')
                                       then interval '3 days' else interval '7 days' end
    from auth.users u where u.id = p_uid
  ), true)
$$;
revoke all on function private.is_new_account(uuid) from public, anon, authenticated;

-- 글: 새 계정만 하루 5개 (trg_rl_posts보다 먼저 돎)
create function public.enforce_new_account_post_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not private.is_new_account(v_uid) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('rl:posts'), hashtext(v_uid::text));
  if (select count(*) from public.posts p where p.author_id = v_uid and p.created_at > now() - interval '1 day') >= 5 then
    raise exception 'rate_limited:new_account_posts' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.enforce_new_account_post_limit() from public, anon, authenticated;

create trigger trg_new_account_posts before insert on public.posts
  for each row execute function public.enforce_new_account_post_limit();

-- DM·방 메시지: 새 계정 1분 10개 (나머지는 20261224110000 그대로)
create or replace function public.enforce_dm_rate_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_new boolean;
  v_max int;
begin
  if v_uid is null then
    return new;
  end if;
  v_new := private.is_new_account(v_uid);
  v_max := case when v_new then 10 else 30 end;
  perform pg_advisory_xact_lock(hashtext('rl:direct_messages'), hashtext(v_uid::text));
  if (select count(*) from public.direct_messages d
        where d.sender_id = v_uid and d.created_at > now() - interval '1 minute')
     + (select count(*) from public.anonymous_message_senders a join public.direct_messages d on d.id = a.message_id
        where a.sender_id = v_uid and d.created_at > now() - interval '1 minute') >= v_max then
    raise exception 'rate_limited:%', case when v_new then 'new_account_direct_messages' else 'direct_messages' end using errcode = 'P0001';
  end if;
  return new;
end $$;

-- 방: 새 계정 라운지 하루 1개·그룹 하루 5개 (나머지는 20261224110000 그대로)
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
        where r.created_by = v_uid and r.is_anonymous = v_lounge and r.created_at > now() - interval '1 day') >= v_max then
    raise exception 'rate_limited:%', case when v_new then 'new_account_' else '' end || case when v_lounge then 'lounges' else 'group_rooms' end
      using errcode = 'P0001';
  end if;
  return new;
end $$;
