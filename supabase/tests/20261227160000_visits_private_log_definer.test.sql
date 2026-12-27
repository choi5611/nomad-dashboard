-- 20261227160000_visits_private_log_definer: 방문 기록 읽기 규칙이 남의 is_private_log 칸 권한 없이도 그대로 동작 (D-27 3단계 대비)
--   본인 것은 다, 남의 것은 여행 기록을 숨기지 않은 사람 것만. 3단계처럼 profiles 설정 칸 읽기 권한을 줄인 뒤에도 같아야 함
begin;

select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code, priority) values
  ('open-spot', 'Open Spot', 1, 1, 'UTC', 'KR', 'KRW', 3), ('hidden-spot', 'Hidden Spot', 2, 2, 'UTC', 'KR', 'KRW', 3);
update profiles set is_private_log = true where id = tests.id('bob');
insert into visits (user_id, city_id) values (tests.id('alice'), 'open spot'), (tests.id('bob'), 'hidden spot');

create function pg_temp.seen() returns text language sql as $$
  select coalesce(string_agg(city_id, ',' order by city_id), '') from public.visits
$$;
create function pg_temp.check_all(label text) returns void language plpgsql as $$
begin
  perform tests.login_anon();
  perform tests.ok(pg_temp.seen() = 'open spot', label || ' 비로그인: 공개 기록만, ' || pg_temp.seen());
  perform tests.login(tests.id('carol'));
  perform tests.ok(pg_temp.seen() = 'open spot', label || ' 남: 숨긴 bob 기록은 0줄, ' || pg_temp.seen());
  perform tests.ok((select count(*) from public.visited_discovered_cities() s where s = 'Hidden Spot') = 0, label || ' 남: 숨긴 방문 도시 핀 없음');
  perform tests.login(tests.id('bob'));
  perform tests.ok(pg_temp.seen() = 'hidden spot,open spot', label || ' 숨긴 본인: 자기 것도 보임, ' || pg_temp.seen());
  perform tests.logout();
end $$;

select pg_temp.check_all('지금');

-- 3단계처럼 설정 칸(is_private_log 등)을 남이 못 읽게 줄여도 같음 (예전 정책이면 여기서 권한 오류)
revoke select on public.profiles from anon, authenticated;
grant select (id, username, avatar_url, bio, xp, badges, created_at, country_code, country_since, signup_country, country_changes)
  on public.profiles to anon, authenticated;
select tests.login(tests.id('carol'));
select tests.expect_error($$select is_private_log from public.profiles$$, '42501');
select tests.logout();
select pg_temp.check_all('칸 권한 줄인 뒤');
-- 칸을 줄인 뒤에도 프로필 정책이 숨긴 사람의 기록은 같이 숨김 (정의자 함수가 프로필 정책을 건너뛰지 않게)
create policy test_hide_alice on profiles as restrictive for select using (id <> tests.id('alice'));
select tests.login(tests.id('carol'));
select tests.ok(pg_temp.seen() = '', '프로필이 숨겨진 alice 기록도 숨김: ' || pg_temp.seen());
select tests.login(tests.id('alice'));
select tests.ok(pg_temp.seen() = 'open spot', 'alice 본인은 그대로: ' || pg_temp.seen());
select tests.logout();

rollback;
