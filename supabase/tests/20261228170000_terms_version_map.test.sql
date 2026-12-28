-- 20261228170000_terms_version_map: 새 가입자는 새 문서 버전, 이미 가입한 사람의 기록은 그대로
begin;

select tests.create_user('before');
update public.profiles set terms_version = '2026-12-28' where id = tests.id('before'); -- 이 마이그레이션 전에 가입한 사람
select tests.create_user('after');

select tests.ok((select terms_version from public.profiles where id = tests.id('after')) = '2026-12-28.2', '새 가입자는 새 버전');
select tests.ok((select terms_version from public.profiles where id = tests.id('before')) = '2026-12-28', '이미 가입한 사람의 기록은 그대로');
select tests.ok((select column_default from information_schema.columns
                 where table_schema = 'public' and table_name = 'profiles' and column_name = 'terms_version') = '''2026-12-28.2''::text', '기본값');

rollback;
