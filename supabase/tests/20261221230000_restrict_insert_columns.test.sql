-- 20261221230000_restrict_insert_columns: INSERT는 앱이 넣는 컬럼만, 서버 기본값 컬럼(id·created_at 등)은 클라이언트가 못 정함
--   notifications·profiles 직접 INSERT 없음, chat_rooms UPDATE는 name·description·tags·is_open만
-- 앱의 INSERT 모양은 src/의 insert·upsert 호출 그대로 (파일명은 각 줄 주석)
begin;

-- 준비 (postgres)
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
insert into friendships (user_id, friend_id, status) values (tests.id('alice'), tests.id('bob'), 'accepted');
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5, 127, 'Asia/Seoul', 'KR', 'KRW');
update profiles set country_code = 'KR' where id = tests.id('alice'); -- 방문 인증은 서버가 정한 나라의 도시만 (20261223100000)
insert into chat_rooms (id, name, created_by, is_open, is_anonymous) values (tests.id('group'), '그룹', tests.id('alice'), false, false);
insert into room_members (room_id, user_id) values (tests.id('group'), tests.id('alice'));
insert into chat_rooms (id, name, created_by, is_open, is_anonymous) values (tests.id('lounge'), '라운지', tests.id('bob'), true, true);
insert into posts (id, author_id, city_id, category, content) values (tests.id('post'), tests.id('bob'), 'seoul', 'free', 'bob 글');

-- 앱이 넣는 모양은 모두 성공
select tests.login(tests.id('alice'));
-- useCityChat.ts (.select().single())
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('도시 채팅', tests.id('alice'), 'seoul') returning *$$, 1);
-- useMessages.ts: DM / 방 메시지
select tests.expect_rows($$insert into direct_messages (sender_id, content, is_anonymous, nickname, receiver_id) values (tests.id('alice'), 'DM', false, null, tests.id('bob'))$$, 1);
select tests.expect_rows($$insert into direct_messages (sender_id, content, is_anonymous, nickname, room_id) values (tests.id('alice'), '그룹 메시지', false, null, tests.id('group'))$$, 1);
-- CreateChatModal.tsx (.select().single()) / useFriends.ts 그룹 만들기
select tests.expect_rows($$insert into chat_rooms (name, description, tags, is_open, is_anonymous, created_by) values ('새 라운지', '설명', '{여행}', true, true, tests.id('alice')) returning id, name, is_anonymous$$, 1);
select tests.expect_rows($$insert into chat_rooms (name, created_by) values ('새 그룹', tests.id('alice')) returning id$$, 1);
-- OpenChatRoomList.tsx 입장 / InviteFriendsModal.tsx 초대 (upsert ignoreDuplicates = ON CONFLICT DO NOTHING, 이미 멤버인 alice는 건너뜀)
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.id('lounge'), tests.id('alice'))$$, 1);
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.id('group'), tests.id('alice')), (tests.id('group'), tests.id('bob')) on conflict (room_id, user_id) do nothing$$, 1);
-- WritePostForm.tsx
select tests.expect_rows($$insert into posts (author_id, city_id, category, content, image_urls) values (tests.id('alice'), 'seoul', 'free', '내 글', array['https://yoqfswdtfhnrdktgndvk.supabase.co/storage/v1/object/public/post-images/' || tests.id('alice') || '/a.webp'])$$, 1);
-- useCommentSubmit.ts: 댓글 / 답글
select tests.expect_rows($$insert into comments (post_id, author_id, content, parent_id) values (tests.id('post'), tests.id('alice'), '댓글', null)$$, 1);
select tests.expect_rows($$insert into comments (post_id, author_id, content, parent_id) select tests.id('post'), tests.id('alice'), '답글', id from comments where content = '댓글'$$, 1);
-- usePostLike.ts
select tests.expect_rows($$insert into likes (post_id, user_id) values (tests.id('post'), tests.id('alice'))$$, 1);
-- UserProfileModal.tsx
select tests.expect_rows($$insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('carol'))$$, 1);
-- DashboardOverlay.tsx
select tests.expect_rows($$insert into visits (user_id, city_id) values (tests.id('alice'), 'seoul')$$, 1);
-- useStore.ts 도시 발견
select tests.expect_rows($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority) values ('tbilisi', 'Tbilisi', 41.7, 44.8, 'GE', 'Asia/Tbilisi', 'GEL', 3)$$, 1);
select tests.logout();

