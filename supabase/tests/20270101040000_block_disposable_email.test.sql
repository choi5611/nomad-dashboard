-- 20270101040000_block_disposable_email: 일회용 이메일 가입만 막고, 보통 메일·기존 회원·메일 없는 가입은 그대로
begin;
-- 운영에 적용된 뒤 CI는 구조만 받아 와 목록이 비어 있음 → 개수는 마이그레이션이 이 DB에서 돈 때만 보고, 아래에서 쓰는 도메인은 직접 넣음
select tests.ok((select count(*) in (0, 12730) and coalesce(bool_and(domain ~ '^[a-z0-9.-]+\.[a-z0-9-]+$'), true) from private.disposable_email_domains), '목록이 다 들어감, 모양');
insert into private.disposable_email_domains values ('mailinator.com'), ('yopmail.com'), ('guerrillamail.com'), ('10minutemail.com') on conflict do nothing;

-- 막혀야 함: 목록의 도메인, 대문자, 하위 도메인, +태그, 끝의 점
select tests.expect_error(format('select tests.create_user(%L, %L)', 'x' || md5(e), e), '^disposable_email$')
  from unnest(array['a@mailinator.com', 'A@MailInator.COM', 'a@x.y.mailinator.com', 'a+b@yopmail.com', 'a@guerrillamail.com.', ' a@10minutemail.com ']) e;
select tests.ok(not exists (select 1 from auth.users where email ilike '%mailinator%'), '막힌 가입은 계정이 안 남음');

-- 되어야 함: 보통 메일, 애플·파이어폭스 숨김 메일, 이름만 비슷한 도메인, 앞부분이 일회용 도메인 이름인 주소
select tests.create_user('ok' || n, e) from unnest(array['a@gmail.com', 'a@naver.com', 'a@hanmail.net', 'a@outlook.com', 'a@privaterelay.appleid.com', 'a@mozmail.com',
  'a@xmailinator.example', 'a@mailinator.com.example.org', 'mailinator.com@gmail.com']) with ordinality x(e, n);
select tests.ok((select count(*) = 9 from public.profiles where id in (select tests.id('ok' || n) from generate_series(1, 9) n)), '보통 메일은 가입되고 프로필도 생김');
insert into auth.users (id, email) values (tests.id('nomail'), null);
select tests.ok(exists (select 1 from auth.users where id = tests.id('nomail')), '메일 없는 계정은 그대로');

-- 이미 가입한 사람은 안 건드림: 가입 뒤 목록에 올라도 로그인 기록·이메일 바꾸기가 됨
insert into private.disposable_email_domains values ('laterlisted.test');
insert into auth.users (id, email) values (tests.id('old'), 'old@fine.test');
select tests.expect_rows($$update auth.users set email = 'old@laterlisted.test' where id = tests.id('old')$$, 1);
select tests.expect_rows($$update auth.users set updated_at = now() where id = tests.id('old')$$, 1);

-- 사용자·비로그인은 목록도 함수도 못 씀
select tests.login(tests.id('ok1'));
select tests.expect_error($$select count(*) from private.disposable_email_domains$$, '42501');
select tests.expect_error($$delete from private.disposable_email_domains$$, '42501');
select tests.login_anon();
select tests.expect_error($$select count(*) from private.disposable_email_domains$$, '42501');
select tests.logout();

-- 확인이 실패해도 가입은 됨
alter table private.disposable_email_domains rename to disposable_moved;
select tests.create_user('failopen', 'z@mailinator.com');
select tests.ok(exists (select 1 from public.profiles where id = tests.id('failopen')), '목록을 못 읽으면 가입은 그대로');
rollback;
