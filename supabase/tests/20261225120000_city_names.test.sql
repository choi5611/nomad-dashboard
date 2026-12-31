-- 20261225120000_city_names: 여러 언어 도시 이름 칸. 누구나 읽고, 사용자는 쓸 수 없고(도시 등록 때도), 값 모양은 검사
begin;

select tests.create_user('alice');

-- 마이그레이션 안의 update와 같은 모양으로 공식 도시 하나를 채워 둠 (CI 테스트 DB에는 도시가 없어서)
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code, priority, is_official)
values ('tokyo', 'Tokyo', 35.68, 139.69, 'Asia/Tokyo', 'JP', 'JPY', 1, true);
update cities c set names = v.names::jsonb, aliases = v.aliases, wikidata_id = v.qid
from (values ('Tokyo', 'Q1490', '{"ko":"도쿄","ja":"東京"}', array['동경']::text[])) as v(display_name, qid, names, aliases)
where c.display_name = v.display_name;

-- 누구나 읽음
select tests.login_anon();
select tests.ok((select names->>'ko' = '도쿄' and aliases = array['동경'] and wikidata_id = 'Q1490' from cities where name = 'tokyo'), '비로그인도 이름 칸 읽음');
select tests.logout();

-- 사용자가 도시를 등록하면 빈 값으로 들어감 (화면은 영어 이름으로 대신 보여 줌)
update profiles set country_code = 'KR' where id in (tests.id('alice')); -- 새 도시는 그 나라에 있을 때만 (20270101000000)
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority) values ('alicecity', 'Alicecity', 10, 10, 'KR', 'UTC', 'KRW', 3)$$, 1);
select tests.ok((select names = '{}'::jsonb and aliases = '{}' and wikidata_id is null from cities where name = 'alicecity'), '등록한 도시: 빈 이름 칸');

-- 막혀야 함: 사용자가 이름 칸을 직접 넣거나 고치기
select tests.expect_error($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority, names) values ('alicecity2', 'Alicecity2', 11, 10, 'KR', 'UTC', 'KRW', 3, '{"ko":"가짜"}')$$, '42501');
select tests.expect_error($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority, aliases) values ('alicecity3', 'Alicecity3', 12, 10, 'KR', 'UTC', 'KRW', 3, array['Tokyo'])$$, '42501');
select tests.expect_error($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority, wikidata_id) values ('alicecity4', 'Alicecity4', 13, 10, 'KR', 'UTC', 'KRW', 3, 'Q1')$$, '42501');
select tests.expect_error($$update cities set names = '{"ko":"가짜"}' where name = 'tokyo'$$, '42501');
select tests.logout();

-- 값 모양: 이름은 객체만, 위키데이터 id는 Q+숫자만
select tests.expect_error($$update cities set names = '["도쿄"]' where name = 'tokyo'$$, '23514');
select tests.expect_error($$update cities set names = null where name = 'tokyo'$$, '23502');
select tests.expect_error($$update cities set wikidata_id = 'Q12x' where name = 'tokyo'$$, '23514');
select tests.ok((select names->>'ko' = '도쿄' from cities where name = 'tokyo'), '거부된 고치기 뒤에도 값 그대로');

rollback;
