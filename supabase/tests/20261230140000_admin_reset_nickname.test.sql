-- 20261230140000_admin_reset_nickname: 사용자 신고 처리 remove_name(닉네임만)·remove_all(사진·소개 + 닉네임), remove(사진·소개)는 그대로
--   기본 이름 nomad_ + id 앞 8자리 (겹치면 다음 8자리 → 무작위), 30일 제한은 본인이 바꿀 때만 — 운영자·대시보드가 바꾸면 제한 없이 바꾸고 기록을 비움
begin;

select tests.create_user('op'), tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave'),
  tests.create_user('eve'), tests.create_user('frank'), tests.create_user('grace'), tests.create_user('henry'), tests.create_user('ivan'),
  tests.create_user('kate'), tests.create_user('sq1'), tests.create_user('sq2'), tests.create_user('sq3'), tests.create_user('sq4');
update auth.users set raw_app_meta_data = '{"admin": true}' where id = tests.id('op');
-- 기본 이름 후보 n번째 (0~3): nomad_ + id 32자리 중 n*8+1부터 8자리
create function pg_temp.cand(uid uuid, n int) returns text language sql immutable as $$
  select 'nomad_' || substr(replace(uid::text, '-', ''), n * 8 + 1, 8)
$$;
create function pg_temp.dress(name text) returns void language sql as $$
  update public.profiles set bio = '나쁜 소개',
    avatar_url = 'https://yoqfswdtfhnrdktgndvk.supabase.co/storage/v1/object/public/avatars/' || tests.id(name) || '/a.webp' where id = tests.id(name)
$$;
create function pg_temp.report(target text, reporter text) returns void language plpgsql as $$
begin
  perform tests.login(tests.id(reporter));
  insert into public.reports (target_type, target_id, reason) values ('user', tests.id(target), 'hate');
  perform tests.logout();
end $$;
create function pg_temp.handle(target text, action text) returns void language plpgsql as $$
begin
  perform tests.login(tests.id('op'));
  perform public.admin_handle_report('user', tests.id(target), action);
  perform tests.logout();
end $$;
grant execute on function pg_temp.cand(uuid, int) to authenticated;

-- bob: 사흘 전에 욕설 닉네임으로 바꿈 (30일 제한 안, 변경 시각을 정할 때만 트리거를 끔) + 사진·소개
set local session_replication_role = replica;
update profiles set username = '욕설닉', username_updated_at = now() - interval '3 days' where id = tests.id('bob');
update profiles set username = 'carol_old', username_updated_at = now() - interval '3 days' where id = tests.id('carol');
set local session_replication_role = origin;
select pg_temp.dress('bob'), pg_temp.dress('kate'), pg_temp.dress('henry');

-------------------------------------------------------------------------------
-- 30일 제한: 본인만 (enforce_username_cooldown)
-------------------------------------------------------------------------------
select tests.login(tests.id('alice'));
select tests.expect_rows($$update profiles set username = 'alice_new' where id = tests.id('alice')$$, 1);
select tests.expect_error($$update profiles set username = 'alice_again' where id = tests.id('alice')$$, 'once every 30 days');
select tests.logout();
insert into posts (id, author_id, city_id, category, content) values (tests.id('apost'), tests.id('alice'), 'seoul', 'tip', 'alice 글');
create temp table xp_before as select xp from profiles where id = tests.id('alice');
-- 막혀야 함: 남의 닉네임 바꾸기 (RLS로 자기 행만 — 제한을 건너뛰는 '본인이 아닌 사람'은 운영자 함수·대시보드뿐)
select tests.login(tests.id('dave'));
select tests.expect_rows($$update profiles set username = 'stolen' where id = tests.id('carol')$$, 0);
-- 남이 좋아요를 눌러 alice의 XP가 바뀌어도(남의 세션이 alice 행을 고침) 닉네임이 안 바뀌면 30일 기록은 그대로
insert into likes (post_id, user_id) values (tests.id('apost'), tests.id('dave'));
select tests.logout();
select tests.ok((select p.xp > b.xp from profiles p, xp_before b where p.id = tests.id('alice')), '전제: 남의 좋아요로 alice XP가 바뀜');
update profiles set bio = '대시보드가 고친 소개' where id = tests.id('alice');
select tests.ok((select username = 'alice_new' and username_updated_at = now() from profiles where id = tests.id('alice')),
  '본인 변경: 시각 기록, 남의 좋아요·대시보드의 다른 칸 수정에도 기록 그대로');
