-- 20261227120000_visited_discovered_cities: 발견 도시(priority 3) 중 방문 기록이 있는 것만, 여행 기록을 숨긴 사람의 방문은 안 셈 (본인은 셈)
begin;

select tests.create_user('alice'), tests.create_user('bob');
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code, priority) values
  ('visited-spot', 'Visited Spot', 1, 1, 'UTC', 'KR', 'KRW', 3),
  ('empty-spot', 'Empty Spot', 2, 2, 'UTC', 'KR', 'KRW', 3),
  ('hidden-spot', 'Hidden Spot', 3, 3, 'UTC', 'KR', 'KRW', 3),
  ('big-city', 'Big City', 4, 4, 'UTC', 'KR', 'KRW', 2);
-- alice는 공개, bob은 여행 기록을 숨김
update profiles set is_private_log = true where id = tests.id('bob');
insert into visits (user_id, city_id) values
  (tests.id('alice'), 'visited spot'), (tests.id('alice'), 'big city'), (tests.id('bob'), 'hidden spot');

create function pg_temp.spots() returns text language sql as $$
  select coalesce(string_agg(s, ',' order by s), '') from public.visited_discovered_cities() s
$$;

-- 로그인 안 한 사람·다른 사람: 공개 방문이 있는 발견 도시만 (주요 도시·방문 없는 도시·숨긴 방문은 빠짐)
select tests.login_anon();
select tests.ok(pg_temp.spots() = 'Visited Spot', '로그인 안 함: Visited Spot만');
select tests.login(tests.id('alice'));
select tests.ok(pg_temp.spots() = 'Visited Spot', 'alice: 숨긴 bob 방문은 안 보임');
-- 숨긴 본인은 자기 방문이 보임
select tests.login(tests.id('bob'));
select tests.ok(pg_temp.spots() = 'Hidden Spot,Visited Spot', 'bob: 자기 방문은 보임');
select tests.logout();

rollback;
