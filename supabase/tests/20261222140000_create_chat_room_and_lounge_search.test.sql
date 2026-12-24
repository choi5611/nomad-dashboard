-- 20261222140000_create_chat_room_and_lounge_search
--   1. create_chat_room: 라운지·실명 그룹을 방 + 내 멤버 행 한 번에, 멤버 넣기가 실패하면 방도 안 남음. 기존 규칙(하루 제한·이름 길이) 그대로
--   2. search_open_rooms: 목록에 보이는 라운지만 최신순·개수 제한, 이름·설명·태그 부분 일치(대소문자 무시), 방장은 안 나옴
begin;

select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('erin');

-------------------------------------------------------------------------------
-- 1. 방 만들기
-------------------------------------------------------------------------------
-- 라운지 (CreateChatModal.tsx 모양)
select tests.login(tests.id('alice'));
select set_config('tests.made', public.create_chat_room('서울노마드', '서울 이야기', array['개발', '여행'], true)::text, true);
select tests.logout();
select tests.ok(current_setting('tests.made')::uuid = tests.room('서울노마드'), '만든 방 id를 돌려줌');
select tests.ok((select created_by = tests.id('alice') and is_open and is_anonymous and description = '서울 이야기' and tags = array['개발', '여행']
  from chat_rooms where name = '서울노마드'), '라운지: 방장 alice, 목록에 보임·익명, 설명·태그 저장');
select tests.ok((select array_agg(user_id) from room_members where room_id = tests.room('서울노마드')) = array[tests.id('alice')], '멤버는 alice 한 명');
-- 만든 사람: 내 방 목록에 방장으로 나옴 (useStore.fetchJoinedRooms)
select tests.login(tests.id('alice'));
select tests.ok((select owner_id = tests.id('alice') from public.my_room_owners() where room_id = tests.room('서울노마드')), 'alice: 내 라운지 방장은 나');
select tests.expect_rows($$select room_id from room_members where user_id = tests.id('alice')$$, 1);
select tests.logout();

-- 실명 그룹 (토글을 끈 경우): 목록에 안 보이고 실명
select tests.login(tests.id('alice'));
select public.create_chat_room('우리끼리', null, null, false);
select tests.logout();
select tests.ok((select not is_open and not is_anonymous and description is null and tags = '{}' from chat_rooms where name = '우리끼리'),
  '실명 그룹: 목록에 안 보임·실명, 태그 null은 빈 배열');
select tests.ok((select count(*) from room_members where room_id = tests.room('우리끼리') and user_id = tests.id('alice')) = 1, '실명 그룹 멤버 alice');

-- 막혀야 함: 빈 이름·종류 없음·길이 초과 → 방이 남지 않음
select tests.login(tests.id('alice'));
select tests.expect_error($$select public.create_chat_room('', null, null, true)$$, '22023');
select tests.expect_error($$select public.create_chat_room('   ', null, null, true)$$, '22023');
select tests.expect_error($$select public.create_chat_room(null, null, null, true)$$, '22023');
select tests.expect_error($$select public.create_chat_room('종류 없음', null, null, null)$$, '22023');
select tests.expect_error(format('select public.create_chat_room(%L, null, null, true)', repeat('가', 51)), 'rooms_len');
select tests.expect_error(format('select public.create_chat_room(%L, %L, null, true)', '긴 설명', repeat('가', 301)), 'rooms_len');
select tests.logout();
select tests.ok(not exists (select 1 from chat_rooms where name in ('', '   ', '종류 없음', '긴 설명', repeat('가', 51))), '실패한 방은 안 남음');

-- 막혀야 함: 멤버 넣기가 실패하면 방도 같이 취소됨 (끊김·정책 거부 흉내: room_members insert를 일부러 실패시킴)
create function pg_temp.fail_member() returns trigger language plpgsql as $$ begin raise exception 'member insert failed'; end $$;
create trigger fail_member before insert on room_members for each row execute function pg_temp.fail_member();
select tests.login(tests.id('bob'));
select tests.expect_error($$select public.create_chat_room('반쪽 방', null, null, true)$$, 'member insert failed');
select tests.logout();
drop trigger fail_member on room_members;
select tests.ok(not exists (select 1 from chat_rooms where name = '반쪽 방'), '멤버 0명 방이 남지 않음');

-- 막혀야 함: 비로그인 (anon은 실행 권한 없음, 서비스 키처럼 auth.uid()가 없으면 42501)
select tests.login_anon();
select tests.expect_error($$select public.create_chat_room('익명', null, null, true)$$, 'permission denied for function');
select tests.logout();
select tests.expect_error($$select public.create_chat_room('키로', null, null, true)$$, '42501');
-- 호출자 권한으로 돎 (정책·트리거를 그대로 거침)
select tests.ok(not (select prosecdef from pg_proc where proname = 'create_chat_room'), 'create_chat_room security invoker');

