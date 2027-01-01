-- 탈퇴: 내 사진·영상 파일이 남아 있으면 거절 (7.11). 전에는 이 함수만 직접 부르면 계정은 지워지고 공개 파일은 주인 없이 남았음
--   화면은 전부터 파일을 먼저 지우고 부르므로 그대로 됨 (useDeleteAccount). 앱에 탈퇴 화면을 만들 때도 파일부터 지울 것
--   여기서 파일까지 지우지 않는 이유: storage.objects 행을 SQL로 지우는 것은 Supabase가 막고(protect_delete), 풀어도 실제 파일은 남음
--   나머지는 20261226100000 정의 그대로
-- shortcut: 탈퇴 직전 받은 로그인 토큰은 만료(최대 1시간)까지 올리기가 됨, 그런 파일이 보이면 올리기 정책에서 프로필이 있는지 확인
-- 되돌리기: delete_my_account를 20261226100000 정의로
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
  -- 로컬 e2e Supabase는 Storage를 꺼 둬서 표가 없음
  if to_regclass('storage.objects') is not null then
    if exists (select 1 from storage.objects o where o.bucket_id in ('avatars', 'post-images', 'post-videos') and starts_with(o.name, v_uid || '/')) then
      raise exception 'files_remain' using errcode = 'P0001';
    end if;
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
