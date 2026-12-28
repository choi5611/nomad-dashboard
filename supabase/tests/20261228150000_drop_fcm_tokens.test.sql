-- 20261228150000_drop_fcm_tokens: fcm_tokens는 없어지고, 테이블이 없어도 가입·탈퇴는 그대로 된다
begin;

select tests.ok(to_regclass('public.fcm_tokens') is null, 'fcm_tokens 없음');

-- 가입(handle_new_user)·탈퇴(delete_my_account)가 지운 테이블을 찾지 않는지
select tests.create_user('alice');
select tests.login(tests.id('alice'));
select public.delete_my_account((select username from public.profiles where id = tests.id('alice')));
select tests.logout();
select tests.ok(not exists (select 1 from public.profiles where id = tests.id('alice')), '탈퇴 뒤 프로필 없음');

rollback;
