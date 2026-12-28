-- 20261222120000_db_hardening
--   1. 닉네임 형식(2~15자 한글·영문·숫자·_)을 서버가 검사, 가입 자동 닉네임은 통과
--   2. 그룹 만들기 함수 create_group_room: 방 + 멤버를 한 번에, 하나라도 실패하면 방도 안 남음. 기존 규칙(친구만·하루 제한·이름 길이) 그대로
--   3. 나에게만 보이는 방 이름(custom_name): 남의 것은 못 읽고, 내 것은 my_room_custom_names()로 읽고 그대로 바꿈
begin;

-- 준비 (postgres): bob·carol은 alice의 수락된 친구(방향 다름), dave는 대기 중 요청, erin은 모르는 사람, frank는 나중에 초대할 친구
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'),
  tests.create_user('dave'), tests.create_user('erin'), tests.create_user('frank');
insert into friendships (user_id, friend_id, status) values
  (tests.id('alice'), tests.id('bob'), 'accepted'),
  (tests.id('carol'), tests.id('alice'), 'accepted'),
  (tests.id('alice'), tests.id('dave'), 'pending'),
  (tests.id('alice'), tests.id('frank'), 'accepted');

-------------------------------------------------------------------------------
-- 1. 닉네임 형식
-------------------------------------------------------------------------------
-- 규칙에 맞는 이름은 바꿀 수 있음 (useProfileUpdate.ts 모양, 30일 제한 때문에 사람마다 한 번씩)
select tests.create_user('n1'), tests.create_user('n2'), tests.create_user('n3'), tests.create_user('n4'),
  tests.create_user('n5'), tests.create_user('n6'), tests.create_user('n7');
create function pg_temp.rename(who text, uname text) returns text language sql as $$
  select format('update profiles set username = %L, username_updated_at = now() where id = %L', uname, tests.id(who))
$$;
select tests.login(tests.id('n1'));
select tests.expect_rows(pg_temp.rename('n1', 'ab'), 1);
select tests.login(tests.id('n2'));
select tests.expect_rows(pg_temp.rename('n2', 'abcdefghijklmno'), 1);
select tests.login(tests.id('n3'));
select tests.expect_rows(pg_temp.rename('n3', '노마드김'), 1);
select tests.login(tests.id('n4'));
select tests.expect_rows(pg_temp.rename('n4', 'nomad_kim'), 1);
select tests.login(tests.id('n5'));
select tests.expect_rows(pg_temp.rename('n5', '__'), 1);
select tests.login(tests.id('n6'));
select tests.expect_rows(pg_temp.rename('n6', 'Kim가1_'), 1);
select tests.login(tests.id('n7'));
select tests.expect_rows(pg_temp.rename('n7', '가나다라마바사아자차카타파하가'), 1);
select tests.logout();
select tests.ok((select count(*) from profiles where username in ('ab', 'abcdefghijklmno', '노마드김', 'nomad_kim', '__', 'Kim가1_', '가나다라마바사아자차카타파하가')) = 7,
  '규칙에 맞는 이름 7개 저장됨');

-- 막혀야 함: 규칙에 안 맞는 이름 (API로 직접 써도)
select tests.create_user('bad');
select tests.login(tests.id('bad'));
select tests.expect_error(pg_temp.rename('bad', 'john.doe'), 'profiles_username_format');        -- 점
select tests.expect_error(pg_temp.rename('bad', 'kim minsu'), 'profiles_username_format');       -- 공백
select tests.expect_error(pg_temp.rename('bad', 'a'), 'profiles_username_format');               -- 1자
select tests.expect_error(pg_temp.rename('bad', 'abcdefghijklmnop'), 'profiles_username_format');-- 16자
select tests.expect_error(pg_temp.rename('bad', '가나다라마바사아자차카타파하가나'), 'profiles_username_format'); -- 한글 16자
select tests.expect_error(pg_temp.rename('bad', ''), 'profiles_username_format');                -- 빈 값
select tests.expect_error(pg_temp.rename('bad', ' ab'), 'profiles_username_format');             -- 앞 공백
select tests.expect_error(pg_temp.rename('bad', 'ab '), 'profiles_username_format');             -- 뒤 공백
select tests.expect_error(pg_temp.rename('bad', E'ab\ncd'), 'profiles_username_format');         -- 줄바꿈
select tests.expect_error(pg_temp.rename('bad', E'abc\n'), 'profiles_username_format');          -- 끝 줄바꿈
select tests.expect_error(pg_temp.rename('bad', 'ㄱㄴㄷ'), 'profiles_username_format');           -- 자모
select tests.expect_error(pg_temp.rename('bad', E'e\u0301mile'), 'profiles_username_format');   -- 조합 악센트 (NFC가 아님. é 한 글자는 20261228200000부터 됨)
select tests.expect_error(pg_temp.rename('bad', 'kim-minsu'), 'profiles_username_format');       -- 하이픈
select tests.expect_error(pg_temp.rename('bad', '@kim'), 'profiles_username_format');            -- 멘션 기호
select tests.expect_error(pg_temp.rename('bad', 'kim😀'), 'profiles_username_format');            -- 이모지
select tests.expect_error(format('update profiles set username = null where id = %L', tests.id('bad')), '23502'); -- null
select tests.logout();
-- 서비스 키·대시보드(postgres)로도 못 씀
select tests.expect_error(format('update profiles set username = %L where id = %L', 'a.b', tests.id('bad')), 'profiles_username_format');
-- 실패한 시도는 30일 제한을 걸지 않음 → 맞는 이름으로는 바로 바꿀 수 있음
select tests.login(tests.id('bad'));
select tests.expect_rows(pg_temp.rename('bad', 'good_name'), 1);
select tests.logout();
-- 닉네임 말고 다른 칸 수정(아바타 등)은 그대로
select tests.login(tests.id('n1'));
select tests.expect_rows(format('update profiles set avatar_url = %L where id = %L', 'https://yoqfswdtfhnrdktgndvk.supabase.co/storage/v1/object/public/avatars/' || tests.id('n1') || '/a.webp', tests.id('n1')), 1);
select tests.logout();

