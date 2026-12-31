-- 20270101010000_city_suggestions: 핀은 운영자만, 사용자는 건의. 개척자 → 트래블러(첫 방문 인증)
begin;

select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('admin'), tests.create_user('sus');
update auth.users set raw_app_meta_data = '{"admin": true}' where id = tests.id('admin');
insert into account_sanctions (user_id, reason) values (tests.id('sus'), 'spam');
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code, priority) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW', 1);
create function pg_temp.sug(name text, lat float8, lng float8 default 135, cc text default 'JP', tz text default 'Asia/Tokyo', cur text default 'JPY', names text default '{}') returns text language sql as $$
  select format('select public.suggest_city(%L, %s, %s, %L, %L, %L, %L)', name, lat, lng, cc, tz, cur, names)
$$;

-------------------------------------------------------------------------------
-- 막혀야 함: 사용자가 핀을 직접 만들기, 건의 표를 직접 읽고 쓰기, 비로그인·운영자 아님
-------------------------------------------------------------------------------
select tests.login(tests.id('alice'));
select tests.expect_error($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority) values ('x', 'X', 1, 1, 'KR', 'UTC', 'KRW', 3)$$, 'permission denied for table cities');
select tests.expect_error($$select * from city_suggestions$$, 'permission denied');
select tests.expect_error($$insert into city_suggestions (user_id, display_name, lat, lng, country_code, timezone, currency_code) values (auth.uid(), 'x', 1, 1, 'KR', 'UTC', 'KRW')$$, 'permission denied');
select tests.expect_error($$select * from admin_city_suggestions()$$, 'not_admin');
select tests.expect_error($$select admin_handle_city_suggestion(gen_random_uuid(), true, 'a', 'b')$$, 'not_admin');
select tests.login_anon();
select tests.expect_error(pg_temp.sug('Nara', 34.68), 'permission denied');
select tests.expect_error($$select * from admin_city_suggestions()$$, 'permission denied');
select tests.login(tests.id('sus'));
select tests.expect_error(pg_temp.sug('Nara', 34.68), '^suspended$');

-- 엣지: 이미 있는 도시(이름·근처), 잘못된 값
select tests.login(tests.id('alice'));
select tests.expect_error(pg_temp.sug('Seoul 2', 37.6, 127.05, 'KR'), 'city_exists');
select tests.expect_error(pg_temp.sug('seoul', 10, 10, 'KR'), 'city_exists');
select tests.expect_error(pg_temp.sug('   ', 1), 'display_name_check');
select tests.expect_error(pg_temp.sug(repeat('b', 61), 1), 'display_name_check');
select tests.expect_error(pg_temp.sug('Up', 91), 'lat_check');
select tests.expect_error(pg_temp.sug('Side', 1, 181), 'lng_check');
select tests.expect_error(pg_temp.sug('Low', 1, 1, 'jp'), 'country_code_check');
select tests.expect_error(pg_temp.sug('Zone', 1, 1, 'JP', 'Mars/Base'), 'time zone');
select tests.expect_error(pg_temp.sug('Cur', 1, 1, 'JP', 'UTC', 'yen'), 'currency_code_check');

-------------------------------------------------------------------------------
-- 되어야 함: 건의 → 하루 3곳 → 운영자에게 묶여 보임
-------------------------------------------------------------------------------
select tests.expect_rows(pg_temp.sug('Nara (Nara, Japan)', 34.6851, 135.8048, 'JP', 'Asia/Tokyo', 'JPY', '{"ko":" 나라 ","en":5,"fr":"Nara","x":{}}'), 1);
select tests.expect_error(pg_temp.sug('Nara (Nara, Japan)', 34.6851, 135.8048), 'already_suggested');
select tests.expect_error(pg_temp.sug('Nara City', 34.7, 135.8), 'already_suggested'); -- 이름만 바꿔 같은 곳
select tests.expect_rows(pg_temp.sug('Two', 20), 1);
select tests.expect_rows(pg_temp.sug('Three', 21, 135, 'JP', 'Asia/Tokyo', 'JPY', '[1]'), 1);
select tests.expect_error(pg_temp.sug('Four', 22), 'suggestion_limit');
select tests.ok(jsonb_array_length(export_my_data() -> 'city_suggestions') = 3 and export_my_data() ? 'discovered_cities', '내 데이터 내보내기에 내 건의');
select tests.login(tests.id('bob'));
select tests.expect_rows(pg_temp.sug('Nara (Nara, Japan)', 34.6851, 135.8048), 1);
select tests.ok(jsonb_array_length(export_my_data() -> 'city_suggestions') = 1, '남의 건의는 안 나옴');
select tests.logout();
select tests.ok((select names = '{"ko":"나라"}' from city_suggestions where user_id = tests.id('alice') and display_name like 'Nara%'), '보일 이름은 한국어·영어 글자만');