-- 기본값은 서버가 채움
select tests.ok((select bool_and(id is not null and created_at is not null) from messages), 'messages id·created_at');
select tests.ok((select bool_and(id is not null and created_at is not null) from direct_messages), 'direct_messages id·created_at');
select tests.ok((select id is not null and created_at is not null and tags = '{}' and is_open = false and is_anonymous = false from chat_rooms where name = '새 그룹'), 'chat_rooms 기본값 (tags {}, 비공개, 실명)');
select tests.ok((select bool_and(id is not null and joined_at is not null and created_at is not null and custom_name is null) from room_members), 'room_members id·joined_at·created_at');
select tests.ok((select id is not null and created_at is not null from posts where content = '내 글'), 'posts id·created_at');
select tests.ok((select bool_and(id is not null and created_at is not null) from comments), 'comments id·created_at');
select tests.ok((select id is not null and created_at is not null from likes), 'likes id·created_at');
select tests.ok((select status = 'pending' and created_at is not null from friendships where friend_id = tests.id('carol')), 'friendships status pending');
select tests.ok((select id is not null and visited_at is not null and created_at is not null from visits), 'visits id·visited_at·created_at');
select tests.ok((select priority = 3 and is_official = false and discoverer_id = tests.id('alice') and created_at is not null from cities where name = 'tbilisi'), 'cities 발견자·비공식은 서버가 정함');

-- 서버 기본값 컬럼을 직접 넣으면 권한 오류 (속도 제한·목록 정렬·친구 상태를 클라이언트가 정하지 못하게)
select tests.login(tests.id('alice'));
select tests.expect_error($$insert into messages (id, content, author_id, city_id) values (gen_random_uuid(), 'x', tests.id('alice'), 'seoul')$$, 'permission denied for table messages');
select tests.expect_error($$insert into messages (created_at, content, author_id, city_id) values (now() - interval '1 hour', 'x', tests.id('alice'), 'seoul')$$, 'permission denied for table messages');
select tests.expect_error($$insert into direct_messages (id, sender_id, receiver_id, content) values (gen_random_uuid(), tests.id('alice'), tests.id('bob'), 'x')$$, 'permission denied for table direct_messages');
select tests.expect_error($$insert into direct_messages (created_at, sender_id, receiver_id, content) values (now() + interval '1 day', tests.id('alice'), tests.id('bob'), 'x')$$, 'permission denied for table direct_messages');
select tests.expect_error($$insert into chat_rooms (id, name, created_by) values (gen_random_uuid(), 'x', tests.id('alice'))$$, 'permission denied for table chat_rooms');
select tests.expect_error($$insert into chat_rooms (created_at, name, created_by) values (now() - interval '2 days', 'x', tests.id('alice'))$$, 'permission denied for table chat_rooms');
select tests.expect_error($$insert into room_members (id, room_id, user_id) values (gen_random_uuid(), tests.id('lounge'), tests.id('alice'))$$, 'permission denied for table room_members');
select tests.expect_error($$insert into room_members (joined_at, room_id, user_id) values (now(), tests.id('lounge'), tests.id('alice'))$$, 'permission denied for table room_members');
select tests.expect_error($$insert into room_members (created_at, room_id, user_id) values (now(), tests.id('lounge'), tests.id('alice'))$$, 'permission denied for table room_members');
select tests.expect_error($$insert into room_members (custom_name, room_id, user_id) values ('x', tests.id('lounge'), tests.id('alice'))$$, 'permission denied for table room_members');
select tests.expect_error($$insert into posts (id, author_id, city_id, category, content) values (gen_random_uuid(), tests.id('alice'), 'seoul', 'free', 'x')$$, 'permission denied for table posts');
select tests.expect_error($$insert into posts (created_at, author_id, city_id, category, content) values (now() - interval '2 hours', tests.id('alice'), 'seoul', 'free', 'x')$$, 'permission denied for table posts');
select tests.expect_error($$insert into comments (id, post_id, author_id, content) values (gen_random_uuid(), tests.id('post'), tests.id('alice'), 'x')$$, 'permission denied for table comments');
select tests.expect_error($$insert into comments (created_at, post_id, author_id, content) values (now() - interval '1 hour', tests.id('post'), tests.id('alice'), 'x')$$, 'permission denied for table comments');
select tests.expect_error($$insert into likes (id, post_id, user_id) values (gen_random_uuid(), tests.id('post'), tests.id('carol'))$$, 'permission denied for table likes');
select tests.expect_error($$insert into likes (created_at, post_id, user_id) values (now(), tests.id('post'), tests.id('carol'))$$, 'permission denied for table likes');
select tests.expect_error($$insert into friendships (status, user_id, friend_id) values ('accepted', tests.id('alice'), tests.id('carol'))$$, 'permission denied for table friendships');
select tests.expect_error($$insert into friendships (id, user_id, friend_id) values (gen_random_uuid(), tests.id('alice'), tests.id('carol'))$$, 'permission denied for table friendships');
select tests.expect_error($$insert into friendships (created_at, user_id, friend_id) values (now(), tests.id('alice'), tests.id('carol'))$$, 'permission denied for table friendships');
select tests.expect_error($$insert into visits (id, user_id, city_id) values (gen_random_uuid(), tests.id('alice'), 'tbilisi')$$, 'permission denied for table visits');
select tests.expect_error($$insert into visits (visited_at, user_id, city_id) values (now() - interval '1 year', tests.id('alice'), 'tbilisi')$$, 'permission denied for table visits');
select tests.expect_error($$insert into visits (created_at, user_id, city_id) values (now(), tests.id('alice'), 'tbilisi')$$, 'permission denied for table visits');
select tests.expect_error($$insert into cities (id, name, display_name, lat, lng, country_code, timezone, currency_code) values (gen_random_uuid(), 'x', 'X', 0, 0, 'KR', 'UTC', 'USD')$$, 'permission denied for table cities');
select tests.expect_error($$insert into cities (is_official, name, display_name, lat, lng, country_code, timezone, currency_code) values (true, 'x', 'X', 0, 0, 'KR', 'UTC', 'USD')$$, 'permission denied for table cities');
select tests.expect_error($$insert into cities (discoverer_id, name, display_name, lat, lng, country_code, timezone, currency_code) values (tests.id('bob'), 'x', 'X', 0, 0, 'KR', 'UTC', 'USD')$$, 'permission denied for table cities');
select tests.expect_error($$insert into cities (created_at, name, display_name, lat, lng, country_code, timezone, currency_code) values (now(), 'x', 'X', 0, 0, 'KR', 'UTC', 'USD')$$, 'permission denied for table cities');