-- 가입 자동 닉네임(handle_new_user)은 모두 통과 (어기면 가입 자체가 실패함)
select tests.create_user('g1', 'john.doe@a.com');
select tests.create_user('g2', 'john.doe@b.com');                                        -- 겹침 → johndoe_xxxx
select tests.create_user('g3', 'x1@a.com', '{"full_name": "Kim Minsu"}');
select tests.create_user('g4', '...@a.com');                                             -- 기호만 → nomad
select tests.create_user('g5', 'x2@a.com', '{"full_name": "A"}');                        -- 1자 → nomad_xxxx
select tests.create_user('g6', 'x3@a.com', '{"full_name": "abcdefghijklmnopqrstuvwxyz"}');
select tests.create_user('g7', 'x4@a.com', '{"full_name": "abcdefghijKLMN"}');           -- 10자로 자른 게 겹침 → 15자
select tests.create_user('g8', 'x5@a.com', '{"username": "가나다라마바사아자차카타"}');
select tests.create_user('g9', 'x6@a.com', '{"username": "가나다라마바사아자차"}');       -- 한글 10자 겹침 → 15자
select tests.create_user('g10', 'x7@a.com', '{"full_name": "Zoë 日本 😀"}');
insert into auth.users (id, email, raw_user_meta_data) values (tests.id('g11'), null, null);
select tests.ok((select count(*) from profiles where id in (select tests.id('g' || i) from generate_series(1, 11) i)) = 11, '자동 닉네임 가입 11명 성공');
select tests.ok((select max(length(username)) from profiles where id in (tests.id('g7'), tests.id('g9'))) = 15, '겹친 긴 이름은 15자');
select tests.ok(not exists (select 1 from profiles where username !~ '^[a-zA-Z0-9가-힣_]{2,15}$'), '모든 닉네임이 규칙에 맞음');
-- 제약은 기존 행까지 검사된 상태 (운영 기존 닉네임 위반 0개)
select tests.ok((select convalidated from pg_constraint where conname = 'profiles_username_format'), '제약 검증됨(NOT VALID 아님)');

-------------------------------------------------------------------------------
-- 2. 그룹 만들기 함수
-------------------------------------------------------------------------------
-- 성공: 나 + 친구 둘 (useFriends.ts 모양)
select tests.login(tests.id('alice'));
select set_config('tests.made', public.create_group_room('alice님의 그룹', array[tests.id('bob'), tests.id('carol')])::text, true);
select tests.logout();
select tests.ok(current_setting('tests.made')::uuid = tests.room('alice님의 그룹'), '만든 방 id를 돌려줌');
select tests.ok((select created_by = tests.id('alice') and not is_open and not is_anonymous from chat_rooms where name = 'alice님의 그룹'), '방장 alice, 실명·비공개');
select tests.ok((select array_agg(user_id order by user_id) from room_members where room_id = tests.room('alice님의 그룹'))
  = (select array_agg(u order by u) from unnest(array[tests.id('alice'), tests.id('bob'), tests.id('carol')]) u), '멤버: alice·bob·carol');
-- 초대받은 bob: 방과 방장이 보임, 멤버끼리 서로 보임
select tests.login(tests.id('bob'));
select tests.ok((select owner_id = tests.id('alice') from public.my_room_owners() where room_id = tests.room('alice님의 그룹')), 'bob: 방장은 alice');
select tests.expect_rows($$select user_id from room_members where room_id = tests.room('alice님의 그룹')$$, 3);
select tests.logout();

