-- 20261228160000_terms_consent: 새 가입자에게 약관 버전·시각이 채워지고, 본인도 바꿀 수 없다
begin;

select tests.create_user('alice');
-- 버전 값은 문서를 고칠 때마다 새 마이그레이션이 바꿈 (20261228170000에서 2026-12-28.2)
select tests.ok((select terms_version = '2026-12-28.2' and terms_accepted_at > now() - interval '1 minute'
                 from public.profiles where id = tests.id('alice')), '새 가입자 약관 버전·시각');

-- 본인이 버전·시각을 고쳐 쓰지 못함
select tests.login(tests.id('alice'));
select tests.expect_error($$update public.profiles set terms_version = '2099-01-01' where id = auth.uid()$$, 'permission denied');
select tests.expect_error($$update public.profiles set terms_accepted_at = null where id = auth.uid()$$, 'permission denied');
select tests.logout();
select tests.ok((select terms_version from public.profiles where id = tests.id('alice')) = '2026-12-28.2', '버전 그대로');

rollback;
