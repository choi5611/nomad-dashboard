-- 20261225100000_get_my_profile: 로그인한 사람은 자기 프로필 한 줄만(설정 칸 포함), 비로그인은 못 부름.
--   나중에 설정 칸의 SELECT 권한을 줄여도(D-27 3단계) 이 함수로는 계속 읽히는지 미리 확인
begin;

select tests.create_user('alice'), tests.create_user('bob');
update profiles set is_private_log = true, is_stealth_mode = true where id = tests.id('alice');

select tests.ok(not has_function_privilege('anon', 'public.get_my_profile()', 'execute')
  and has_function_privilege('authenticated', 'public.get_my_profile()', 'execute'), 'get_my_profile: 로그인 사용자만 실행');
select tests.ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'public.get_my_profile()'::regprocedure),
  'get_my_profile: security definer · search_path ''''');

-- 막혀야 함: 비로그인
select tests.login_anon();
select tests.expect_error($$select * from public.get_my_profile()$$, '42501');
select tests.logout();

-- 로그인: 자기 줄 하나, 설정 칸까지
select tests.login(tests.id('alice'));
select tests.expect_rows($$select * from public.get_my_profile()$$, 1);
select tests.ok((select id = tests.id('alice') and is_private_log and is_stealth_mode from public.get_my_profile()), 'alice: 자기 프로필·설정 칸');
select tests.logout();

select tests.login(tests.id('bob'));
select tests.ok((select id = tests.id('bob') and not coalesce(is_private_log, false) from public.get_my_profile()), 'bob: 남(alice)이 아니라 자기 줄');
select tests.logout();

-- 엣지: 프로필 줄이 없는 로그인(가입 처리 전 등)은 0줄, 오류 없음
select tests.login('00000000-0000-0000-0000-0000000000ff'::uuid);
select tests.expect_rows($$select * from public.get_my_profile()$$, 0);
select tests.logout();

-- 3단계 미리 보기: 설정 칸 SELECT를 빼도 함수로는 읽히고, 직접 읽기는 막힘 (rollback으로 되돌림)
revoke select on public.profiles from authenticated;
grant select (id, username, avatar_url) on public.profiles to authenticated;
select tests.login(tests.id('alice'));
select tests.ok((select is_private_log from public.get_my_profile()), '칸 권한을 줄여도 함수로는 설정 칸이 읽힘');
select tests.expect_error($$select is_private_log from public.profiles where id = tests.id('alice')$$, '42501');
select tests.logout();

rollback;