-- 엣지: 같은 사람 두 번·나 자신을 넣어도 한 번씩
select tests.login(tests.id('alice'));
select public.create_group_room('겹침', array[tests.id('bob'), tests.id('bob'), tests.id('alice')]);
select tests.logout();
select tests.ok((select count(*) from room_members where room_id = tests.room('겹침')) = 2, '겹침: alice·bob 두 명');

-- 막혀야 함: 하나라도 안 되면 전체 실패, 방이 남지 않음
select tests.login(tests.id('alice'));
select tests.expect_error($$select public.create_group_room('모르는 사람', array[tests.id('bob'), tests.id('erin')])$$, 'row-level security');
select tests.expect_error($$select public.create_group_room('대기 중', array[tests.id('dave')])$$, 'row-level security');
select tests.expect_error($$select public.create_group_room('null 멤버', array[tests.id('bob'), null])$$, 'row-level security');
select tests.expect_error($$select public.create_group_room('', array[tests.id('bob')])$$, '22023');
select tests.expect_error($$select public.create_group_room('   ', array[tests.id('bob')])$$, '22023');
select tests.expect_error($$select public.create_group_room(null, array[tests.id('bob')])$$, '22023');
select tests.expect_error(format('select public.create_group_room(%L, array[tests.id(''bob'')])', repeat('가', 51)), 'rooms_len');
select tests.logout();
select tests.ok(not exists (select 1 from chat_rooms where name in ('모르는 사람', '대기 중', 'null 멤버', '', '   ', repeat('가', 51))), '실패한 방은 하나도 안 남음');
select tests.ok((select count(*) from chat_rooms where created_by = tests.id('alice')) = 2, 'alice 방은 성공한 2개뿐');

-- 막혀야 함: 비로그인
select tests.login_anon();
select tests.expect_error($$select public.create_group_room('익명', array[tests.id('bob')])$$, 'permission denied for function');
select tests.logout();
-- 호출자 권한으로 돎 (정책·트리거를 그대로 거침)
select tests.ok(not (select prosecdef from pg_proc where proname = 'create_group_room'), 'security invoker');

-- 예전 앱(방 insert → 멤버 insert)도 그대로 됨
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into chat_rooms (name, created_by) values ('예전 앱 그룹', tests.id('alice')) returning id$$, 1);
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('예전 앱 그룹'), tests.id('alice')), (tests.room('예전 앱 그룹'), tests.id('bob'))$$, 2);
-- 하루 제한(20261224110000부터 그룹 20개): 지금 3개 → 함수 2개 + 예전 앱 15개 → 21번째('여섯째')는 거부, 방도 안 남음
select public.create_group_room('넷째', array[tests.id('bob')]);
select public.create_group_room('다섯째', array[tests.id('bob')]);
select tests.expect_rows(format($$insert into chat_rooms (name, created_by) values (%L, tests.id('alice'))$$, '그룹 ' || i), 1) from generate_series(6, 20) i;
select tests.expect_error($$select public.create_group_room('여섯째', array[tests.id('bob')])$$, 'rate_limited:group_rooms');
-- 남을 방장으로 만들 수 없음 (bob이 만들면 bob이 방장)
select tests.login(tests.id('bob'));
select public.create_group_room('bob 그룹', array[tests.id('alice')]);
select tests.logout();
select tests.ok(not exists (select 1 from chat_rooms where name = '여섯째'), '한도 초과 방은 안 남음');
select tests.ok((select created_by = tests.id('bob') from chat_rooms where name = 'bob 그룹'), 'bob 그룹 방장은 bob');

-------------------------------------------------------------------------------
-- 3. 나에게만 보이는 방 이름
-------------------------------------------------------------------------------
-- 본인 행은 바꿀 수 있음 (useChatRooms.ts 모양)
select tests.login(tests.id('alice'));
select tests.expect_rows($$update room_members set custom_name = '우리 여행' where room_id = tests.room('alice님의 그룹') and user_id = tests.id('alice')$$, 1);
select tests.login(tests.id('bob'));
select tests.expect_rows($$update room_members set custom_name = 'bob 이름' where room_id = tests.room('alice님의 그룹') and user_id = tests.id('bob')$$, 1);
-- 남의 행은 0행 (그대로)
select tests.expect_rows($$update room_members set custom_name = '남의 것' where room_id = tests.room('alice님의 그룹') and user_id = tests.id('alice')$$, 0);

