-- 20261221214457_restrict_update_columns: UPDATE는 앱이 바꾸는 컬럼만
--   friendships.status(받은 요청 수락), room_members.custom_name(본인 방 이름). posts·comments는 UPDATE 없음
begin;

-- 준비 (postgres)
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
insert into friendships (id, user_id, friend_id) values (tests.id('bob-alice'), tests.id('bob'), tests.id('alice'));
insert into chat_rooms (id, name, created_by) values (tests.id('room'), '방', tests.id('alice'));
insert into chat_rooms (id, name, created_by) values (tests.id('room2'), '다른 방', tests.id('carol'));
insert into room_members (room_id, user_id) values (tests.id('room'), tests.id('alice')), (tests.id('room'), tests.id('bob'));
insert into posts (id, author_id, city_id, category, content) values (tests.id('post'), tests.id('alice'), 'seoul', 'free', '글');
insert into comments (id, post_id, author_id, content) values (tests.id('comment'), tests.id('post'), tests.id('alice'), '댓글');

-- friendships: 보낸 사람(bob)은 수락 못 함 → RLS로 0행
select tests.login(tests.id('bob'));
select tests.expect_rows($$update friendships set status = 'accepted' where id = tests.id('bob-alice')$$, 0);
-- 보낸 사람도 status 외 컬럼은 권한 오류
select tests.expect_error($$update friendships set friend_id = tests.id('carol') where id = tests.id('bob-alice')$$, 'permission denied for table friendships');
-- 관계없는 사람(carol)도 0행
select tests.login(tests.id('carol'));
select tests.expect_rows($$update friendships set status = 'accepted' where id = tests.id('bob-alice')$$, 0);
select tests.logout();
select tests.ok((select status from friendships where id = tests.id('bob-alice')) = 'pending', '보낸 사람·제3자 수락 시도 뒤에도 pending');

-- 받은 사람(alice)도 status 외 컬럼은 권한 오류 (친구 관계 위조, 요청 시각 조작)
select tests.login(tests.id('alice'));
select tests.expect_error($$update friendships set user_id = tests.id('carol') where id = tests.id('bob-alice')$$, 'permission denied for table friendships');
select tests.expect_error($$update friendships set friend_id = tests.id('carol') where id = tests.id('bob-alice')$$, 'permission denied for table friendships');
select tests.expect_error($$update friendships set created_at = now() - interval '1 year' where id = tests.id('bob-alice')$$, 'permission denied for table friendships');
select tests.expect_error($$update friendships set id = gen_random_uuid() where id = tests.id('bob-alice')$$, 'permission denied for table friendships');
-- status와 막힌 컬럼을 같이 바꾸면 전체 거부
select tests.expect_error($$update friendships set status = 'accepted', user_id = tests.id('carol') where id = tests.id('bob-alice')$$, 'permission denied for table friendships');
-- 받은 사람의 수락은 됨 (useFriends.ts)
select tests.expect_rows($$update friendships set status = 'accepted' where id = tests.id('bob-alice')$$, 1);
select tests.logout();
select tests.ok((select status = 'accepted' and user_id = tests.id('bob') and friend_id = tests.id('alice') from friendships where id = tests.id('bob-alice')),
  '수락 뒤 status만 바뀜');

-- room_members: 본인 행 custom_name은 됨 (useChatRooms.ts, CreateChatModal.tsx)
select tests.login(tests.id('bob'));
select tests.expect_rows($$update room_members set custom_name = '내 방' where room_id = tests.id('room') and user_id = tests.id('bob')$$, 1);
-- 남의 행 custom_name은 RLS로 0행
select tests.expect_rows($$update room_members set custom_name = '남의 방' where room_id = tests.id('room') and user_id = tests.id('alice')$$, 0);
-- 다른 방으로 옮기기·남으로 바꾸기·입장 시각 조작은 권한 오류
select tests.expect_error($$update room_members set room_id = tests.id('room2') where user_id = tests.id('bob')$$, 'permission denied for table room_members');
select tests.expect_error($$update room_members set user_id = tests.id('carol') where user_id = tests.id('bob')$$, 'permission denied for table room_members');
select tests.expect_error($$update room_members set joined_at = now() - interval '1 year' where user_id = tests.id('bob')$$, 'permission denied for table room_members');
select tests.expect_error($$update room_members set custom_name = 'x', room_id = tests.id('room2') where user_id = tests.id('bob')$$, 'permission denied for table room_members');
select tests.logout();
select tests.ok((select custom_name from room_members where room_id = tests.id('room') and user_id = tests.id('bob')) = '내 방', '본인 custom_name 바뀜');
select tests.ok((select custom_name from room_members where room_id = tests.id('room') and user_id = tests.id('alice')) is null, '남의 custom_name 그대로');
select tests.ok((select count(*) from room_members where room_id = tests.id('room2')) = 0, '다른 방으로 옮겨지지 않음');

-- posts·comments: 작성자 본인도 어떤 UPDATE든 권한 오류 (수정 기능 없음, created_at 조작으로 속도 제한·정렬 우회 차단)
select tests.login(tests.id('alice'));
select tests.expect_error($$update posts set content = '수정' where id = tests.id('post')$$, 'permission denied for table posts');
select tests.expect_error($$update posts set created_at = now() + interval '1 day' where id = tests.id('post')$$, 'permission denied for table posts');
select tests.expect_error($$update posts set author_id = tests.id('bob') where id = tests.id('post')$$, 'permission denied for table posts');
select tests.expect_error($$update comments set content = '수정' where id = tests.id('comment')$$, 'permission denied for table comments');
select tests.expect_error($$update comments set created_at = now() - interval '1 day' where id = tests.id('comment')$$, 'permission denied for table comments');
select tests.expect_error($$update comments set post_id = tests.id('post') where id = tests.id('comment')$$, 'permission denied for table comments');
select tests.logout();

-- anon: 네 테이블 모두 UPDATE 권한 없음
select tests.login_anon();
select tests.expect_error($$update friendships set status = 'accepted'$$, 'permission denied for table friendships');
select tests.expect_error($$update room_members set custom_name = 'x'$$, 'permission denied for table room_members');
select tests.expect_error($$update posts set content = 'x'$$, 'permission denied for table posts');
select tests.expect_error($$update comments set content = 'x'$$, 'permission denied for table comments');
select tests.logout();

rollback;
