-- UPDATE 권한을 앱이 실제로 바꾸는 컬럼으로 좁힌다 (지금은 anon·authenticated가 네 테이블의 모든 컬럼을 UPDATE할 수 있음)
--  - friendships: 받은 요청의 status(수락)만 바꾸면 되는데 다른 컬럼도 바뀌어 친구 관계를 위조할 수 있었음
--  - room_members: 방 이름(custom_name)만 바꾸면 되는데 다른 컬럼도 바뀌었음
--  - posts·comments: 수정 기능이 없는데 created_at 등이 바뀌어 속도 제한·피드 정렬을 우회할 수 있었음
-- 앱의 UPDATE: useFriends.ts(status), useChatRooms.ts·CreateChatModal.tsx(custom_name). 이 테이블을 UPDATE하는 DB 함수는 없음(2026-12-21 확인)
--
-- 되돌리기:
--   grant update on public.friendships, public.room_members, public.posts, public.comments to anon, authenticated;

revoke update on public.friendships, public.room_members, public.posts, public.comments from anon, authenticated;
grant update (status) on public.friendships to authenticated;
grant update (custom_name) on public.room_members to authenticated;
