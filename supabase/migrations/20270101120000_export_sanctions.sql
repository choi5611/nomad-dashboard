-- 내 데이터 내보내기에 빠져 있던 세 가지: 이용 정지 기록, 대화를 마지막으로 읽은 시각, 접속 국가를 마지막으로 확인한 시각 (처리방침의 처리 항목과 맞춤)
--   정지 기록에서 처리한 운영자(created_by)와 신고 번호(report_id)는 뺌: 누가 신고했는지 짐작할 단서
--   VPN 확인(private.vpn_check_queue)은 일부러 안 넣음: 신고당한 사실이 드러남
--   내가 한 신고에서 처리한 운영자 id(resolved_by)도 뺌
--   나머지는 20270101010000 정의 그대로
-- 되돌리기: export_my_data를 20270101010000 정의로
CREATE OR REPLACE FUNCTION public.export_my_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'reports', (select coalesce(jsonb_agg(to_jsonb(x) - 'snapshot' - 'target_user_id' - 'resolved_by' order by x.created_at), '[]') from public.reports x where x.reporter_id = v_uid),
    'notifications', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.notifications x where x.receiver_id = v_uid),
    'city_suggestions', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.city_suggestions x where x.user_id = v_uid),
    'suspensions', (select coalesce(jsonb_agg(jsonb_build_object('reason', x.reason, 'created_at', x.created_at, 'ends_at', x.ends_at, 'lifted_at', x.lifted_at)
                           order by x.created_at), '[]') from public.account_sanctions x where x.user_id = v_uid),
    'chat_reads', (select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'target_id', x.target_id, 'last_read_at', x.last_read_at) order by x.last_read_at), '[]')
                   from private.chat_reads x where x.user_id = v_uid),
    'country_checked_at', (select x.looked_up_at from private.country_lookups x where x.user_id = v_uid),
    'discovered_cities', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'created_at', x.created_at) order by x.created_at), '[]')
                          from public.cities x where x.discoverer_id = v_uid)
  );
end $function$;
