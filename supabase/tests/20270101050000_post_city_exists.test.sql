-- 20270101050000_post_city_exists: 글·도시 채팅은 지도에 있는 도시에만
begin;
select tests.create_user('alice');
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code) values
  ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'), ('chiang-mai', 'Chiang Mai', 18.79, 98.98, 'Asia/Bangkok', 'TH', 'THB');

create function pg_temp.post(city text) returns text language sql as $$
  select format('insert into posts (author_id, city_id, category, content) values (tests.id(''alice''), %L, ''tip'', ''글'')', city) $$;
create function pg_temp.chat(city text) returns text language sql as $$
  select format('insert into messages (content, author_id, city_id) values (''채팅'', tests.id(''alice''), %L)', city) $$;

select tests.login(tests.id('alice'));
-- 되어야 함: 화면이 보내는 모양(표시 이름의 소문자), 빈칸이 든 이름
select tests.expect_rows(pg_temp.post(c), 1), tests.expect_rows(pg_temp.chat(c), 1) from unnest(array['seoul', 'chiang mai']) c;
-- 막혀야 함: 없는 도시, 대문자, 주소용 이름(chiang-mai), 빈칸 섞임, 빈 글자, 옛 화면의 'unknown'
select tests.expect_error(pg_temp.post(c), '^unknown city$'), tests.expect_error(pg_temp.chat(c), '^unknown city$')
  from unnest(array['atlantis', 'Seoul', 'chiang-mai', ' seoul', '', 'unknown']) c;
select tests.logout();
select tests.ok((select count(*) from posts) = 2 and (select count(*) from messages) = 2, '막힌 것은 안 남음');

-- 도시가 나중에 없어져도 이미 쓴 글은 지우고 고칠 수 있음, 새 글만 막힘
delete from cities where name = 'seoul';
select tests.login(tests.id('alice'));
select tests.expect_error(pg_temp.post('seoul'), '^unknown city$');
select tests.expect_rows($$update posts set content = '고침' where city_id = 'seoul'$$, 1);
select tests.expect_rows($$delete from posts where city_id = 'seoul'$$, 1);
select tests.logout();
-- 대시보드·서비스 키(auth.uid() 없음)는 그대로
select tests.expect_rows(pg_temp.post('atlantis'), 1);
rollback;
