-- 20270101200000_free_empty_city: 글 저장이 실패해 빈 채 남은 내 도시는 다음 등록 때 치워지고 하루 3곳을 안 깎음
begin;
select tests.create_user(n) from unnest(array['alice', 'bob']) n;
create function pg_temp.reg(nm text, n float8) returns void language sql as $$ select public.register_city(nm, n, n, 'KR', 'Asia/Seoul', 'KRW') $$;
create function pg_temp.left_cities() returns text language sql as $$ select string_agg(display_name, ',' order by display_name) from public.cities where display_name like 'Fe %' $$;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code, priority, is_official, discoverer_id, created_at) values
  ('fe-official', 'Fe Official', 40, 40, 'UTC', 'KR', 'KRW', 2, true, tests.id('alice'), now() - interval '2 days'); -- 운영자가 핀으로 올린 것

select tests.login(tests.id('bob'));
select pg_temp.reg('Fe Bob', 50);
select tests.logout();
select tests.login(tests.id('alice'));
select pg_temp.reg('Fe Empty', 1), pg_temp.reg('Fe Post', 2), pg_temp.reg('Fe Chat', 3);
-- 1분 안에는 안 치움 (지금 첫 글을 쓰는 중일 수 있음) → 하루 한도 그대로
select tests.expect_error($$select pg_temp.reg('Fe New', 4)$$, '^city_limit$');
select tests.logout();
-- 남이 쓴 글·채팅만 있어도 안 지워야 함
insert into public.posts (author_id, city_id, category, content) values (tests.id('bob'), 'fe post', 'tip', '글');
insert into public.messages (author_id, city_id, content) values (tests.id('bob'), 'fe chat', '채팅');
update public.cities set created_at = now() - interval '2 minutes' where display_name like 'Fe %' and not is_official;

select tests.login(tests.id('alice'));
select pg_temp.reg('Fe New', 4);
select tests.logout();
select tests.ok(pg_temp.left_cities() = 'Fe Bob,Fe Chat,Fe New,Fe Official,Fe Post', '내 빈 도시만 사라짐 (남의 빈 도시·글·채팅 있는 도시·핀은 그대로): ' || pg_temp.left_cities());

-- 방문만 있어도 안 지움
insert into public.visits (user_id, city_id) values (tests.id('bob'), 'fe new');
update public.cities set created_at = now() - interval '2 minutes' where display_name = 'Fe New';
select tests.login(tests.id('alice'));
select tests.expect_error($$select pg_temp.reg('Fe More', 5)$$, '^city_limit$');
select tests.logout();
select tests.ok(pg_temp.left_cities() like '%Fe New%', '방문 기록이 있는 도시는 남음');
rollback;
