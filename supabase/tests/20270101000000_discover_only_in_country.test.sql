-- 20270101000000_discover_only_in_country: 새 도시 등록(개척자·+100 XP)은 서버가 정한 접속 국가의 도시만
begin;

select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
update profiles set country_code = 'KR', xp = 0 where id = tests.id('alice');
update profiles set country_code = 'JP', xp = 0 where id = tests.id('bob');
update profiles set xp = 0 where id = tests.id('carol'); -- 나라를 모름 (VPN 조회 실패 등)
create function pg_temp.city(slug text, cc text) returns text language sql as $$
  select format('insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority) values (%L, %L, 10, 10, %L, ''UTC'', ''USD'', 3)', slug, slug, cc)
$$;

-- 막혀야 함: 다른 나라, 소문자 나라 코드, 나라를 모르는 사람
select tests.login(tests.id('alice'));
select tests.expect_error(pg_temp.city('far-1', 'JP'), 'city discovery outside current country');
select tests.expect_error(pg_temp.city('far-2', 'kr'), 'city discovery outside current country');
select tests.login(tests.id('carol'));
select tests.expect_error(pg_temp.city('unknown-1', 'KR'), 'city discovery outside current country');
select tests.logout();
select tests.ok(not exists (select 1 from cities where name in ('far-1', 'far-2', 'unknown-1')), '막힌 도시는 안 남음');
select tests.ok((select bool_and(xp = 0 and not coalesce(badges, '[]') ? 'pioneer') from profiles where id in (tests.id('alice'), tests.id('carol'))), '막히면 XP·개척자 없음');

-- 되어야 함: 그 나라에 있으면 등록되고 개척자·+100 (막힌 시도는 하루 3곳에 안 들어감)
select tests.login(tests.id('alice'));
select tests.expect_rows(pg_temp.city('near-' || i, 'KR'), 1) from generate_series(1, 3) i;
-- 회귀: 하루 3곳 한도는 그대로, 한도를 넘은 사람도 다른 나라면 나라 이유를 받음
select tests.expect_error(pg_temp.city('near-4', 'KR'), 'daily city discovery limit');
select tests.expect_error(pg_temp.city('far-3', 'JP'), 'city discovery outside current country');
select tests.logout();
select tests.ok((select xp = 300 and badges ? 'pioneer' from profiles where id = tests.id('alice')), '등록 3곳 → +300, 개척자');
select tests.ok((select bool_and(discoverer_id = tests.id('alice') and priority = 3 and not is_official) from cities where name like 'near-%'), '회귀: 발견자·비공식·priority 3은 서버가 정함');

-- 나라를 옮기면 새 나라에서 등록되고 전 나라는 막힘 / 남의 나라는 상관없음
update profiles set country_code = 'KR' where id = tests.id('bob');
select tests.login(tests.id('bob'));
select tests.expect_error(pg_temp.city('moved-1', 'JP'), 'city discovery outside current country');
select tests.expect_rows(pg_temp.city('moved-2', 'KR'), 1);
select tests.logout();

-- 서비스 키·대시보드로 넣는 공식 도시는 제한 없음
select tests.expect_rows(pg_temp.city('official-1', 'BR'), 1);

rollback;
