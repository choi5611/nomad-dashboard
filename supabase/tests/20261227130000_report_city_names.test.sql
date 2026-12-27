-- 20261227130000_report_city_names: 발견 도시(priority 3) 이름 신고. 작성자는 발견한 사람, 사본은 이름·나라·좌표,
--   내가 발견한 도시·운영 도시·없는 도시는 안 됨, 같은 도시 한 번, 하루 한도는 다른 신고와 같이 셈
begin;

create function pg_temp.city(name text) returns uuid language sql as $$ select id from public.cities where cities.name = city.name $$;
create function pg_temp.report(target uuid) returns text language sql as $$
  select format('insert into reports (target_type, target_id, reason) values (%L, %L, %L)', 'city', target, 'spam')
$$;

-- 준비 (postgres): bob이 발견한 도시, 발견자 없는 발견 도시, 운영 도시, alice가 발견한 도시
select tests.create_user('alice'), tests.create_user('bob');
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code, priority, discoverer_id) values
  ('bob-spot', 'Bob Spot', 1, 1, 'UTC', 'KR', 'KRW', 3, tests.id('bob')),
  ('no-owner-spot', 'No Owner Spot', 2, 2, 'UTC', 'KR', 'KRW', 3, null),
  ('big-city', 'Big City', 3, 3, 'UTC', 'KR', 'KRW', 2, null),
  ('alice-spot', 'Alice Spot', 4, 4, 'UTC', 'KR', 'KRW', 3, tests.id('alice'));

-- 되어야 함: 발견 도시 신고 → 작성자는 발견한 bob, 사본은 그때의 이름·나라·좌표
select tests.login(tests.id('alice'));
select tests.expect_rows(pg_temp.report(pg_temp.city('bob-spot')), 1);
select tests.expect_rows(pg_temp.report(pg_temp.city('no-owner-spot')), 1);
select tests.logout();
select tests.ok((select target_user_id = tests.id('bob') and reporter_id = tests.id('alice')
  and snapshot ->> 'display_name' = 'Bob Spot' and snapshot ->> 'country_code' = 'KR' and (snapshot ->> 'lat')::float = 1
  from reports where target_id = pg_temp.city('bob-spot')), '발견한 사람·이름·나라·좌표');
select tests.ok((select target_user_id is null and snapshot ->> 'name' = 'no-owner-spot' from reports where target_id = pg_temp.city('no-owner-spot')), '발견자 없는 도시도 신고됨');
-- 이름을 바꿔도 신고 사본은 그대로 (postgres)
update cities set display_name = 'Renamed' where name = 'bob-spot';
select tests.ok((select snapshot ->> 'display_name' from reports where target_id = pg_temp.city('bob-spot')) = 'Bob Spot', '사본은 신고 때 이름');

-- 막혀야 함: 같은 도시 두 번, 내가 발견한 도시, 운영 도시, 없는 도시, 칸을 직접 채우기, 로그인 안 함
select tests.login(tests.id('alice'));
select tests.expect_error(pg_temp.report(pg_temp.city('bob-spot')), '23505');
select tests.expect_error(pg_temp.report(pg_temp.city('alice-spot')), 'report_self');
select tests.expect_error(pg_temp.report(pg_temp.city('big-city')), 'row-level security');
select tests.expect_error(pg_temp.report(gen_random_uuid()), 'row-level security');
select tests.expect_error(format('insert into reports (target_type, target_id, reason, target_user_id) values (%L, %L, %L, %L)', 'city', pg_temp.city('alice-spot'), 'spam', tests.id('bob')), '42501');
select tests.login_anon();
select tests.expect_error(pg_temp.report(pg_temp.city('alice-spot')), '42501');
select tests.logout();

-- 하루 한도는 다른 신고와 같이 셈: bob이 다른 신고 20개를 채운 것으로 (postgres) → 도시 신고도 거부
insert into reports (reporter_id, target_type, target_id, reason) select tests.id('bob'), 'user', gen_random_uuid(), 'spam' from generate_series(1, 20);
select tests.login(tests.id('bob'));
select tests.expect_error(pg_temp.report(pg_temp.city('alice-spot')), 'rate_limited:reports');
select tests.logout();

-- 틀린 종류는 여전히 거부 (postgres도)
select tests.expect_error(format('insert into reports (target_type, target_id, reason) values (%L, %L, %L)', 'town', gen_random_uuid(), 'spam'), 'reports_target_type_check');

rollback;