select tests.login(tests.id('alice'));
select tests.expect_error($$update profiles set username = 'alice_again' where id = tests.id('alice')$$, 'once every 30 days');
select tests.logout();
select tests.ok((select username = 'carol_old' from profiles where id = tests.id('carol')), '남은 못 바꿈');
-- 대시보드(서비스 키, auth.uid() 없음): 사흘 전에 바꾼 사람도 바꿔지고 기록이 비워짐 → 본인은 바로 바꾸고 그다음은 30일 제한
update profiles set username = 'carol_fixed' where id = tests.id('carol');
select tests.ok((select username = 'carol_fixed' and username_updated_at is null from profiles where id = tests.id('carol')), '대시보드 변경: 제한 없음, 기록 비움');
select tests.login(tests.id('carol'));
select tests.expect_rows($$update profiles set username = 'carol_mine' where id = tests.id('carol')$$, 1);
select tests.expect_error($$update profiles set username = 'carol_again' where id = tests.id('carol')$$, 'once every 30 days');
select tests.logout();
select tests.ok((select username = 'carol_mine' and username_updated_at = now() from profiles where id = tests.id('carol')), '대시보드 뒤 본인은 바로 바꾸고, 그다음은 30일 제한');

-------------------------------------------------------------------------------
-- 운영자 처리: remove_name(닉네임만) · remove_all(둘 다) · remove(사진·소개만, 그대로)
-------------------------------------------------------------------------------
-- 막혀야 함: 운영자가 아니면, 글 등 사용자 아닌 신고에 닉네임 동작
select pg_temp.report('bob', 'alice');
select tests.login(tests.id('alice'));
select tests.expect_error(format($$select admin_handle_report('user', %L, 'remove_name')$$, tests.id('bob')), 'not_admin');
select tests.logout();
select tests.login(tests.id('carol'));
insert into reports (target_type, target_id, reason) values ('post', tests.id('apost'), 'spam');
select tests.login(tests.id('op'));
select tests.expect_error(format($$select admin_handle_report('post', %L, 'remove_name')$$, tests.id('apost')), 'bad_action');
select tests.expect_error(format($$select admin_handle_report('post', %L, 'remove_all')$$, tests.id('apost')), 'bad_action');
select tests.logout();
select tests.ok(exists (select 1 from posts where id = tests.id('apost')) and (select bool_and(resolved_at is null) from reports where target_id = tests.id('apost')),
  '글 신고에 닉네임 동작은 거절, 글·신고 그대로');
select tests.ok((select username = '욕설닉' from profiles where id = tests.id('bob')), '운영자가 아니면 닉네임 그대로');

-- remove_name: 30일 안에 바꾼 사람도 닉네임만 바뀜, 사진·소개 그대로, 기록 비움
select pg_temp.handle('bob', 'remove_name');
select tests.ok((select username = pg_temp.cand(id, 0) and username_updated_at is null and bio = '나쁜 소개' and avatar_url like '%/avatars/%' from profiles where id = tests.id('bob')),
  'remove_name: 닉네임 nomad_ + id 앞 8자리, 사진·소개 그대로, 기록 비움');
select tests.ok((select char_length(username) = 14 from profiles where id = tests.id('bob')), '기본 이름 14자 (닉네임 규칙 2~15자 안)');
select tests.ok((select bool_and(resolution = 'removed') from reports where target_id = tests.id('bob')), 'remove_name: 신고 닫힘(removed)');
select tests.ok(not exists (select 1 from account_sanctions where user_id = tests.id('bob')), 'remove_name: 정지 아님');
select tests.ok((select snapshot ->> 'username' = '욕설닉' from reports where target_id = tests.id('bob')), '신고 사본에 옛 닉네임이 남음');
-- 본인은 바로 새 닉네임을 고를 수 있고, 그 뒤는 다시 30일 제한
select tests.login(tests.id('bob'));
select tests.expect_rows($$update profiles set username = 'bob_new' where id = tests.id('bob')$$, 1);
select tests.expect_error($$update profiles set username = 'bob_again' where id = tests.id('bob')$$, 'once every 30 days');
select tests.logout();
select tests.ok((select username = 'bob_new' and username_updated_at = now() from profiles where id = tests.id('bob')), '초기화 뒤 본인은 바로 바꿈, 그다음은 30일 제한');

