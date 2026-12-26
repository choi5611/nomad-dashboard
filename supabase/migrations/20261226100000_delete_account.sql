-- D-57: 탈퇴(계정 즉시 삭제). 화면이 사진·영상 파일을 Storage API로 먼저 지운 뒤 부른다 (Storage 파일은 DB에서 못 지움)
--   - 내가 방장인 방: 다른 멤버가 있으면 가장 오래 있던 멤버에게 넘김(그룹·라운지 같음), 없으면 방은 계정과 함께 지워짐
--   - 그룹방·라운지·도시 채팅에 남긴 내 메시지: 내용을 지우고 '삭제된 메시지입니다'로 남김(대화 흐름 유지, C11과 같은 모양). 보낸 사람 칸은 비움
--   - 1:1 대화는 친구 관계와 함께 목록에서 사라지므로 계정과 함께 지워짐(FK cascade)
--   - 내가 처음 등록한 도시는 남기고 등록자만 비움 (FK가 no action이라 비우지 않으면 계정 삭제가 막힘)
--   - 나머지(프로필·글·댓글·좋아요·방문·친구·알림·차단·푸시 토큰·로그인 기록)는 FK cascade. 신고 기록은 남음(신고자 칸만 비워짐)
--   - 탈퇴로 내 좋아요가 지워질 때 글쓴이 XP를 깎지 않음
--
-- 되돌리기 (이미 지운 계정은 돌아오지 않음):
--   drop function public.delete_my_account(text);
--   reclaim_xp_on_unlike를 아래 '누른 사람이 없으면' 줄을 뺀 이전 정의로 되돌림
--   delete from public.messages where author_id is null; alter table public.messages alter column author_id set not null;

-- 탈퇴한 사람의 도시 채팅 메시지는 보낸 사람이 비어 있음 (화면에서 '탈퇴한 사용자'). 새 메시지는 INSERT 정책(auth.uid() = author_id)이 그대로 막음
alter table public.messages alter column author_id drop not null;

create or replace function public.reclaim_xp_on_unlike()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_author uuid;
begin
  -- 누른 사람이 없으면 탈퇴로 지워지는 좋아요 (likes.user_id는 profiles FK라 평소 취소에서는 늘 있음)
  if not exists (select 1 from profiles where id = old.user_id) then
    return old;
  end if;
  select author_id into v_author from posts where id = old.post_id;
  if v_author is not null and v_author <> old.user_id then
    update profiles set xp = greatest(coalesce(xp, 0) - 2, 0) where id = v_author;
  end if;
  return old;
end $$;

-- 오류: not_authenticated / username_mismatch
-- 닉네임을 직접 입력해야 지움 (구글·깃허브 가입자는 비밀번호가 없어 비밀번호 재확인 대신)
create or replace function public.delete_my_account(p_username text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_room uuid;
  v_new_owner uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  perform 1 from profiles where id = v_uid and username = p_username for update;
  if not found then
    raise exception 'username_mismatch' using errcode = 'P0001';
  end if;

  -- 방 행과 넘겨받을 멤버 행을 잠가 동시에 나가거나 지워지지 않게 (transfer_room_owner와 같은 순서: 가장 오래 있던 멤버)
  for v_room in select id from chat_rooms where created_by = v_uid order by id for update loop
    select user_id into v_new_owner from room_members
      where room_id = v_room and user_id <> v_uid
      order by joined_at, id
      limit 1
      for share;
    if found then
      update chat_rooms set created_by = v_new_owner where id = v_room;
    end if;
  end loop;

  update direct_messages
    set sender_id = null, content = '삭제된 메시지입니다', deleted_at = coalesce(deleted_at, now())
    where room_id is not null
      and (sender_id = v_uid or id in (select message_id from anonymous_message_senders where sender_id = v_uid));
  update messages
    set author_id = null, content = '삭제된 메시지입니다', deleted_at = coalesce(deleted_at, now())
    where author_id = v_uid;

  update cities set discoverer_id = null where discoverer_id = v_uid;

  delete from auth.users where id = v_uid;
end $$;

-- public 스키마 기본 권한이 anon에도 실행을 주므로 직접 회수
revoke execute on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;
