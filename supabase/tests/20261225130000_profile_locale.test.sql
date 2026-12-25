-- 20261225130000_profile_locale: 본인만 화면 언어를 바꾸고, 지원 언어만 받으며, get_my_profile로 읽힌다
begin;

select tests.create_user('alice');
select tests.create_user('bob');

select tests.ok((select locale is null from profiles where id = tests.id('alice')), '처음엔 비어 있음 (브라우저 언어를 따름)');

select tests.login(tests.id('alice'));
select tests.expect_rows($$update profiles set locale = 'en' where id = tests.id('alice')$$, 1);
select tests.ok((select locale = 'en' from public.get_my_profile()), 'get_my_profile에 locale');
select tests.expect_rows($$update profiles set locale = null where id = tests.id('alice')$$, 1);

-- 막혀야 함: 지원하지 않는 값, 남의 프로필
select tests.expect_error($$update profiles set locale = 'fr' where id = tests.id('alice')$$, '23514');
select tests.expect_error($$update profiles set locale = 'KO' where id = tests.id('alice')$$, '23514');
select tests.expect_rows($$update profiles set locale = 'en' where id = tests.id('bob')$$, 0);
select tests.logout();
select tests.ok((select locale is null from profiles where id = tests.id('bob')), '남의 언어는 그대로');

-- 막혀야 함: 비로그인
select tests.login_anon();
select tests.expect_error($$update profiles set locale = 'en' where id = tests.id('bob')$$, '42501');
select tests.logout();

rollback;
