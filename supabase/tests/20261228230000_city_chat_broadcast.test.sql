-- 20261228230000_city_chat_broadcast: 도시 채팅 메시지를 방(도시·채널) 비공개 Broadcast 토픽으로, 'city:' 토픽 읽기 정책, 붐비는 방 느린 모드
begin;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'), ('new-york', 'New York', 40.71, -74.0, 'America/New_York', 'US', 'USD'), ('tokyo', 'Tokyo', 35.68, 139.69, 'Asia/Tokyo', 'JP', 'JPY'), ('busan', 'Busan', 35.18, 129.08, 'Asia/Seoul', 'KR', 'KRW'), ('osaka', 'Osaka', 34.69, 135.5, 'Asia/Tokyo', 'JP', 'JPY'), ('kyoto', 'Kyoto', 35.01, 135.77, 'Asia/Tokyo', 'JP', 'JPY'); -- 글·채팅은 있는 도시에만 (20270101050000)

select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
-- 토픽별 보낸 것 (postgres로 읽음, RLS 무시)
create function pg_temp.sent(p_content text) returns setof realtime.messages language sql as $$
  select * from realtime.messages where payload ->> 'content' = p_content
$$;

-- 1. 보내기
select tests.login(tests.id('alice'));
insert into messages (content, author_id, city_id) values ('서울 1', tests.id('alice'), 'seoul');
insert into messages (content, author_id, city_id, channel) values ('서울 3', tests.id('alice'), 'seoul', 3);
insert into messages (content, author_id, city_id) values ('뉴욕', tests.id('alice'), 'new york');
select tests.logout();

select tests.ok((select count(*) from pg_temp.sent('서울 1')) = 1, '메시지 하나에 한 번만 보냄');
select tests.ok((select topic = 'city:seoul:1' and event = 'insert' and private and extension = 'broadcast' from pg_temp.sent('서울 1')),
  '서울 1번 채널 토픽, insert, 비공개');
select tests.ok((select payload ->> 'id' = (select id::text from messages where content = '서울 1')
    and payload ->> 'channel' = '1' and payload ->> 'city_id' = 'seoul' and payload ->> 'author_id' = tests.id('alice')::text
    and payload ? 'created_at' and payload -> 'deleted_at' = 'null'::jsonb
  from pg_temp.sent('서울 1')), '내용에 메시지 행 전체 (id·채널·도시·작성자·시각)');
select tests.ok((select topic from pg_temp.sent('서울 3')) = 'city:seoul:3', '3번 채널은 3번 토픽');
select tests.ok((select topic from pg_temp.sent('뉴욕')) = 'city:new york:1', '공백 있는 도시 이름도 그대로');

-- 삭제는 update로 (지운 시각, 표시 문구)
select tests.login(tests.id('alice'));
select public.delete_own_message((select id from messages where content = '서울 1'));
select tests.logout();
select tests.ok((select count(*) from realtime.messages
    where event = 'update' and topic = 'city:seoul:1' and payload ->> 'deleted_at' is not null
      and payload ->> 'content' = '삭제된 메시지입니다') = 1, '삭제하면 update 한 번');

-- deleted_at이 아닌 UPDATE(클라이언트는 UPDATE 정책이 없어 못 함, 운영자만)는 보내지 않음
select tests.login(tests.id('alice'));
select tests.expect_rows($$update messages set content = '고침' where content = '서울 3'$$, 0);
select tests.logout();
update messages set content = '운영자 고침' where content = '서울 3';
select tests.ok((select count(*) from realtime.messages where event = 'update') = 1, 'deleted_at 말고 다른 칸 UPDATE는 안 보냄');

-- 서비스 키·대시보드로 넣은 것도 보냄 (앱·운영자 메시지도 웹에 보이게)
insert into messages (content, author_id, city_id) values ('운영자', tests.id('bob'), 'seoul');
select tests.ok((select topic from pg_temp.sent('운영자')) = 'city:seoul:1', '서비스 키로 넣어도 보냄');

-- 보내는 함수는 트리거 전용
select tests.ok(not has_function_privilege('authenticated', 'private.broadcast_city_message()', 'execute'), '로그인 사용자는 보내는 함수를 못 부름');
select tests.ok(not has_function_privilege('anon', 'private.city_chat_slow_mode()', 'execute'), '익명은 느린 모드 함수를 못 부름');

