-- 20270101090000_private_travel_badges: 여행 기록을 숨기면 방문 칭호도 숨고, 끄면 돌아옴
begin;
create function pg_temp.b(name text) returns jsonb language sql as $$ select (select jsonb_agg(x order by x) from jsonb_array_elements_text(badges) x) from public.profiles where id = tests.id(name) $$;
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code) values
  ('seoul', 'Seoul', 37.5, 127, 'Asia/Seoul', 'KR', 'KRW'), ('tokyo', 'Tokyo', 35.7, 139.7, 'Asia/Tokyo', 'JP', 'JPY'), ('bangkok', 'Bangkok', 13.7, 100.5, 'Asia/Bangkok', 'TH', 'THB');
select tests.create_user('alice'), tests.create_user('bob');
insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'tip', '글');
insert into visits (user_id, city_id) select tests.id('alice'), c from unnest(array['seoul', 'tokyo', 'bangkok']) c;
insert into visits (user_id, city_id) values (tests.id('bob'), 'seoul');
select tests.ok(pg_temp.b('alice') = '["first_step", "globe_trotter", "traveler"]', '준비: ' || pg_temp.b('alice')::text);

-- 켜면 방문 칭호만 빠짐, 남의 것은 그대로 (설정 화면 모양)
select tests.login(tests.id('alice'));
select tests.expect_rows($$update profiles set is_private_log = true where id = tests.id('alice')$$, 1);
select tests.logout();
select tests.ok(pg_temp.b('alice') = '["first_step"]' and pg_temp.b('bob') = '["traveler"]', '방문 칭호만 빠짐');
-- 숨긴 동안 새로 방문하거나 글을 써도 안 돌아옴
insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'tip', '글2');
select tests.ok(pg_temp.b('alice') = '["first_step"]', '숨긴 동안 다시 지급하지 않음');
-- 끄면 방문 기록대로 돌아옴
select tests.login(tests.id('alice'));
select tests.expect_rows($$update profiles set is_private_log = false where id = tests.id('alice')$$, 1);
select tests.logout();
select tests.ok(pg_temp.b('alice') = '["first_step", "globe_trotter", "traveler"]', '끄면 돌아옴');

-- 숨긴 채 첫 방문을 하면 끌 때 받음. 방문이 없는 사람은 켰다 꺼도 안 생김
select tests.create_user('carol'), tests.create_user('dave');
update profiles set is_private_log = true where id in (tests.id('carol'), tests.id('dave'));
insert into visits (user_id, city_id) values (tests.id('carol'), 'seoul');
select tests.ok(not (select badges ? 'traveler' from profiles where id = tests.id('carol')), '숨긴 채 방문하면 칭호가 안 보임');
update profiles set is_private_log = false where id in (tests.id('carol'), tests.id('dave'));
select tests.ok(pg_temp.b('carol') = '["traveler"]' and pg_temp.b('dave') is null, '끌 때 방문한 사람만 받음');
-- 남의 설정은 못 바꿈
select tests.login(tests.id('bob'));
select tests.expect_rows($$update profiles set is_private_log = true where id = tests.id('alice')$$, 0);
select tests.logout();
rollback;
