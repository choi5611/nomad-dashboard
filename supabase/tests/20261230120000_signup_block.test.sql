-- 20261230120000_signup_block: 정지 중 탈퇴한 이메일은 정지가 끝날 때까지(영구는 1년) 다시 가입할 수 없음
--   남는 건 이메일 HMAC과 만료 시각뿐, 시행 시각 전엔 안 남김, 오류가 나도 가입·삭제·핑은 통과(막힌 이메일만 실패)
begin;

-- Vault 흉내 (이 DB엔 Vault 없음 — 20261229000000 테스트와 같은 방식)
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('signup_block_key', 'test-key-signup');

create function pg_temp.suspend(name text, ends timestamptz, lifted timestamptz default null) returns void language sql as $$
  insert into public.account_sanctions (user_id, reason, ends_at, lifted_at) values (tests.id(name), 'spam', ends, lifted)
$$;
create function pg_temp.blocks() returns bigint language sql as $$ select count(*) from private.signup_blocks $$;

-- 시행 시각 = 처리방침 개정 시행일 (2027-01-06 0시 한국)
select tests.ok(private.signup_block_starts_at() = timestamptz '2027-01-06 00:00:00+09', '시작 시각: 2027-01-06 0시(한국)');
select tests.ok((select array_agg(attname::text order by attnum) from pg_attribute where attrelid = 'private.signup_blocks'::regclass and attnum > 0 and not attisdropped) = array['email_hash', 'expires_at'],
  '남기는 칸은 해시·만료 시각뿐');

-- 시행 전: 정지 중 탈퇴해도 안 남김
create or replace function private.signup_block_starts_at() returns timestamptz language sql volatile set search_path = '' as $$ select now() + interval '1 day' $$;
select tests.create_user('early', 'early@test.local');
select pg_temp.suspend('early', now() + interval '7 days');
delete from auth.users where id = tests.id('early');
select tests.ok(pg_temp.blocks() = 0, '시행 전에는 안 남김');
create or replace function private.signup_block_starts_at() returns timestamptz language sql volatile set search_path = '' as $$ select now() - interval '1 day' $$;

-- 7일 정지 중 본인 탈퇴(delete_my_account) → 정지 끝나는 때까지 남김, 원래 주소는 어디에도 없음
select tests.create_user('bob', 'Bob@Test.Local');
select pg_temp.suspend('bob', now() + interval '7 days');
select tests.login(tests.id('bob'));
select delete_my_account((select username from profiles where id = tests.id('bob')));
select tests.logout();
select tests.ok(not exists (select 1 from auth.users where id = tests.id('bob')), '정지 중에도 탈퇴는 됨');
select tests.ok(pg_temp.blocks() = 1, '정지 중 탈퇴하면 하나 남김');
select tests.ok((select expires_at between now() + interval '7 days' - interval '1 minute' and now() + interval '7 days' from private.signup_blocks), '기간: 정지가 끝나는 때');
select tests.ok((select email_hash = extensions.hmac('bob@test.local', 'test-key-signup', 'sha256') from private.signup_blocks), '값: 정리한 이메일의 HMAC (키 필요)');

-- 같은 받은편지함 주소로 다시 가입: 대소문자·공백·+태그 모두 막힘, 다른 주소는 됨
select tests.expect_error($$select tests.create_user('bob2', 'bob@test.local')$$, 'signup_blocked');
select tests.expect_error($$select tests.create_user('bob3', '  BOB+again@test.local ')$$, 'signup_blocked');
select tests.create_user('bob4', 'bob@other.local');
select tests.ok(exists (select 1 from profiles where id = tests.id('bob4')), '다른 이메일은 가입되고 프로필도 생김');

-- gmail: 점·googlemail도 같은 주소
select tests.create_user('gm', 'b.o.b@gmail.com');
select pg_temp.suspend('gm', now() + interval '30 days');
delete from auth.users where id = tests.id('gm');
select tests.expect_error($$select tests.create_user('gm2', 'bob+x@googlemail.com')$$, 'signup_blocked');

-- 이메일 바꾸기로 막힌 주소로 가는 것도 막음, 다른 칸 바꾸기는 그대로
select tests.expect_error(format($$update auth.users set email = 'bob@test.local' where id = %L$$, tests.id('bob4')), 'signup_blocked');
update auth.users set raw_user_meta_data = '{"x": 1}' where id = tests.id('bob4');
select tests.ok((select email = 'bob@other.local' from auth.users where id = tests.id('bob4')), '이메일 안 바꾸는 갱신은 그대로');