-- 내 이름은 함수로 읽음, 남의 이름은 안 나옴
select tests.ok((select array_agg(custom_name) from public.my_room_custom_names()) = array['bob 이름'], 'bob: 내 이름만');
-- 막혀야 함: 같은 그룹 멤버라도 room_members에서 custom_name을 직접 읽거나 거르거나 정렬하기
select tests.expect_error($$select custom_name from room_members where room_id = tests.room('alice님의 그룹')$$, 'permission denied for table room_members');
select tests.expect_error($$select * from room_members$$, 'permission denied for table room_members');
select tests.expect_error($$select to_jsonb(m) from room_members m$$, 'permission denied for table room_members');
select tests.expect_error($$select id from room_members where custom_name = '우리 여행'$$, 'permission denied for table room_members');
select tests.expect_error($$select id from room_members order by custom_name$$, 'permission denied for table room_members');
-- 막혀야 함: 바꾸고 돌려받기 (예전 앱의 update().select())
select tests.expect_error($$update room_members set custom_name = 'x' where room_id = tests.room('alice님의 그룹') and user_id = tests.id('bob') returning *$$, 'permission denied for table room_members');

-- 앱 모양 읽기는 그대로: 멤버 목록(DirectMessageView.tsx), 내 방(OpenChatRoomList.tsx·useStore.ts), 입장 시각(useInfiniteMessages.ts)
select tests.expect_rows($$select user_id from room_members where room_id = tests.room('alice님의 그룹')$$, 3);
select tests.expect_rows($$select room_id from room_members where user_id = tests.id('bob')$$, 6);
select tests.expect_rows($$select created_at from room_members where room_id = tests.room('alice님의 그룹') and user_id = tests.id('bob')$$, 1);
select tests.expect_rows($$select id, room_id, user_id, joined_at, created_at from room_members where user_id = tests.id('bob')$$, 6);

-- alice: 자기 이름만, carol: 바꾼 적 없으면 비어 있음, erin(멤버 아님): 아무것도 없음
select tests.login(tests.id('alice'));
select tests.ok((select custom_name from public.my_room_custom_names() where room_id = tests.room('alice님의 그룹')) = '우리 여행', 'alice: 내 이름');
select tests.ok((select count(*) from public.my_room_custom_names()) = 1, 'alice: 바꾼 방 하나만');
-- 초대(InviteFriendsModal.tsx: on conflict do nothing)는 그대로, 두 번째는 0행
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('alice님의 그룹'), tests.id('frank')) on conflict (room_id, user_id) do nothing$$, 1);
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('alice님의 그룹'), tests.id('frank')) on conflict (room_id, user_id) do nothing$$, 0);
select tests.login(tests.id('carol'));
select tests.ok(not exists (select 1 from public.my_room_custom_names()), 'carol: 비어 있음');
-- 나가기(useMessages.ts)는 그대로
select tests.expect_rows($$delete from room_members where room_id = tests.room('alice님의 그룹') and user_id = tests.id('carol')$$, 1);
select tests.login(tests.id('erin'));
select tests.ok(not exists (select 1 from public.my_room_custom_names()), 'erin: 비어 있음');
select tests.expect_rows($$select user_id from room_members where room_id = tests.room('alice님의 그룹')$$, 0);

-- 막혀야 함: 비로그인
select tests.login_anon();
select tests.expect_error($$select * from public.my_room_custom_names()$$, 'permission denied for function');
select tests.expect_error($$select custom_name from room_members$$, 'permission denied for table room_members');
select tests.logout();

-- 실시간(realtime.apply_rls)은 구독자 역할의 컬럼 SELECT 권한으로 페이로드를 거름 → custom_name 권한이 없어야 함
select tests.ok(not has_column_privilege('anon', 'public.room_members', 'custom_name', 'SELECT')
  and not has_column_privilege('authenticated', 'public.room_members', 'custom_name', 'SELECT'), '실시간 페이로드에서도 custom_name 빠짐');
select tests.ok((select bool_and(has_column_privilege(r, 'public.room_members', c, 'SELECT'))
  from unnest(array['anon', 'authenticated']) r, unnest(array['id', 'room_id', 'user_id', 'joined_at', 'created_at']) c),
  'custom_name 말고는 읽을 수 있음 (실시간 user_id 필터 포함)');
select tests.ok(has_column_privilege('authenticated', 'public.room_members', 'custom_name', 'UPDATE'), '본인 행 이름 바꾸기 권한은 그대로');
-- 저장된 값
select tests.ok((select custom_name from room_members where room_id = tests.room('alice님의 그룹') and user_id = tests.id('alice')) = '우리 여행'
  and (select custom_name from room_members where room_id = tests.room('alice님의 그룹') and user_id = tests.id('bob')) = 'bob 이름', '각자 이름 저장됨');

rollback;
