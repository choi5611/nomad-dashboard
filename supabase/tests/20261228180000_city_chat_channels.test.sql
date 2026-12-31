-- 20261228180000_city_chat_channels: 도시 채팅 채널 (기본 1, 1~50, 본인이 고른 채널로 쓰기, 바꾸기 막힘)
begin;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'); -- 글·채팅은 있는 도시에만 (20270101050000)

select tests.create_user('alice'), tests.create_user('bob');
-- 마이그레이션 전부터 있던 메시지 (postgres로 넣음)는 1번 채널
insert into messages (content, author_id, city_id) values ('옛 메시지', tests.id('bob'), 'seoul');
select tests.ok((select channel from messages where content = '옛 메시지') = 1, '채널을 안 정하면 1번 (앱·옛 메시지)');

select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into messages (content, author_id, city_id) values ('채널 모름', tests.id('alice'), 'seoul')$$, 1);
select tests.expect_rows($$insert into messages (content, author_id, city_id, channel) values ('2번', tests.id('alice'), 'seoul', 2)$$, 1);
select tests.expect_rows($$insert into messages (content, author_id, city_id, channel) values ('50번', tests.id('alice'), 'seoul', 50)$$, 1);
select tests.expect_error($$insert into messages (content, author_id, city_id, channel) values ('0번', tests.id('alice'), 'seoul', 0)$$, 'messages_channel_range');
select tests.expect_error($$insert into messages (content, author_id, city_id, channel) values ('51번', tests.id('alice'), 'seoul', 51)$$, 'messages_channel_range');
select tests.expect_error($$insert into messages (content, author_id, city_id, channel) values ('없음', tests.id('alice'), 'seoul', null)$$, '23502');
-- 남의 이름으로는 여전히 못 씀
select tests.expect_error($$insert into messages (content, author_id, city_id, channel) values ('사칭', tests.id('bob'), 'seoul', 2)$$, 'row-level security');
-- 보낸 메시지의 채널은 못 바꿈 (UPDATE 정책 없음 → 0행)
select tests.expect_rows($$update messages set channel = 3 where content = '2번'$$, 0);
-- 채널별로 읽힘 (모두 공개)
select tests.expect_rows($$select 1 from messages where city_id = 'seoul' and channel = 1$$, 2);
select tests.expect_rows($$select 1 from messages where city_id = 'seoul' and channel = 2$$, 1);

select tests.login_anon();
select tests.expect_rows($$select 1 from messages where city_id = 'seoul' and channel = 2$$, 1);
select tests.expect_error($$insert into messages (content, author_id, city_id, channel) values ('익명', tests.id('alice'), 'seoul', 2)$$, 'permission denied|row-level security');
select tests.logout();

select tests.ok((select channel from messages where content = '2번') = 2, '채널 그대로');
select tests.ok(exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'messages_city_channel_created_idx'), '도시·채널 기록 인덱스');

rollback;
