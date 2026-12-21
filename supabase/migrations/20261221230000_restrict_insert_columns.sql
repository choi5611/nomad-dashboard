-- INSERT 권한을 앱이 실제로 넣는 컬럼으로 좁힌다 (지금은 anon·authenticated가 id·created_at 같은 서버 기본값 컬럼까지 직접 넣을 수 있어 속도 제한·목록 정렬이 클라이언트 값에 좌우됨)
-- 앱의 INSERT: useCityChat.ts(messages), useMessages.ts(direct_messages), CreateChatModal.tsx·useFriends.ts(chat_rooms·room_members), OpenChatRoomList.tsx·InviteFriendsModal.tsx(room_members, upsert는 DO NOTHING이라 INSERT만 필요),
--   WritePostForm.tsx(posts), useCommentSubmit.ts(comments), usePostLike.ts(likes), UserProfileModal.tsx(friendships), DashboardOverlay.tsx(visits), useStore.ts(cities)
-- chat_rooms UPDATE는 CreateChatModal.tsx 편집이 바꾸는 name·description·is_open·tags만. notifications·profiles는 SECURITY DEFINER 트리거·함수만 넣으므로 회수만(2026-12-21 확인)
-- 앱이 새 컬럼을 넣게 되면 여기 목록에 grant를 추가해야 함
--
-- 되돌리기:
--   grant insert on public.messages, public.direct_messages, public.chat_rooms, public.room_members, public.posts, public.comments,
--     public.likes, public.friendships, public.visits, public.cities, public.notifications, public.profiles to anon, authenticated;
--   grant update on public.chat_rooms to anon, authenticated;

revoke insert on public.messages, public.direct_messages, public.chat_rooms, public.room_members, public.posts, public.comments,
  public.likes, public.friendships, public.visits, public.cities, public.notifications, public.profiles from anon, authenticated;
revoke update on public.chat_rooms from anon, authenticated;

grant insert (content, author_id, city_id) on public.messages to authenticated;
grant insert (sender_id, receiver_id, room_id, content, is_anonymous, nickname) on public.direct_messages to authenticated;
grant insert (name, description, is_open, tags, created_by) on public.chat_rooms to authenticated;
grant update (name, description, is_open, tags) on public.chat_rooms to authenticated;
grant insert (room_id, user_id) on public.room_members to authenticated;
grant insert (author_id, city_id, category, content, image_urls) on public.posts to authenticated;
grant insert (post_id, author_id, content, parent_id) on public.comments to authenticated;
grant insert (post_id, user_id) on public.likes to authenticated;
grant insert (user_id, friend_id) on public.friendships to authenticated;
grant insert (user_id, city_id) on public.visits to authenticated;
grant insert (name, display_name, lat, lng, country_code, timezone, currency_code, priority) on public.cities to authenticated;
