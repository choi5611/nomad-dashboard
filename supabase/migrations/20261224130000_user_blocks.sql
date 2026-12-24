-- 차단과 친구에게만 1:1 DM
--   1. user_blocks: 내가 차단한 사람. 본인 행만 읽기·추가·삭제(해제). 어느 한쪽 계정이 지워지면 같이 지워짐
--   2. 차단하면 둘 사이의 친구 관계·대기 중인 요청을 지움 (상대에게 알림 없음, 해제해도 돌아오지 않음)
--   3. 어느 한쪽이 차단한 사이: 친구 요청·수락, 상대 글에 댓글·좋아요 불가 (다른 권한 실패와 같은 RLS 오류)
--   4. 1:1 DM은 수락된 친구이고 차단이 없을 때만. 이미 주고받은 대화는 그대로 읽힘. 방 메시지(그룹·라운지)는 그대로
--   5. 차단한 사이에는 알림(멘션·답글·댓글·좋아요·친구 요청)을 만들지 않음
--   글·댓글 숨기기, 그룹방·도시 채팅 접기는 차단한 사람의 화면에서 함
--   서비스 키(RLS 없음)는 3·4를 거치지 않음
--
-- 되돌리기:
--   정책 dm_insert, "Users can send friend requests", fr_update_recipient, "Comments Auth Insert", "Likes Auth Insert"를 이 파일 전 정의로 alter policy
--   drop trigger trg_skip_blocked_notification on public.notifications; drop table public.user_blocks;
--   drop function private.skip_blocked_notification(), private.on_block(), private.is_blocked_between(uuid, uuid);

create table public.user_blocks (
  blocker_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_not_self check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_id_idx on public.user_blocks (blocked_id, blocker_id);
alter table public.user_blocks enable row level security;
create policy user_blocks_select on public.user_blocks for select to authenticated using (blocker_id = (select auth.uid()));
create policy user_blocks_insert on public.user_blocks for insert to authenticated with check (blocker_id = (select auth.uid()));
create policy user_blocks_delete on public.user_blocks for delete to authenticated using (blocker_id = (select auth.uid()));
revoke all on public.user_blocks from anon, authenticated;
grant select, delete on public.user_blocks to authenticated;
grant insert (blocked_id) on public.user_blocks to authenticated;

-- 둘 중 한쪽이라도 차단했는지. 정책 안에서만 쓰도록 실행 권한만 주고 private 스키마 사용 권한은 없음 (직접 호출·API 불가)
create function private.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_blocks
                 where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a))
$$;
revoke all on function private.is_blocked_between(uuid, uuid) from public, anon;
grant execute on function private.is_blocked_between(uuid, uuid) to authenticated;

-- 2. 차단하면 친구 관계 정리
create function private.on_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.friendships f
   where (f.user_id = new.blocker_id and f.friend_id = new.blocked_id)
      or (f.user_id = new.blocked_id and f.friend_id = new.blocker_id);
  return null;
end $$;
create trigger trg_on_block after insert on public.user_blocks
  for each row execute function private.on_block();

-- 5. 차단한 사이의 알림은 만들지 않음 (알림은 notify_* 트리거만 넣음)
create function private.skip_blocked_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_blocked_between(new.receiver_id, new.sender_id) then
    return null;
  end if;
  return new;
end $$;
create trigger trg_skip_blocked_notification before insert on public.notifications
  for each row execute function private.skip_blocked_notification();
revoke all on function private.on_block(), private.skip_blocked_notification() from public;

-- 3. 친구 요청·수락
alter policy "Users can send friend requests" on public.friendships
  with check ((auth.uid() = user_id) and (friend_id <> user_id) and (status = 'pending'::text)
              and not private.is_blocked_between(user_id, friend_id));
alter policy fr_update_recipient on public.friendships
  with check ((auth.uid() = friend_id) and not private.is_blocked_between(user_id, friend_id));

-- 3. 글 작성자와 차단한 사이면 댓글·좋아요 불가
alter policy "Comments Auth Insert" on public.comments
  with check ((auth.uid() = author_id)
              and not private.is_blocked_between(author_id, (select p.author_id from public.posts p where p.id = comments.post_id)));
alter policy "Likes Auth Insert" on public.likes
  with check ((auth.uid() = user_id)
              and not private.is_blocked_between(user_id, (select p.author_id from public.posts p where p.id = likes.post_id)));

-- 4. 1:1 DM은 수락된 친구에게만 (방 메시지는 그대로)
alter policy dm_insert on public.direct_messages
  with check (((auth.uid() = sender_id) and (
                 ((receiver_id is not null) and (room_id is null)
                  and exists (select 1 from public.friendships f
                              where f.status = 'accepted'
                                and ((f.user_id = auth.uid() and f.friend_id = direct_messages.receiver_id)
                                  or (f.user_id = direct_messages.receiver_id and f.friend_id = auth.uid())))
                  and not private.is_blocked_between(auth.uid(), receiver_id))
                 or ((room_id is not null) and is_room_member(room_id))))
              or (is_anonymous and (sender_id is null) and (room_id is not null) and is_room_member(room_id)));
