-- 안 읽음 수를 서버에 (RT-06): 지금은 브라우저 메모리에만 있어 새로고침하면 0이 되고, 앱을 안 연 동안 온 메시지는 못 셈
--   읽은 시각은 private.chat_reads(본인만, API로 안 보임 — 남이 내 읽은 시각을 모르게)에 대화마다 하나
--   mark_chat_read: 그 대화를 지금까지 읽음 (방은 내가 멤버일 때, 1:1은 친구일 때만 적음, 아니면 아무것도 안 함)
--   my_unread_counts: 방은 읽은 시각·들어온 시각 중 늦은 쪽 뒤 남의 메시지, 1:1은 친구가 보낸 것만. 지운 메시지 빼고, 99에서 멈춤
--   기존 1:1 대화·들어가 있는 방은 이 마이그레이션 시각까지 읽은 것으로 채움 (옛 메시지가 한꺼번에 안 읽음으로 뜨지 않게). 도시 채팅은 그대로 메모리
--   세는 쿼리용 색인 2개 (방 메시지·받은 1:1, 대화 기록을 불러올 때도 씀)
--
-- 되돌리기: drop function public.my_unread_counts(), public.mark_chat_read(text, uuid); drop table private.chat_reads;
--   drop index public.direct_messages_room_id_created_at_idx, public.direct_messages_receiver_id_created_at_idx;

create table private.chat_reads (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('dm', 'room')),
  target_id uuid not null, -- 1:1은 상대 id, 방은 방 id
  last_read_at timestamptz not null default now(),
  primary key (user_id, kind, target_id)
);

insert into private.chat_reads (user_id, kind, target_id)
  select distinct d.receiver_id, 'dm', d.sender_id from public.direct_messages d
  join auth.users u on u.id = d.receiver_id
  where d.room_id is null and d.receiver_id is not null and d.sender_id is not null
  union
  select m.user_id, 'room', m.room_id from public.room_members m join auth.users u on u.id = m.user_id;

create index direct_messages_room_id_created_at_idx on public.direct_messages (room_id, created_at) where room_id is not null;
create index direct_messages_receiver_id_created_at_idx on public.direct_messages (receiver_id, created_at) where room_id is null;

create function public.mark_chat_read(p_kind text, p_id uuid) returns void
language sql security definer set search_path = '' as $$
  insert into private.chat_reads (user_id, kind, target_id, last_read_at)
  select auth.uid(), p_kind, p_id, now()
  where case p_kind
    when 'room' then exists (select 1 from public.room_members m where m.room_id = p_id and m.user_id = auth.uid())
    when 'dm' then exists (select 1 from public.friendships f where f.status = 'accepted'
                             and ((f.user_id = auth.uid() and f.friend_id = p_id) or (f.friend_id = auth.uid() and f.user_id = p_id)))
    else false
  end
  on conflict (user_id, kind, target_id) do update set last_read_at = excluded.last_read_at
$$;

create function public.my_unread_counts() returns table (kind text, id uuid, n int)
language sql stable security definer set search_path = '' as $$
  select 'room', m.room_id, least(count(d.id), 99)::int
  from public.room_members m
  join public.direct_messages d on d.room_id = m.room_id
  left join private.chat_reads r on r.user_id = m.user_id and r.kind = 'room' and r.target_id = m.room_id
  where m.user_id = auth.uid()
    -- 나갔다 다시 들어오면 옛 읽음 기록이 들어온 시각보다 앞서므로 둘 중 늦은 쪽 (greatest는 null을 무시)
    and d.created_at > greatest(r.last_read_at, m.joined_at)
    and d.deleted_at is null
    and d.sender_id is distinct from m.user_id
    and not exists (select 1 from public.anonymous_message_senders a where a.message_id = d.id and a.sender_id = m.user_id)
  group by m.room_id
  union all
  select 'dm', d.sender_id, least(count(*), 99)::int
  from public.direct_messages d
  left join private.chat_reads r on r.user_id = d.receiver_id and r.kind = 'dm' and r.target_id = d.sender_id
  where d.receiver_id = auth.uid() and d.room_id is null and d.deleted_at is null
    and d.created_at > coalesce(r.last_read_at, '-infinity')
    and exists (select 1 from public.friendships f where f.status = 'accepted'
                  and ((f.user_id = d.receiver_id and f.friend_id = d.sender_id) or (f.friend_id = d.receiver_id and f.user_id = d.sender_id)))
  group by d.sender_id
$$;

revoke execute on function public.mark_chat_read(text, uuid), public.my_unread_counts() from public, anon;
grant execute on function public.mark_chat_read(text, uuid), public.my_unread_counts() to authenticated;