select tests.login(tests.id('admin'));
select tests.ok((select array_agg(display_name || suggest_count order by suggest_count desc, first_at, display_name) from admin_city_suggestions()) = array['Nara (Nara, Japan)2', 'Three1', 'Two1'], '같은 곳은 묶고 많이 건의한 순');
select tests.ok((select display_name like 'Nara%' from admin_city_suggestions() limit 1), '많이 건의한 곳이 맨 위');
create temp table pick on commit drop as select id, display_name from admin_city_suggestions();

-- 승인: 보일 이름 필수, 핀 생성, 같은 곳의 건의가 함께 지워짐
select tests.expect_error(format('select admin_handle_city_suggestion(%L, true, ''Nara'', ''  '')', (select id from pick where display_name like 'Nara%')), 'name_required');
select tests.expect_error(format('select admin_handle_city_suggestion(%L, true)', (select id from pick where display_name like 'Nara%')), 'name_required');
select tests.expect_rows(format('select admin_handle_city_suggestion(%L, true, '' Nara '', ''나라'')', (select id from pick where display_name like 'Nara%')), 1);
select tests.expect_error(format('select admin_handle_city_suggestion(%L, true, ''Nara'', ''나라'')', (select id from pick where display_name like 'Nara%')), 'already_handled');
-- 거절: 핀 없이 지우기만
select tests.expect_rows(format('select admin_handle_city_suggestion(%L, false)', (select id from pick where display_name = 'Two')), 1);
select tests.logout();
select tests.ok((select name = 'nara-(nara,-japan)' and names = '{"en":"Nara","ko":"나라"}' and priority = 2 and is_official and discoverer_id is null
  and country_code = 'JP' and timezone = 'Asia/Tokyo' and currency_code = 'JPY' from cities where display_name = 'Nara (Nara, Japan)'), '승인한 핀');
select tests.ok(not exists (select 1 from cities where display_name = 'Two'), '거절은 핀 없음');
select tests.ok((select array_agg(display_name) from city_suggestions) = array['Three'], '처리한 건의만 지워짐 (다른 사람의 같은 곳 포함)');
select tests.ok((select coalesce(xp, 0) = 0 and not coalesce(badges, '[]') ? 'pioneer' from profiles where id = tests.id('admin')), '운영자가 핀을 만들어도 XP·칭호 없음');
-- 엣지: 건의 뒤에 그 자리에 도시가 생겼으면 승인 막힘
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('near', 'Near', 21.01, 135.01, 'UTC', 'JP', 'JPY');
select tests.login(tests.id('admin'));
select tests.expect_error(format('select admin_handle_city_suggestion(%L, true, ''T'', ''티'')', (select id from pick where display_name = 'Three')), 'city_exists');
select tests.logout();
-- 탈퇴하면 건의도 지워짐
delete from profiles where id = tests.id('alice');
select tests.ok(not exists (select 1 from city_suggestions), '계정이 지워지면 건의도 지워짐');

-------------------------------------------------------------------------------
-- 트래블러: 첫 방문 인증, 중복 없음, 나라 확인 전 방문은 안 셈
-------------------------------------------------------------------------------
insert into visits (user_id, city_id, created_at) values (tests.id('admin'), 'seoul', '2026-12-20 12:00+09');
select tests.ok(not (select coalesce(badges, '[]') ? 'traveler' from profiles where id = tests.id('admin')), '나라 확인 전 방문은 안 셈');
update profiles set country_code = 'KR' where id = tests.id('bob');
select tests.login(tests.id('bob'));
insert into visits (user_id, city_id) values (tests.id('bob'), 'seoul');
select tests.logout();
select tests.ok((select badges = '["traveler"]' from profiles where id = tests.id('bob')), '첫 방문 인증 → 트래블러');

rollback;
