-- 20270101100000_residence_country: 1년에 한 번, 처음 14일 안에는 한 번 더. 화면이 나가기 전에는 아무도 못 부름
begin;
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('op');
update auth.users set raw_app_meta_data = '{"admin": true}' where id = tests.id('op');
create function pg_temp.r(name text) returns text language sql as $$
  select concat_ws('/', residence_country, residence_changes) from public.profiles where id = tests.id(name) $$;
create function pg_temp.age(name text, d interval) returns void language sql as $$
  update public.profiles set residence_set_at = now() - d where id = tests.id(name) $$;

-- 막혀야 함: 아직은 로그인해도 못 부르고, 칸을 직접 쓰지도 못함
select tests.login_anon();
select tests.expect_error($$select public.set_residence_country('KR')$$, '42501');
select tests.login(tests.id('alice'));
select tests.expect_error($$select public.set_residence_country('KR')$$, 'permission denied for function');
select tests.expect_error($$update profiles set residence_country = 'KR' where id = tests.id('alice')$$, 'permission denied');
select tests.logout();
select tests.ok(not has_function_privilege('authenticated', 'public.admin_set_residence_country(uuid, text)', 'EXECUTE'), '운영자 함수도 아직 닫힘');

-- 여기부터는 화면을 올릴 때처럼 권한을 준 뒤의 규칙
grant execute on function public.set_residence_country(text), public.admin_set_residence_country(uuid, text) to authenticated;
select tests.login(tests.id('alice'));
select tests.expect_error(format('select public.set_residence_country(%L)', c), '^invalid_country$') from unnest(array['kr', 'KOR', '', null]) c;
select public.set_residence_country('KR');
select tests.logout();
select tests.ok(pg_temp.r('alice') = 'KR/0' and pg_temp.r('bob') = '0', '처음 정하기는 바꾼 횟수 0, 남은 그대로');

-- 14일 안에는 한 번 더, 두 번째는 막힘. 같은 나라는 아무 일 없음
select pg_temp.age('alice', '13 days');
select tests.login(tests.id('alice'));
select public.set_residence_country('JP');
select tests.expect_error($$select public.set_residence_country('KR')$$, '^residence_cooldown$');
select public.set_residence_country('JP'); -- 지금과 같은 나라
select tests.logout();
select tests.ok(pg_temp.r('alice') = 'JP/1', '실수 고치기 한 번: ' || pg_temp.r('alice'));
-- 1년: 하루 모자라면 막히고, 지나면 됨. 바꾼 뒤에는 14일 자유가 다시 생기지 않음
select pg_temp.age('alice', interval '1 year' - interval '1 day');
select tests.login(tests.id('alice'));
select tests.expect_error($$select public.set_residence_country('KR')$$, '^residence_cooldown$');
select tests.logout();
select pg_temp.age('alice', '1 year');
select tests.login(tests.id('alice'));
select public.set_residence_country('KR');
select tests.expect_error($$select public.set_residence_country('JP')$$, '^residence_cooldown$');
select tests.logout();
-- 처음 정하고 14일이 지나면 1년을 기다림
select tests.login(tests.id('bob'));
select public.set_residence_country('TH');
select tests.logout();
select pg_temp.age('bob', '14 days');
select tests.login(tests.id('bob'));
select tests.expect_error($$select public.set_residence_country('KR')$$, '^residence_cooldown$');
-- 운영자만 예외로 고침
select tests.expect_error($$select public.admin_set_residence_country(tests.id('bob'), 'KR')$$, 'not_admin');
select tests.login(tests.id('op'));
select public.admin_set_residence_country(tests.id('bob'), 'KR');
select tests.expect_error($$select public.admin_set_residence_country(gen_random_uuid(), 'KR')$$, 'user not found');
select tests.expect_error($$select public.admin_set_residence_country(tests.id('bob'), 'Korea')$$, 'check constraint');
select tests.logout();
select tests.ok(pg_temp.r('bob') = 'KR/1', '운영자가 고침: ' || pg_temp.r('bob'));
-- 내 데이터 내보내기에 들어감
select tests.login(tests.id('alice'));
select tests.ok(public.export_my_data() -> 'profile' ->> 'residence_country' = 'KR' and public.export_my_data() -> 'profile' ? 'residence_set_at', '내보내기에 거주 국가');
select tests.logout();
rollback;
