-- 20261228220000_onboarding: 가입 뒤 온보딩(닉네임 + 약관 동의 + 만 14세 확인)
--   새 가입자는 onboarded_at·age_confirmed_at이 비어 있고 본인도 직접 못 씀, complete_onboarding은 자기 줄만 한 번 채움
--   닉네임 규칙·중복·30일 제한은 기존 CHECK·unique·트리거 그대로, 약관 버전은 칸 기본값을 따름, QA 계정은 마친 상태
begin;

select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');

select tests.ok((select onboarded_at is null and age_confirmed_at is null from public.profiles where id = tests.id('alice')), '새 가입자는 온보딩 전');
-- 테스트 DB에는 baseline 뒤에 만든 탈퇴 시험 계정(qa_del1·2)만 있음 (qa_tester1~5의 마이그레이션은 baseline에 포함돼 건너뜀)
-- CI는 운영 구조만(데이터 없이) 받아 마이그레이션이 적용된 뒤엔 그 행이 없음 → 행이 있을 때만 확인
select tests.ok((select count(*) in (0, 2) and coalesce(bool_and(onboarded_at is not null and age_confirmed_at is null), true)
                 from public.profiles where id::text like 'aaaaaaaa-0000-4000-8000-%'), 'QA 계정은 마친 상태 (동의·나이 시각은 비움)');
select tests.ok(not has_function_privilege('anon', 'public.complete_onboarding(text)', 'execute')
  and has_function_privilege('authenticated', 'public.complete_onboarding(text)', 'execute'), '로그인 사용자만 실행');
select tests.ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'public.complete_onboarding(text)'::regprocedure),
  'security definer · search_path ''''');

-- 막혀야 함: 비로그인·auth.uid() 없음
select tests.login_anon();
select tests.expect_error($$select public.complete_onboarding('anon_name')$$, '42501');
select tests.logout();
select tests.expect_error($$select public.complete_onboarding('nobody')$$, 'not_authenticated');

-- 막혀야 함: 본인이 칸을 직접 씀
select tests.login(tests.id('alice'));
select tests.expect_error($$update public.profiles set onboarded_at = now() where id = auth.uid()$$, 'permission denied');
select tests.expect_error($$update public.profiles set age_confirmed_at = now() where id = auth.uid()$$, 'permission denied');

-- 막혀야 함: 닉네임 규칙(CHECK)·다른 사람과 겹침(대소문자 무시) — 아무것도 바뀌지 않음
select tests.expect_error($$select public.complete_onboarding('a')$$, '23514');
select tests.expect_error($$select public.complete_onboarding('bad name!')$$, 'profiles_username_format');
select tests.expect_error($$select public.complete_onboarding('BOB')$$, '23505');
select tests.ok((select username = 'alice' and onboarded_at is null and age_confirmed_at is null from public.profiles where id = tests.id('alice')),
  '실패하면 그대로');

-- 성공: 자기 줄에 닉네임·문서 버전(칸 기본값)·세 시각, 닉네임을 바꿨으니 30일 제한 시작. get_my_profile로도 보임
select public.complete_onboarding('앨리스_1');
select tests.ok((select username = '앨리스_1' and terms_version = '2026-12-28.2' and terms_accepted_at = now()
                   and age_confirmed_at = now() and onboarded_at = now() and username_updated_at = now()
                 from public.profiles where id = tests.id('alice')), '온보딩 완료 기록');
select tests.ok((select onboarded_at = now() and age_confirmed_at = now() from public.get_my_profile()), 'get_my_profile에 새 칸');
select tests.ok((select onboarded_at is null and username = 'bob' from public.profiles where id = tests.id('bob')), '남(bob)의 줄은 그대로');
select tests.logout();

-- 두 번 불러도 처음 기록 그대로 (닉네임도 안 바뀜, 30일 제한에도 안 걸림)
update public.profiles set onboarded_at = '2026-01-01', age_confirmed_at = '2026-01-01', terms_accepted_at = '2026-01-01', terms_version = 'old'
 where id = tests.id('alice');
select tests.login(tests.id('alice'));
select public.complete_onboarding('alice_again');
select tests.ok((select username = '앨리스_1' and onboarded_at = '2026-01-01' and age_confirmed_at = '2026-01-01'
                   and terms_accepted_at = '2026-01-01' and terms_version = 'old'
                 from public.profiles where id = tests.id('alice')), '두 번째 호출은 아무것도 안 바꿈');
select tests.logout();

-- 닉네임을 그대로 두면 30일 제한과 무관 (최근에 이름을 바꾼 기존 가입자), 바꾸려 하면 기존 제한 문구
set local session_replication_role = replica; -- 준비만: 닉네임 트리거가 username_updated_at 직접 쓰기를 되돌리지 않게
update public.profiles set username_updated_at = now() - interval '1 day' where id = tests.id('bob');
set local session_replication_role = origin;
select tests.login(tests.id('bob'));
select tests.expect_error($$select public.complete_onboarding('bob_new')$$, 'username can be changed once every 30 days');
select public.complete_onboarding('bob');
select tests.ok((select username = 'bob' and onboarded_at = now() and username_updated_at = now() - interval '1 day'
                 from public.profiles where id = tests.id('bob')), '이름 그대로면 완료, 제한 시각도 그대로');
select tests.logout();

-- 약관 버전은 칸 기본값을 그때 읽음 (문서를 고쳐 기본값이 바뀌면 따라감, 사본 없음)
alter table public.profiles alter column terms_version set default 'next-version';
select tests.login(tests.id('carol'));
select public.complete_onboarding('carol');
select tests.ok((select terms_version = 'next-version' from public.profiles where id = tests.id('carol')), '버전 = 지금 기본값');
select tests.logout();

rollback;
