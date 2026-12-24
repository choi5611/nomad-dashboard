-- 도배 제한 보강. 서비스 키(auth.uid() 없음)는 지금처럼 제한 없음
--   1. DM·그룹·라운지 메시지: 보내는 사람마다 1분에 30개 (라운지 익명 메시지도 실제 작성자로 셈)
--   2. 방 만들기: 라운지 하루 5개, 실명 그룹 하루 20개를 따로 셈 (예전엔 합쳐서 하루 5개)
--   3. 댓글 하나의 멘션 알림은 글에 나온 순서로 5명까지
--   4. 같은 사람이 같은 상대에게 보내는 친구 요청 알림은 24시간에 1번 (요청 자체는 막지 않음)
--   5. 속도 제한은 사람마다 한 요청씩 차례로 셈 (enforce_rate_limit 포함)
--
-- 되돌리기:
--   drop trigger trg_rl_direct_messages on public.direct_messages; drop trigger trg_rl_rooms on public.chat_rooms;
--   create trigger trg_rl_rooms before insert on public.chat_rooms for each row execute function public.enforce_rate_limit('created_by', '5', '1 day');
--   drop function public.enforce_dm_rate_limit(), public.enforce_room_rate_limit();
--   drop index public.direct_messages_sender_id_created_at_idx, public.anonymous_message_senders_sender_id_idx;
--   enforce_rate_limit·notify_on_comment·notify_on_friend_request는 20261222100100까지의 정의로 create or replace

-- 5. 기존 속도 제한: 세기 전에 (테이블, 사람)마다 잠금. 나머지는 그대로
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

  if v_n >= tg_argv[1]::int then
    raise exception 'rate_limited:%', tg_table_name using errcode = 'P0001';
  end if;
  return new;
end $$;

-- 1. DM·방 메시지 (익명 행은 sender_id가 비어 anonymous_message_senders로 셈)
create index direct_messages_sender_id_created_at_idx on public.direct_messages (sender_id, created_at);
create index anonymous_message_senders_sender_id_idx on public.anonymous_message_senders (sender_id);

create function public.enforce_dm_rate_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('rl:direct_messages'), hashtext(v_uid::text));
  if (select count(*) from public.direct_messages d
        where d.sender_id = v_uid and d.created_at > now() - interval '1 minute')
     + (select count(*) from public.anonymous_message_senders a join public.direct_messages d on d.id = a.message_id
        where a.sender_id = v_uid and d.created_at > now() - interval '1 minute') >= 30 then
    raise exception 'rate_limited:direct_messages' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger trg_rl_direct_messages before insert on public.direct_messages
  for each row execute function public.enforce_dm_rate_limit();

-- 2. 방: 라운지(익명 방)와 실명 그룹을 따로
create function public.enforce_room_rate_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  -- set_room_is_anonymous와 같은 판정 (이 트리거가 그보다 먼저 돎)
  v_lounge boolean := coalesce(new.is_anonymous, new.is_open, false);
  v_max int := case when v_lounge then 5 else 20 end;
begin
  if v_uid is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('rl:chat_rooms'), hashtext(v_uid::text));
  if (select count(*) from public.chat_rooms r
        where r.created_by = v_uid and r.is_anonymous = v_lounge and r.created_at > now() - interval '1 day') >= v_max then
    raise exception 'rate_limited:%', case when v_lounge then 'lounges' else 'group_rooms' end using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger trg_rl_rooms on public.chat_rooms;
create trigger trg_rl_rooms before insert on public.chat_rooms
  for each row execute function public.enforce_room_rate_limit();

revoke execute on function public.enforce_dm_rate_limit(), public.enforce_room_rate_limit() from public, anon, authenticated;

-- 3. 멘션 알림 5명까지 (나머지는 20261222100100 정의 그대로)
create or replace function public.notify_on_comment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_notified uuid[] := array[new.author_id];
  v_target uuid;
  v_mentions int := 0;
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
    join (
      select m[1] as username, min(i) as pos
      from regexp_matches(new.content, '(?<![A-Za-z0-9_])@([A-Za-z0-9_가-힣]+)', 'g') with ordinality as t(m, i)
      group by m[1]
    ) u on u.username = p.username
    order by u.pos
  loop
    exit when v_mentions >= 5;
    if not v_target = any(v_notified) then
      insert into notifications (receiver_id, sender_id, type, post_id, comment_id)
      values (v_target, new.author_id, 'mention', new.post_id, new.id);
      v_notified := v_notified || v_target;
      v_mentions := v_mentions + 1;
    end if;
  end loop;

  select author_id into v_target from posts where id = new.post_id;
  if v_target is not null and not v_target = any(v_notified) then
    insert into notifications (receiver_id, sender_id, type, post_id, comment_id)
    values (v_target, new.author_id, 'comment', new.post_id, new.id);
  end if;
  return new;
end $$;

-- 4. 친구 요청 알림 24시간에 1번 (받은 사람은 알림을 지울 수 없어 알림 기록으로 셈)
create or replace function public.notify_on_friend_request()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pending' and not exists (
    select 1 from notifications n
    where n.receiver_id = new.friend_id and n.sender_id = new.user_id and n.type = 'friend_request'
      and n.created_at > now() - interval '1 day'
  ) then
    insert into notifications (receiver_id, sender_id, type)
    values (new.friend_id, new.user_id, 'friend_request');
  end if;
  return new;
end $$;
