-- 20270101170000_suspend_and_clean: 사용자 신고에서 정지하면서 사진·소개 / 닉네임도 한 번에
begin;
select tests.create_user('op'), tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave'), tests.create_user('erin');
update auth.users set raw_app_meta_data = '{"admin": true}' where id = tests.id('op');
update profiles set bio = '나쁜 소개' where id in (tests.id('bob'), tests.id('carol'), tests.id('dave'), tests.id('erin'));
create temp table before as select id, username from profiles;

create function pg_temp.report(target text) returns void language plpgsql as $$
begin
  perform tests.login(tests.id('alice'));
  insert into public.reports (target_type, target_id, reason) values ('user', tests.id(target), 'spam');
  perform tests.logout();
end $$;
create function pg_temp.handle(target text, action text, days int default null) returns void language plpgsql as $$
begin
  perform tests.login(tests.id('op'));
  perform public.admin_handle_report('user', tests.id(target), action, days);
  perform tests.logout();
end $$;
-- 정지됨 / 소개 지워짐 / 닉네임 바뀜 / 신고 결과 / 알림 (postgres로 셈)
create function pg_temp.state(target text) returns text language sql as $$
  select concat_ws(' ', private.is_suspended(p.id), p.bio is null, p.username <> b.username,
    (select string_agg(coalesce(resolution, '열림'), ',') from public.reports where target_id = p.id),
    (select string_agg(detail, ',' order by detail) from public.notifications where receiver_id = p.id and type = 'moderation'))
  from public.profiles p join before b using (id) where p.id = tests.id(target)
$$;

select pg_temp.report('bob'), pg_temp.report('carol'), pg_temp.report('dave'), pg_temp.report('erin');
select pg_temp.handle('bob', 'suspend_remove', 7);
select tests.ok(pg_temp.state('bob') = 't t f suspended profile,suspended', '정지 + 사진·소개: ' || pg_temp.state('bob'));
select pg_temp.handle('carol', 'suspend_remove_name');
select tests.ok(pg_temp.state('carol') = 't f t suspended nickname,suspended', '정지 + 닉네임: ' || pg_temp.state('carol'));
select pg_temp.handle('dave', 'suspend_remove_all', 30);
select tests.ok(pg_temp.state('dave') = 't t t suspended profile_nickname,suspended', '정지 + 둘 다: ' || pg_temp.state('dave'));
select tests.ok((select ends_at = now() + interval '7 days' from account_sanctions where user_id = tests.id('bob'))
  and (select ends_at is null from account_sanctions where user_id = tests.id('carol')), '기간은 전과 같이 (없으면 영구)');

-- 그대로: 정지만 하면 프로필은 안 지움
select pg_temp.handle('erin', 'suspend', 7);
select tests.ok(pg_temp.state('erin') = 't f f suspended suspended', '정지만: ' || pg_temp.state('erin'));

-- 막혀야 함: 이미 닫힌 신고, 잘못된 기간·이름, 글 신고에는 프로필 지우기 없음, 운영자 아님
select tests.login(tests.id('op'));
select tests.expect_error(format($$select public.admin_handle_report('user', %L, 'suspend_remove', 7)$$, tests.id('bob')), 'P0002');
select tests.expect_error(format($$select public.admin_handle_report('user', %L, 'suspend_remove', 0)$$, tests.id('bob')), 'bad_days');
select tests.expect_error(format($$select public.admin_handle_report('user', %L, 'suspend_', 7)$$, tests.id('bob')), 'bad_action');
select tests.expect_error(format($$select public.admin_handle_report('user', %L, 'suspend_dismiss', 7)$$, tests.id('bob')), 'bad_action');
select tests.expect_error(format($$select public.admin_handle_report('post', %L, 'suspend_remove', 7)$$, tests.id('bob')), 'bad_action');
select tests.expect_error(format($$select public.admin_handle_report('post', %L, 'suspend_remove_all', 7)$$, tests.id('bob')), 'bad_action');
select tests.logout();
select tests.login(tests.id('alice'));
select tests.expect_error(format($$select public.admin_handle_report('user', %L, 'suspend_remove_all', 7)$$, tests.id('dave')), 'not_admin');
select tests.logout();
rollback;
