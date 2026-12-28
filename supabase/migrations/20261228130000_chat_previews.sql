-- 카카오톡식 대화 목록 (todo2 D-03 ②~④, todo.md C12·C13): 대화마다 마지막 메시지·시각, 친구를 끊어도 1:1 대화가 목록에 남음
--   my_chat_previews(): 내가 들어가 있는 방과 1:1 상대마다 "내가 읽을 수 있는" 마지막 메시지 하나
--     호출한 사람 권한(security invoker)으로 읽어 direct_messages 읽기 정책이 범위를 정한다 — 그룹은 들어온 뒤(K-05), 라운지는 D-07 범위.
--     방 테이블에 마지막 메시지를 따로 적지 않는 이유: 새 멤버에게 들어오기 전 대화가 미리보기로 새지 않게 (D-03 주의 (나))
--     1:1은 친구가 아니어도(끊음) 남고, 내가 차단한 사람·숨긴 대화(그 뒤 새 메시지가 오기 전까지)·탈퇴한 사람은 뺀다
--     지운 메시지는 내용 대신 deleted = true (화면이 고른 언어의 '삭제된 메시지'로)
--   hide_chat(p_partner): 1:1 대화를 지금까지 숨김. 숨긴 기록은 본인만 읽음(hidden_chats, 쓰기는 이 함수로만)
-- shortcut: 1:1 미리보기는 내 1:1 메시지를 모두 훑어 상대마다 마지막 하나를 고름, 한 사람의 1:1이 수만 개가 되면 대화마다 마지막 메시지 표를 둔다
--   export_my_data: 내가 숨긴 1:1 상대(hidden_chats)도 내보냄 (나머지는 20261228100000 정의 그대로)
-- 되돌리기: export_my_data를 20261228100000 정의로, drop function public.my_chat_previews(), public.hide_chat(uuid); drop table public.hidden_chats;

create table public.hidden_chats (
  user_id uuid not null references auth.users (id) on delete cascade,
  partner_id uuid not null references auth.users (id) on delete cascade,
  hidden_at timestamptz not null default now(),
  primary key (user_id, partner_id)
);
create index hidden_chats_partner_id_idx on public.hidden_chats (partner_id);
alter table public.hidden_chats enable row level security;
revoke all on public.hidden_chats from public, anon, authenticated;
grant select on public.hidden_chats to authenticated;
create policy hidden_chats_select on public.hidden_chats for select to authenticated using (user_id = (select auth.uid()));

create function public.hide_chat(p_partner uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.hidden_chats (user_id, partner_id)
  select auth.uid(), p_partner where auth.uid() is not null and p_partner is distinct from auth.uid()
  on conflict (user_id, partner_id) do update set hidden_at = now()
$$;

create function public.my_chat_previews()
returns table (kind text, id uuid, msg_id uuid, last_at timestamptz, content text, deleted boolean, sender_id uuid, username text, avatar_url text)
language sql stable security invoker set search_path = '' as $$
  select 'room', m.room_id, d.id, d.created_at, case when d.deleted_at is null then d.content end, d.deleted_at is not null, d.sender_id, null, null
  from public.room_members m
  cross join lateral (
    select x.id, x.created_at, x.content, x.deleted_at, x.sender_id from public.direct_messages x
    where x.room_id = m.room_id
      -- 읽기 정책이 보여 줄 수 있는 범위(들어오기 1시간 전부터, 라운지 방장은 전부)로 먼저 좁힘: 들어온 뒤 조용한 큰 방의 기록을 끝까지 훑지 않게
      and (x.created_at >= m.joined_at - interval '1 hour' or public.is_room_owner(m.room_id))
    order by x.created_at desc limit 1
  ) d
  where m.user_id = (select auth.uid())
  union all
  select 'dm', c.partner, c.id, c.created_at, case when c.deleted_at is null then c.content end, c.deleted_at is not null, c.sender_id, p.username, p.avatar_url
  from (
    select distinct on (y.partner) y.* from (
      select case when x.sender_id = (select auth.uid()) then x.receiver_id else x.sender_id end as partner,
             x.id, x.created_at, x.content, x.deleted_at, x.sender_id
      from public.direct_messages x
      where x.room_id is null and (x.sender_id = (select auth.uid()) or x.receiver_id = (select auth.uid()))
    ) y
    order by y.partner, y.created_at desc
  ) c
  join public.profiles p on p.id = c.partner
  where not exists (select 1 from public.user_blocks b where b.blocker_id = (select auth.uid()) and b.blocked_id = c.partner)
    and not exists (select 1 from public.hidden_chats h where h.user_id = (select auth.uid()) and h.partner_id = c.partner and h.hidden_at >= c.created_at)
$$;

revoke execute on function public.my_chat_previews(), public.hide_chat(uuid) from public, anon;
grant execute on function public.my_chat_previews(), public.hide_chat(uuid) to authenticated;

-- 내 데이터 내보내기에 숨긴 대화 (20261228100000 정의 + hidden_chats)
create or replace function public.export_my_data()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'exported_at', now(),
    'account', (select jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at, 'provider', u.raw_app_meta_data ->> 'provider')
                from auth.users u where u.id = v_uid),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = v_uid),
    'posts', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.posts x where x.author_id = v_uid),
    'comments', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.comments x where x.author_id = v_uid),
    'likes', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.likes x where x.user_id = v_uid),
    'visits', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.visits x where x.user_id = v_uid),
    'friendships', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.friendships x
                    where v_uid in (x.user_id, x.friend_id)),
    'city_messages', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.messages x where x.author_id = v_uid),
    'direct_messages', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.direct_messages x
                        where x.sender_id = v_uid or (x.room_id is null and x.receiver_id = v_uid)
                           or x.id in (select a.message_id from public.anonymous_message_senders a where a.sender_id = v_uid)),
    'rooms_created', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.chat_rooms x where x.created_by = v_uid),
    'room_memberships', (select coalesce(jsonb_agg(to_jsonb(x) order by x.joined_at), '[]') from public.room_members x where x.user_id = v_uid),
    'lounge_nicknames', (select coalesce(jsonb_agg(jsonb_build_object('room_id', x.room_id, 'nickname', private.lounge_nickname_text(x.adj, x.noun, x.n),
                           'created_at', x.created_at) order by x.created_at), '[]') from private.lounge_nicknames x where x.user_id = v_uid),
    'hidden_chats', (select coalesce(jsonb_agg(jsonb_build_object('partner_id', x.partner_id, 'hidden_at', x.hidden_at) order by x.hidden_at), '[]')
                     from public.hidden_chats x where x.user_id = v_uid),
    'blocks', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.user_blocks x where x.blocker_id = v_uid),
    'reports', (select coalesce(jsonb_agg(to_jsonb(x) - 'snapshot' - 'target_user_id' order by x.created_at), '[]') from public.reports x where x.reporter_id = v_uid),
    'notifications', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.notifications x where x.receiver_id = v_uid),
    'discovered_cities', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'created_at', x.created_at) order by x.created_at), '[]')
                          from public.cities x where x.discoverer_id = v_uid)
  );
end $$;
