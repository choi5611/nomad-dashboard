-- 내 데이터 내보내기 (D-57): 로그인한 사람의 데이터를 JSON 하나로 (설정의 '내 데이터 내보내기')
--   내가 쓴 것(글·댓글·좋아요·방문·도시 채팅·보낸 메시지·익명 라운지 메시지·만든 방·차단·신고)과 계정·프로필·친구·방 참여·알림
--   1:1 대화는 받은 메시지도 넣음(탈퇴하면 양쪽에서 사라지므로). 그룹방·라운지의 남의 메시지는 넣지 않음
--   신고는 남의 메시지 사본(snapshot)과 작성자(target_user_id, 익명 라운지면 실제 보낸 사람)를 빼고, 푸시 토큰(fcm_tokens)은 넣지 않음. 사진·영상은 글·프로필에 있는 주소로
--   shortcut: 한 번에 다 만들어 보냄, 한 사람 데이터가 수만 줄이 되면 나눠 받기로
--
-- 되돌리기: drop function public.export_my_data();

create function public.export_my_data()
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
    'blocks', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.user_blocks x where x.blocker_id = v_uid),
    'reports', (select coalesce(jsonb_agg(to_jsonb(x) - 'snapshot' - 'target_user_id' order by x.created_at), '[]') from public.reports x where x.reporter_id = v_uid),
    'notifications', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.notifications x where x.receiver_id = v_uid),
    'discovered_cities', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'created_at', x.created_at) order by x.created_at), '[]')
                          from public.cities x where x.discoverer_id = v_uid)
  );
end $$;

revoke execute on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;
