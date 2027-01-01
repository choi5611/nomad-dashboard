-- 20270101120000_export_sanctions: 내보내기에 내 정지 기록·읽은 시각·접속 국가 확인 시각. 남의 것과 운영자·신고 번호는 안 나옴
begin;

create function pg_temp.export_of(who text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform tests.login(tests.id(who));
  r := public.export_my_data();
  perform tests.logout();
  return r;
end $$;

-- admin이 처리, bob이 alice를 신고, alice는 정지 두 번(한 번은 풀림). carol은 아무것도 없음
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('boss');
insert into reports (id, reporter_id, target_type, target_id, target_user_id, reason, resolved_at, resolution, resolved_by)
  values (tests.id('rep'), tests.id('bob'), 'user', tests.id('alice'), tests.id('alice'), 'spam', now(), 'suspended', tests.id('boss'));
insert into account_sanctions (user_id, reason, ends_at, report_id, created_by, created_at, lifted_at) values
  (tests.id('alice'), 'spam', null, tests.id('rep'), tests.id('boss'), now() - interval '2 days', now() - interval '1 day'),
  (tests.id('alice'), 'abuse', now() + interval '7 days', null, tests.id('boss'), now(), null),
  (tests.id('bob'), 'hate', null, null, tests.id('boss'), now(), null);
delete from private.chat_reads where user_id in (tests.id('alice'), tests.id('bob'), tests.id('carol'));
insert into private.chat_reads (user_id, kind, target_id) values (tests.id('alice'), 'dm', tests.id('bob')), (tests.id('bob'), 'dm', tests.id('carol'));
delete from private.country_lookups where user_id in (tests.id('alice'), tests.id('carol'));
insert into private.country_lookups (user_id, looked_up_at) values (tests.id('alice'), '2026-12-31T00:00:00Z');

create temp table e as select pg_temp.export_of('alice') as j;
select tests.ok((select jsonb_array_length(j -> 'suspensions') = 2 and j -> 'suspensions' -> 0 ->> 'reason' = 'spam' and j -> 'suspensions' -> 0 ->> 'lifted_at' is not null
  and j -> 'suspensions' -> 1 ->> 'reason' = 'abuse' and j -> 'suspensions' -> 1 ->> 'ends_at' is not null from e), '정지 기록: 내 것 2개(풀린 것도), 오래된 순');
select tests.ok((select jsonb_array_length(j -> 'chat_reads') = 1 and j -> 'chat_reads' -> 0 ->> 'target_id' = tests.id('bob')::text from e), '읽은 시각: 내 것만');
select tests.ok((select (j ->> 'country_checked_at')::timestamptz = '2026-12-31T00:00:00Z' from e), '접속 국가 확인 시각');

-- 막혀야 함: 처리한 운영자와 신고 번호는 정지된 사람에게도, 신고한 사람에게도 안 나옴
select tests.ok((select position(tests.id('boss')::text in j::text) = 0 and position(tests.id('rep')::text in j::text) = 0 from e), '정지된 사람: 운영자·신고 번호 없음');
select tests.ok((select position(tests.id('boss')::text in j::text) = 0 and jsonb_array_length(j -> 'reports') = 1 from (select pg_temp.export_of('bob') j) x), '신고한 사람: 내 신고는 있고 운영자 id는 없음');

-- 엣지: 아무 기록이 없으면 빈 목록과 null (칸은 있음)
select tests.ok((select j -> 'suspensions' = '[]' and j -> 'chat_reads' = '[]' and j -> 'country_checked_at' = 'null' from (select pg_temp.export_of('carol') j) x), '기록 없는 사람은 빈 목록');

-- 막혀야 함: 로그인 안 한 사람
select tests.login_anon();
select tests.expect_error($$select public.export_my_data()$$, '42501');
select tests.logout();

rollback;