-- 하루 제한(20261224110000부터 라운지 5개·그룹 20개 따로): alice는 지금 라운지 1·그룹 1 → 예전 앱 라운지 + 함수 2개 + 그룹 18개 더 → 21번째 그룹은 거부, 방도 안 남음
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into chat_rooms (name, description, tags, is_open, is_anonymous, created_by) values ('예전 앱 라운지', null, '{}', true, true, tests.id('alice')) returning id$$, 1);
select tests.expect_rows($$insert into room_members (room_id, user_id) values (tests.room('예전 앱 라운지'), tests.id('alice'))$$, 1);
select public.create_chat_room('넷째', null, null, true);
select public.create_chat_room('다섯째', null, null, false);
select public.create_chat_room('그룹 ' || i, null, null, false) from generate_series(3, 20) i;
select tests.expect_error($$select public.create_chat_room('여섯째', null, null, false)$$, 'rate_limited:group_rooms');
select tests.logout();
select tests.ok(not exists (select 1 from chat_rooms where name = '여섯째'), '한도 초과 방은 안 남음');
select tests.ok((select count(*) from chat_rooms r where created_by = tests.id('alice')
  and exists (select 1 from room_members m where m.room_id = r.id and m.user_id = tests.id('alice'))) = 23, 'alice 방 23개 모두 alice가 멤버');

-------------------------------------------------------------------------------
-- 2. 라운지 목록·검색
-------------------------------------------------------------------------------
-- 지금 목록에 보이는 라운지: 서울노마드, 예전 앱 라운지, 넷째 (우리끼리·다섯째는 실명 그룹)
-- bob 라운지 하나 더 + 숨긴 라운지 하나 (방장이 목록에서 내림)
select tests.login(tests.id('bob'));
select public.create_chat_room('Tokyo Night', 'Shibuya 50% 할인', array['Coffee_Lovers'], true);
select public.create_chat_room('숨긴 라운지', '서울', array['여행'], true);
select tests.expect_rows($$update chat_rooms set is_open = false where id = tests.room('숨긴 라운지')$$, 1);
select tests.logout();
-- 최신순이 정해지게 만든 시각을 벌림
update chat_rooms set created_at = now() - interval '1 hour' * (array_position(array['Tokyo Night', '넷째', '예전 앱 라운지', '서울노마드'], name))
  where name in ('Tokyo Night', '넷째', '예전 앱 라운지', '서울노마드');

create function pg_temp.names(term text, lim integer default 50) returns text[] language sql as $$
  select coalesce(array_agg(name), '{}') from public.search_open_rooms(term, lim)
$$;

-- 비로그인·로그인 모두 같은 목록 (OpenChatRoomList.tsx)
select tests.login_anon();
select tests.ok(pg_temp.names(null) = array['Tokyo Night', '넷째', '예전 앱 라운지', '서울노마드'], '비로그인: 라운지만 최신순');
select tests.ok(pg_temp.names('') = pg_temp.names(null) and pg_temp.names('   ') = pg_temp.names(null), '빈 검색어·공백은 전체');
-- 검색: 이름·설명·태그, 대소문자 무시, 부분 일치, 앞뒤 공백 무시
select tests.ok(pg_temp.names('tokyo') = array['Tokyo Night'], '이름 대소문자 무시');
select tests.ok(pg_temp.names(' 서울 ') = array['서울노마드'], '이름 부분 일치 + 공백 무시 (숨긴 라운지는 안 나옴)');
select tests.ok(pg_temp.names('이야기') = array['서울노마드'], '설명');
select tests.ok(pg_temp.names('개') = array['서울노마드'], '태그 부분 일치');
select tests.ok(pg_temp.names('lovers') = array['Tokyo Night'], '태그 대소문자 무시');
-- 엣지: LIKE 기호는 글자 그대로 (%·_가 아무 글자에나 맞지 않음)
select tests.ok(pg_temp.names('50%') = array['Tokyo Night'], '% 글자 그대로');
select tests.ok(pg_temp.names('%') = array['Tokyo Night'], '% 하나는 전체가 아님');
select tests.ok(pg_temp.names('_') = array['Tokyo Night'], '_ 하나는 전체가 아님');
select tests.ok(pg_temp.names('없는말') = '{}', '맞는 것 없음 → 빈 목록');
-- 개수: 지정한 만큼, 1~100으로 자름
select tests.ok(pg_temp.names(null, 2) = array['Tokyo Night', '넷째'], '2개만');
select tests.ok(pg_temp.names(null, 0) = array['Tokyo Night'] and pg_temp.names(null, -5) = array['Tokyo Night'], '0·음수는 1개');
select tests.ok(cardinality(pg_temp.names(null, null)) = 4, 'null은 기본(50)');
-- 막혀야 함: 실명 그룹·숨긴 라운지는 만든 사람·멤버에게도 목록에 안 나옴
select tests.login(tests.id('bob'));
select tests.ok(not ('숨긴 라운지' = any(pg_temp.names(null))), 'bob: 내 숨긴 라운지도 목록엔 없음');
select tests.login(tests.id('alice'));
select tests.ok(not ('우리끼리' = any(pg_temp.names(null))) and not ('다섯째' = any(pg_temp.names(null))), 'alice: 내 실명 그룹도 목록엔 없음');
-- 방장(created_by)은 결과에 없음
select tests.ok((select proargnames = array['p_term', 'p_limit', 'id', 'name', 'description', 'is_open', 'is_anonymous', 'tags']
  from pg_proc where proname = 'search_open_rooms'), '결과 칸에 방장(created_by) 없음');
select tests.logout();
-- 호출자 권한으로 돎 (chat_rooms 정책·컬럼 권한을 그대로 탐)
select tests.ok(not (select prosecdef from pg_proc where proname = 'search_open_rooms'), 'search_open_rooms security invoker');

-- 예전 앱의 목록 조회(OpenChatRoomList.tsx: chat_rooms 직접 select)도 그대로
select tests.login_anon();
select tests.expect_rows($$select id, name, description, is_open, is_anonymous, tags from chat_rooms where is_open = true order by created_at desc$$, 4);
select tests.logout();

rollback;