-- notifications·profiles는 트리거·가입 함수만 넣음
select tests.expect_error($$insert into notifications (receiver_id, sender_id, type) values (tests.id('bob'), tests.id('alice'), 'like')$$, 'permission denied for table notifications');
select tests.expect_error($$insert into profiles (id, username) values (gen_random_uuid(), 'fake')$$, 'permission denied for table profiles');

-- chat_rooms UPDATE: 편집 화면이 바꾸는 name·description·tags·is_open은 됨 (CreateChatModal.tsx)
select tests.expect_rows($$update chat_rooms set name = '새 이름', description = '새 설명', tags = '{a,b}' where id = tests.id('group')$$, 1);
select tests.expect_rows($$update chat_rooms set name = '새 라운지2', description = null, tags = '{}', is_open = false where name = '새 라운지'$$, 1);
-- 그 외 컬럼은 권한 오류
select tests.expect_error($$update chat_rooms set created_by = tests.id('bob') where id = tests.id('group')$$, 'permission denied for table chat_rooms');
select tests.expect_error($$update chat_rooms set created_at = now() where id = tests.id('group')$$, 'permission denied for table chat_rooms');
select tests.expect_error($$update chat_rooms set id = gen_random_uuid() where id = tests.id('group')$$, 'permission denied for table chat_rooms');
-- 개설자가 아니면 허용 컬럼이어도 0행 (RLS)
select tests.expect_rows($$update chat_rooms set name = '남의 방' where id = tests.id('lounge')$$, 0);
select tests.logout();
select tests.ok((select name = '새 이름' and tags = '{a,b}' and created_by = tests.id('alice') from chat_rooms where id = tests.id('group')), '허용 컬럼만 바뀜');
select tests.ok((select name from chat_rooms where id = tests.id('lounge')) = '라운지', '남의 방 이름 그대로');

-- anon: 어떤 테이블에도 INSERT 권한 없음, chat_rooms UPDATE도 없음
select tests.login_anon();
select tests.expect_error($$insert into messages (content, author_id, city_id) values ('x', tests.id('alice'), 'seoul')$$, 'permission denied for table messages');
select tests.expect_error($$insert into direct_messages (sender_id, receiver_id, content) values (tests.id('alice'), tests.id('bob'), 'x')$$, 'permission denied for table direct_messages');
select tests.expect_error($$insert into chat_rooms (name, created_by) values ('x', tests.id('alice'))$$, 'permission denied for table chat_rooms');
select tests.expect_error($$insert into room_members (room_id, user_id) values (tests.id('lounge'), tests.id('carol'))$$, 'permission denied for table room_members');
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'free', 'x')$$, 'permission denied for table posts');
select tests.expect_error($$insert into comments (post_id, author_id, content) values (tests.id('post'), tests.id('alice'), 'x')$$, 'permission denied for table comments');
select tests.expect_error($$insert into likes (post_id, user_id) values (tests.id('post'), tests.id('carol'))$$, 'permission denied for table likes');
select tests.expect_error($$insert into friendships (user_id, friend_id) values (tests.id('bob'), tests.id('carol'))$$, 'permission denied for table friendships');
select tests.expect_error($$insert into visits (user_id, city_id) values (tests.id('bob'), 'seoul')$$, 'permission denied for table visits');
select tests.expect_error($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code) values ('x', 'X', 0, 0, 'KR', 'UTC', 'USD')$$, 'permission denied for table cities');
select tests.expect_error($$insert into notifications (receiver_id, sender_id, type) values (tests.id('bob'), tests.id('alice'), 'like')$$, 'permission denied for table notifications');
select tests.expect_error($$insert into profiles (id, username) values (gen_random_uuid(), 'fake')$$, 'permission denied for table profiles');
select tests.expect_error($$update chat_rooms set name = 'x'$$, 'permission denied for table chat_rooms');
select tests.logout();

rollback;
