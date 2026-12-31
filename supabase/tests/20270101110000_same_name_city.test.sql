-- 20270101110000_same_name_city: 이름이 같은 다른 나라 도시
begin;
select tests.create_user('alice'), tests.create_user('admin');
update auth.users set raw_app_meta_data = '{"admin": true}' where id = tests.id('admin');
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('san-jose', 'San Jose', 37.34, -121.89, 'America/Los_Angeles', 'US', 'USD');
create function pg_temp.sug(name text, lat float8, lng float8, cc text) returns text language sql as $$
  select format('select public.suggest_city(%L, %s, %s, %L, ''UTC'', ''USD'')', name, lat, lng, cc) $$;
create function pg_temp.ok(cc text, link text) returns text language sql as $$
  select format('select public.admin_handle_city_suggestion(%L, true, ''San Jose'', ''산호세'', %L)', (select id from public.city_suggestions where country_code = cc), link) $$;
alter function pg_temp.ok(text, text) security definer;

-- 막혀야 함: 같은 나라 같은 이름(멀어도, 대소문자 달라도), 다른 나라라고 해도 같은 자리
select tests.login(tests.id('alice'));
select tests.expect_error(pg_temp.sug('san jose', 30, -100, 'US'), '^city_exists$');
select tests.expect_error(pg_temp.sug('Other', 37.3, -121.9, 'MX'), '^city_exists$');
-- 되어야 함: 다른 나라의 같은 이름. 내가 건의한 이름도 나라가 다르면 또 됨
select tests.expect_rows(pg_temp.sug('San Jose', 9.93, -84.08, 'CR'), 1);
select tests.expect_rows(pg_temp.sug('San Jose', -34.33, -56.71, 'UY'), 1);
select tests.expect_error(pg_temp.sug('San Jose', 11, -85, 'CR'), '^already_suggested$');
select tests.expect_error(pg_temp.ok('CR', 'San Jose (CR)'), 'not_admin');

-- 승인: 이름을 안 고치거나 대소문자만 바꾸면 막히고(글이 섞임), 고치면 됨
select tests.login(tests.id('admin'));
select tests.expect_error(pg_temp.ok('CR', null), '^city_name_taken$');
select tests.expect_error(pg_temp.ok('CR', ' SAN JOSE '), '^city_name_taken$');
select tests.expect_error(pg_temp.ok('CR', repeat('a', 61)), 'check constraint');
select tests.expect_rows(pg_temp.ok('CR', ' San Jose (CR) '), 1);
select tests.logout();
select tests.ok((select name = 'san-jose-(cr)' and names ->> 'ko' = '산호세' and lat = 9.93 from cities where display_name = 'San Jose (CR)' and country_code = 'CR'), '고친 이름으로 핀');
select tests.ok((select array_agg(country_code) from city_suggestions) = array['UY'], '이름이 같은 다른 나라의 건의는 남음');
-- 엣지: 빈칸이면 건의된 이름 (지금 화면처럼 안 넘겨도)
update city_suggestions set display_name = 'San Jose de Mayo';
select tests.login(tests.id('admin'));
select tests.expect_rows(pg_temp.ok('UY', '  '), 1);
select tests.login_anon();
select tests.expect_error($$select public.admin_handle_city_suggestion(gen_random_uuid(), false)$$, 'permission denied');
select tests.logout();
select tests.ok(exists (select 1 from cities where display_name = 'San Jose de Mayo'), '빈칸이면 건의된 이름 그대로');
rollback;