-- 2. 받기 정책: Realtime이 채널에 들어올 때처럼 realtime.topic을 채널 이름으로
insert into realtime.messages (topic, extension, payload, private) values ('city:seoul:1', 'presence', '{}', true);
select tests.login_anon();
select set_config('realtime.topic', 'city:seoul:1', true);
select tests.expect_rows($$select 1 from realtime.messages where topic = 'city:seoul:1' and extension = 'broadcast'$$, 3); -- 서울 1·삭제·운영자
select tests.expect_rows($$select 1 from realtime.messages where extension = 'presence'$$, 0); -- broadcast만
select set_config('realtime.topic', 'other:x', true);
select tests.expect_rows($$select 1 from realtime.messages$$, 0);
select set_config('realtime.topic', '', true);
select tests.expect_rows($$select 1 from realtime.messages$$, 0);
select tests.login(tests.id('bob'));
select set_config('realtime.topic', 'city:new york:1', true);
select tests.expect_rows($$select 1 from realtime.messages where topic = 'city:new york:1'$$, 1);
-- 브라우저는 이 토픽으로 못 보냄 (쓰기 정책 없음): 직접 넣기는 RLS, realtime.send는 경고만 남기고 아무것도 안 들어감
select tests.expect_error($$insert into realtime.messages (topic, extension, payload, private) values ('city:seoul:1', 'broadcast', '{"content":"가짜"}', true)$$, 'row-level security');
select realtime.send('{"content":"가짜 send"}', 'insert', 'city:seoul:1', true);
select tests.logout();
select tests.ok(not exists (select 1 from pg_temp.sent('가짜 send')), 'realtime.send로도 가짜 메시지를 못 넣음');

-- 3. 느린 모드
-- 붐비는 방 (도쿄 1번): 최근 10초에 남의 메시지 10개 (postgres로)
insert into messages (content, author_id, city_id) select '붐빔 ' || i, tests.id('bob'), 'tokyo' from generate_series(1, 10) i;
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('도쿄 첫 글', tests.id('alice'), 'tokyo')$$, 1);
select tests.expect_error($$insert into messages (content, author_id, city_id) values ('도쿄 둘째', tests.id('alice'), 'tokyo')$$, 'slow_mode');
select tests.ok(not exists (select 1 from pg_temp.sent('도쿄 둘째')), '막힌 메시지는 보내지 않음');
-- 같은 도시 다른 채널은 따로
select tests.expect_rows($$insert into messages (content, author_id, city_id, channel) values ('도쿄 2번 a', tests.id('alice'), 'tokyo', 2)$$, 1);
select tests.expect_rows($$insert into messages (content, author_id, city_id, channel) values ('도쿄 2번 b', tests.id('alice'), 'tokyo', 2)$$, 1);
-- 다른 사람의 첫 글은 됨
select tests.login(tests.id('carol'));
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('캐럴 첫 글', tests.id('carol'), 'tokyo')$$, 1);
select tests.expect_error($$insert into messages (content, author_id, city_id) values ('캐럴 둘째', tests.id('carol'), 'tokyo')$$, 'slow_mode');
select tests.logout();
-- 서비스 키·대시보드는 건너뜀
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('운영자 도쿄', tests.id('alice'), 'tokyo')$$, 1);

-- 조용한 방 (부산): 빠르게 두 번 보내도 됨
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('부산 1', tests.id('alice'), 'busan')$$, 1);
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('부산 2', tests.id('alice'), 'busan')$$, 1);
select tests.logout();

-- 경계 (오사카): 남의 8개 + 내 1개 = 9개면 둘째는 됨(이제 10개), 셋째는 막힘
insert into messages (content, author_id, city_id) select '오사카 ' || i, tests.id('bob'), 'osaka' from generate_series(1, 8) i;
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('오사카 a', tests.id('alice'), 'osaka')$$, 1);
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('오사카 b', tests.id('alice'), 'osaka')$$, 1);
select tests.expect_error($$insert into messages (content, author_id, city_id) values ('오사카 c', tests.id('alice'), 'osaka')$$, 'slow_mode');
select tests.logout();

-- 10초가 지난 메시지는 세지 않음 (교토: 11초 전 남의 10개 + 내 1개)
insert into messages (content, author_id, city_id, created_at)
  select '교토 ' || i, tests.id('bob'), 'kyoto', now() - interval '11 seconds' from generate_series(1, 10) i;
insert into messages (content, author_id, city_id, created_at) values ('교토 내 옛 글', tests.id('alice'), 'kyoto', now() - interval '11 seconds');
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('교토 a', tests.id('alice'), 'kyoto')$$, 1);
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('교토 b', tests.id('alice'), 'kyoto')$$, 1);
select tests.logout();

-- 트리거 순서: 속도 제한 다음에 느린 모드 (이름 순, 둘 사이 순서만 — 다른 BEFORE 트리거(정지 trg_guard_suspended 20261230000000)는 따로)
select tests.ok((select array_agg(tgname order by tgname) from pg_trigger
    where tgrelid = 'public.messages'::regclass and not tgisinternal and tgtype & 2 = 2
      and tgname in ('trg_rl_messages', 'trg_slow_mode_messages')) = array['trg_rl_messages', 'trg_slow_mode_messages']::name[],
  'BEFORE 트리거는 속도 제한 → 느린 모드');

rollback;