-- remove_all: 사진·소개 + 닉네임
select pg_temp.report('kate', 'alice');
select pg_temp.handle('kate', 'remove_all');
select tests.ok((select username = pg_temp.cand(id, 0) and avatar_url is null and bio is null from profiles where id = tests.id('kate')), 'remove_all: 사진·소개 비움 + 닉네임 기본 이름');
select tests.ok((select bool_and(resolution = 'removed') from reports where target_id = tests.id('kate')), 'remove_all: 신고 닫힘(removed)');

-- remove: 사진·소개만, 닉네임 그대로 (20261230100000 그대로)
update profiles set username = 'henry_ok' where id = tests.id('henry');
select pg_temp.report('henry', 'alice');
select pg_temp.handle('henry', 'remove');
select tests.ok((select username = 'henry_ok' and avatar_url is null and bio is null from profiles where id = tests.id('henry')), 'remove: 사진·소개만, 닉네임 그대로');

-- 겹침: 첫 후보를 남이 대문자로 쓰면(중복 검사는 대소문자 무시) 다음 8자리
update profiles set username = upper(pg_temp.cand(tests.id('dave'), 0)) where id = tests.id('eve');
select pg_temp.report('dave', 'alice');
select pg_temp.handle('dave', 'remove_name');
select tests.ok((select username = pg_temp.cand(id, 1) from profiles where id = tests.id('dave')), '첫 후보가 겹치면(대소문자 무시) 다음 8자리');

-- 후보 넷이 모두 겹치면 무작위 8자리
update profiles set username = pg_temp.cand(tests.id('ivan'), 0) where id = tests.id('sq1');
update profiles set username = pg_temp.cand(tests.id('ivan'), 1) where id = tests.id('sq2');
update profiles set username = pg_temp.cand(tests.id('ivan'), 2) where id = tests.id('sq3');
update profiles set username = pg_temp.cand(tests.id('ivan'), 3) where id = tests.id('sq4');
select pg_temp.report('ivan', 'alice');
select pg_temp.handle('ivan', 'remove_name');
select tests.ok((select username ~ '^nomad_[0-9a-f]{8}$' and username not in (pg_temp.cand(id, 0), pg_temp.cand(id, 1), pg_temp.cand(id, 2), pg_temp.cand(id, 3))
  from profiles where id = tests.id('ivan')), '후보 넷이 모두 겹치면 무작위 8자리');

-- 이미 기본 이름이면 그대로 (본인 이름은 겹침으로 안 셈)
update profiles set username = pg_temp.cand(tests.id('frank'), 0) where id = tests.id('frank');
select pg_temp.report('frank', 'alice');
select pg_temp.handle('frank', 'remove_name');
select tests.ok((select username = pg_temp.cand(id, 0) from profiles where id = tests.id('frank')), '이미 기본 이름이면 그대로');

-- 정지 중인 사람도 초기화 (정지 트리거는 운영자 기준), 본인은 정지 중이라 못 바꿈
update profiles set username = '나쁜이름' where id = tests.id('grace');
insert into account_sanctions (user_id, reason, ends_at) values (tests.id('grace'), 'hate', now() + interval '7 days');
select pg_temp.report('grace', 'alice');
select pg_temp.handle('grace', 'remove_name');
select tests.ok((select username = pg_temp.cand(id, 0) from profiles where id = tests.id('grace')), '정지 중인 사람도 닉네임 초기화');
select tests.login(tests.id('grace'));
select tests.expect_error($$update profiles set username = '나쁜이름' where id = tests.id('grace')$$, '^suspended$');
select tests.logout();

-- 정지는 닉네임을 안 건드림
select pg_temp.report('henry', 'carol');
select tests.login(tests.id('op'));
select admin_handle_report('user', tests.id('henry'), 'suspend', 7);
select tests.logout();
select tests.ok((select username = 'henry_ok' from profiles where id = tests.id('henry')), '정지: 닉네임 그대로');
select tests.ok((select username = 'alice_new' from profiles where id = tests.id('alice')), '신고자 닉네임 그대로');

rollback;
