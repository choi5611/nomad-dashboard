-- 20270101190000_register_city: 핀 없는 도시의 첫 글·채팅 때 등록
begin;
select tests.create_user(n) from unnest(array['alice', 'bob', 'sus']) n;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values
  ('reg-seoul', 'Reg Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW');
create function pg_temp.reg(nm text, lat float8, lng float8, cc text default 'KR', tz text default 'Asia/Seoul', cur text default 'KRW') returns void
  language sql as $$ select public.register_city(nm, lat, lng, cc, tz, cur) $$;
create temp table xp0 on commit drop as select xp, badges from public.profiles where id = tests.id('alice');

select tests.login(tests.id('alice'));
-- 등록 전에는 글·채팅이 막히고, 등록하면 됨 (강릉)
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'gangneung (gangwon-do, south korea)', 'tip', '글')$$, '^unknown city$');
select pg_temp.reg('Gangneung (Gangwon-do, South Korea)', 37.75, 128.9);
select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'gangneung (gangwon-do, south korea)', 'tip', '글')$$, 1);
select tests.expect_rows($$insert into messages (author_id, city_id, content) values (tests.id('alice'), 'gangneung (gangwon-do, south korea)', '채팅')$$, 1);
select tests.logout();
select tests.ok((select priority = 3 and not is_official and discoverer_id = tests.id('alice') and name = 'gangneung-(gangwon-do,-south-korea)' and names = '{}'
  from public.cities where display_name = 'Gangneung (Gangwon-do, South Korea)'), '작은 도시로, 등록한 사람이 남음');
select tests.ok((select p.badges is not distinct from x.badges or not coalesce(p.badges, '[]') ?| array['pioneer', 'traveler'] from public.profiles p, xp0 x where p.id = tests.id('alice'))
  and (select count(*) = 0 from public.visits where user_id = tests.id('alice')), '개척자·트래블러 없음');

-- 이미 있으면 조용히 끝남 (다른 사람이 먼저 등록, 대소문자)
select tests.login(tests.id('bob'));
select pg_temp.reg('gangneung (Gangwon-do, South Korea)', 37.75, 128.9), pg_temp.reg('Reg Seoul', 37.5665, 126.978);
-- 막혀야 함: 15km 안 다른 이름, 다른 나라의 같은 이름, 잘못된 값
select tests.expect_error($$select pg_temp.reg('Gangnam', 37.5, 127.03)$$, '^city_exists$');
select tests.expect_error($$select pg_temp.reg('Reg Seoul', 9.9, -84, 'CR')$$, '^city_name_taken$');
select tests.expect_error($$select pg_temp.reg('Bad1', 10, 10, 'kr')$$, '^invalid city$');
select tests.expect_error($$select pg_temp.reg('Bad2', 10, 10, 'KR', 'Asia/Seoul', 'won')$$, '^invalid city$');
select tests.expect_error($$select pg_temp.reg('Bad3', 10, 10, 'KR', 'Mars/Base')$$, 'time zone');
select tests.expect_error($$select pg_temp.reg('Bad4', 95, 10)$$, 'cities_coords_check');
select tests.expect_error(format('select pg_temp.reg(%L, 10, 10)', repeat('x', 61)), 'cities_');
select tests.expect_error($$select pg_temp.reg(' ', 10, 10)$$, 'cities_');
select tests.expect_error($$insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('x', 'x', 1, 1, 'UTC', 'KR', 'KRW')$$, 'permission denied');
-- 하루 3곳. 이미 있는 도시는 세지 않고 계속 됨
select pg_temp.reg('B1', 1, 1), pg_temp.reg('B2', 2, 2), pg_temp.reg('B3', 3, 3);
select tests.expect_error($$select pg_temp.reg('B4', 4, 4)$$, '^city_limit$');
select pg_temp.reg('B1', 1, 1);
insert into posts (author_id, city_id, category, content) values (tests.id('bob'), 'b1', 'tip', '글'); -- 빈 도시는 치워지므로 (20270101200000)
select tests.logout();
select tests.ok((select count(*) = 3 from public.cities where discoverer_id = tests.id('bob')), '막힌 것은 안 남음');
update public.cities set created_at = now() - interval '25 hours' where display_name = 'B1';
select tests.login(tests.id('bob'));
select pg_temp.reg('B4', 4, 4);
select tests.ok((select jsonb_array_length(j -> 'discovered_cities') = 4 from public.export_my_data() j), '내보내기에 등록한 도시');

-- 비로그인·정지 중은 안 됨
select tests.login_anon();
select tests.expect_error($$select public.register_city('C1', 20, 20, 'KR', 'Asia/Seoul', 'KRW')$$, 'permission denied');
select tests.logout();
insert into public.account_sanctions (user_id, reason) values (tests.id('sus'), 'spam');
select tests.login(tests.id('sus'));
select tests.expect_error($$select pg_temp.reg('S1', 30, 30)$$, 'suspended');
select tests.logout();
rollback;