-- 영구 정지 → 1년, 정지 여러 개면 가장 늦게 끝나는 것
select tests.create_user('perm', 'perm@test.local');
select pg_temp.suspend('perm', now() + interval '7 days'), pg_temp.suspend('perm', null);
delete from auth.users where id = tests.id('perm');
select tests.ok((select expires_at between now() + interval '1 year' - interval '1 minute' and now() + interval '1 year' from private.signup_blocks
  where email_hash = private.signup_email_hash('perm@test.local')), '영구 정지: 삭제한 때부터 1년');

-- 안 남기는 경우: 정지 없음, 풀린 정지, 끝난 정지
select tests.create_user('clean', 'clean@test.local'), tests.create_user('lifted', 'lifted@test.local'), tests.create_user('over', 'over@test.local');
select pg_temp.suspend('lifted', now() + interval '7 days', now()), pg_temp.suspend('over', now() - interval '1 hour');
create temp table n0 as select pg_temp.blocks() as n;
delete from auth.users where id in (tests.id('clean'), tests.id('lifted'), tests.id('over'));
select tests.ok(pg_temp.blocks() = (select n from n0), '정지 없음·풀림·끝남이면 안 남김');
select tests.create_user('clean2', 'clean@test.local'), tests.create_user('lifted2', 'lifted@test.local');

-- 기간이 지나면: 가입되고 그 값은 지워짐
update private.signup_blocks set expires_at = now() - interval '1 second' where email_hash = private.signup_email_hash('bob@test.local');
select tests.create_user('bob5', 'bob@test.local');
select tests.ok(not exists (select 1 from private.signup_blocks where email_hash = private.signup_email_hash('bob@test.local')), '만료된 값은 가입 확인 때 지워짐');

-- 매일 핑(keep_alive 갱신) 때 만료값만 지움
update private.signup_blocks set expires_at = now() - interval '1 second' where email_hash = private.signup_email_hash('b.o.b@gmail.com');
select tests.ok(exists (select 1 from private.signup_blocks where expires_at <= now()), '전제: 만료된 값이 있음');
insert into public.keep_alive (id) values (1) on conflict do nothing;
update public.keep_alive set pinged_at = now() where id = 1;
select tests.ok(not exists (select 1 from private.signup_blocks where expires_at <= now()), '핑 때 만료값 지움');
select tests.ok(exists (select 1 from private.signup_blocks where email_hash = private.signup_email_hash('perm@test.local')), '핑 때 남은 기간 값은 그대로');

-- 사용자·비로그인은 표도 함수도 못 씀
select tests.login(tests.id('bob4'));
select tests.expect_error($$select count(*) from private.signup_blocks$$, '42501');
select tests.expect_error($$select private.signup_email_hash('perm@test.local')$$, '42501');
select tests.expect_error($$delete from private.signup_blocks$$, '42501');
select tests.login_anon();
select tests.expect_error($$select count(*) from private.signup_blocks$$, '42501');
select tests.logout();

-- 오류가 나도 가입·삭제는 됨 (막힌 이메일일 때만 실패): 키 없음, 표를 못 찾음
delete from vault.decrypted_secrets;
select tests.ok(private.signup_email_hash('perm@test.local') is null, '키가 없으면 값 없음');
select tests.create_user('perm2', 'perm@test.local');
select tests.ok(exists (select 1 from profiles where id = tests.id('perm2')), '키가 없으면 막지 않음 (가입됨)');
insert into vault.decrypted_secrets values ('signup_block_key', 'test-key-signup');
alter table private.signup_blocks rename to signup_blocks_moved;
select tests.create_user('err', 'err@test.local');
select pg_temp.suspend('err', now() + interval '7 days');
delete from auth.users where id = tests.id('err');
select tests.ok(not exists (select 1 from auth.users where id = tests.id('err')), '기록에 실패해도 탈퇴는 됨');
select tests.create_user('err2', 'perm+x@test.local');
select tests.ok(exists (select 1 from profiles where id = tests.id('err2')), '확인에 실패해도 가입은 됨');
update public.keep_alive set pinged_at = now() where id = 1;
alter table private.signup_blocks_moved rename to signup_blocks;
drop table vault.decrypted_secrets;
select tests.create_user('novault', 'novault@test.local');
select tests.ok(exists (select 1 from profiles where id = tests.id('novault')), 'Vault가 없어도 가입은 됨');

rollback;
