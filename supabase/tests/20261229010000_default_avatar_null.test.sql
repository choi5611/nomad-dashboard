-- 20261229010000_default_avatar_null: 가입 기본 아바타는 DiceBear 주소 대신 null (SEC-09)
--   1. 가입: 메타 아바타가 없거나 규칙 밖이면 null, Google·GitHub 사진은 그대로, 가입은 늘 성공
--   2. 이미 DiceBear 주소가 들어 있는 행은 계속 규칙에 맞음 (본인 seed만)
begin;

create function pg_temp.dicebear(who text) returns text language sql as $$
  select 'https://api.dicebear.com/7.x/avataaars/svg?seed=' || tests.id(who)
$$;
create function pg_temp.avatar_of(who text) returns text language sql as $$
  select avatar_url from profiles where id = tests.id(who)
$$;
create function pg_temp.set_avatar(who text, url text) returns text language sql as $$
  select format('update profiles set avatar_url = %L where id = %L', url, tests.id(who))
$$;

-------------------------------------------------------------------------------
-- 1. 가입
-------------------------------------------------------------------------------
select tests.create_user('alice'), tests.create_user('bob');
select tests.ok(pg_temp.avatar_of('alice') is null, '메타 아바타 없음 → null (DiceBear 주소 아님)');
insert into auth.users (id, email, raw_user_meta_data) values (tests.id('phone'), null, null);
select tests.ok(pg_temp.avatar_of('phone') is null, '메타 자체가 없는 가입 → null');
select tests.create_user('google', null, '{"avatar_url": "https://lh3.googleusercontent.com/a/ACg8ocK-x_Y=s96-c"}');
select tests.ok(pg_temp.avatar_of('google') = 'https://lh3.googleusercontent.com/a/ACg8ocK-x_Y=s96-c', 'Google 사진 그대로');
select tests.create_user('github', null, '{"avatar_url": "https://avatars.githubusercontent.com/u/123?v=4"}');
select tests.ok(pg_temp.avatar_of('github') = 'https://avatars.githubusercontent.com/u/123?v=4', 'GitHub 사진 그대로');

-- 규칙 밖: 가입은 성공하고 null
select tests.create_user('ext', null, '{"avatar_url": "https://tracker.example/p.png"}');
select tests.ok(pg_temp.avatar_of('ext') is null, '외부 주소 → null');
select tests.create_user('empty', null, '{"avatar_url": ""}');
select tests.ok(pg_temp.avatar_of('empty') is null, '빈 값 → null');
select tests.create_user('lookalike', null, '{"avatar_url": "https://lh3.googleusercontent.com.tracker.example/p.png"}');
select tests.ok(pg_temp.avatar_of('lookalike') is null, 'Google 흉내 낸 호스트 → null');
select tests.create_user('otherseed', null, jsonb_build_object('avatar_url', pg_temp.dicebear('alice')));
select tests.ok(pg_temp.avatar_of('otherseed') is null, '남의 seed DiceBear 주소 → null');
select tests.ok((select count(*) from auth.users) = (select count(*) from profiles), '가입마다 프로필 하나');
-- (마이그레이션이 이 전에 만든 QA 계정은 빼고, 이 테스트의 가입만)
select tests.ok(not exists (select 1 from profiles
  where id in (select tests.id(n) from unnest(array['alice', 'bob', 'phone', 'google', 'github', 'ext', 'empty', 'lookalike', 'otherseed']) n)
    and avatar_url like 'https://api.dicebear.com/%'), '이 테스트의 가입 누구에게도 DiceBear 주소가 들어가지 않음');

-------------------------------------------------------------------------------
-- 2. 예전 기본값(DiceBear 본인 seed)은 계속 규칙에 맞음
-------------------------------------------------------------------------------
select tests.ok(public.avatar_url_ok(pg_temp.dicebear('alice'), tests.id('alice')), 'avatar_url_ok: 본인 seed DiceBear 주소 통과');
select tests.ok(not public.avatar_url_ok(pg_temp.dicebear('bob'), tests.id('alice')), 'avatar_url_ok: 남의 seed는 거부');
-- 운영의 예전 행처럼 DiceBear 주소가 들어 있는 행 (서비스 키·대시보드)
select tests.expect_rows(pg_temp.set_avatar('bob', pg_temp.dicebear('bob')), 1);
select tests.ok(pg_temp.avatar_of('bob') = pg_temp.dicebear('bob'), '예전 기본값 행은 그대로 저장됨');
-- 그 행의 다른 열을 바꿔도 제약에 걸리지 않음
select tests.expect_rows(format('update profiles set bio = %L where id = %L', '안녕', tests.id('bob')), 1);
select tests.ok(pg_temp.avatar_of('bob') = pg_temp.dicebear('bob'), '다른 열을 바꿔도 아바타는 그대로');

-- 본인도 사진을 지우면(null) 그대로 null
select tests.login(tests.id('bob'));
select tests.expect_rows(pg_temp.set_avatar('bob', null), 1);
select tests.ok(pg_temp.avatar_of('bob') is null, '사진 지우기 → null');
select tests.expect_error(pg_temp.set_avatar('bob', 'https://tracker.example/p.png'), 'profiles_avatar_url_allowed');
select tests.logout();

rollback;
