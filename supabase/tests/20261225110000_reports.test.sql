-- 20261225110000_reports: 신고 최소판
--   보이는 대상만, 넣기만(신고자도 못 읽음), 작성자·내용은 서버가, 자기 것은 안 됨, 같은 대상 한 번, 하루 20번(새 계정 5번)
--   메시지는 같은 대화 앞뒤 3개까지만, 익명 라운지 작성자는 저장되지만 신고자는 모름, 1년 지난 신고는 지움, 신고자 탈퇴해도 신고는 남음
begin;

create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return 'OK';
exception when others then
  return sqlstate || ': ' || sqlerrm;
end $$;
-- 앱 모양 (useReport): 칸 네 개만, RETURNING 없음
create function pg_temp.report(ttype text, target uuid, reason text default 'spam', detail text default null) returns text language sql as $$
  select format('insert into reports (target_type, target_id, reason, detail) values (%L, %L, %L, %L)', ttype, target, reason, detail)
$$;
create function pg_temp.row(reporter text, ttype text, target uuid) returns public.reports language sql as $$
  select * from public.reports where reporter_id = tests.id(reporter) and target_type = ttype and target_id = target
$$;

-- 준비 (postgres): alice·bob 친구, carol은 둘과 친구 아님. 그룹 G(alice·bob), 라운지 L(alice·bob·carol)
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave');
update auth.users set created_at = now() - interval '1 hour' where id = tests.id('dave'); -- dave만 새 계정 (create_user는 1년 전 가입)
insert into friendships (user_id, friend_id, status) values (tests.id('alice'), tests.id('bob'), 'accepted');
insert into posts (id, author_id, city_id, category, content, image_urls) values
  (tests.id('bpost'), tests.id('bob'), 'seoul', 'tip', 'bob 글', array['https://yoqfswdtfhnrdktgndvk.supabase.co/storage/v1/object/public/post-images/' || tests.id('bob') || '/1.webp']),
  (tests.id('apost'), tests.id('alice'), 'seoul', 'tip', 'alice 글', null);
insert into comments (id, post_id, author_id, content) values (tests.id('bcomment'), tests.id('apost'), tests.id('bob'), 'bob 댓글');
insert into messages (id, author_id, city_id, content) values (tests.id('bcity'), tests.id('bob'), 'seoul', 'bob 도시 채팅');
insert into chat_rooms (id, name, created_by, is_open, is_anonymous) values
  (tests.id('G'), 'G', tests.id('alice'), false, false), (tests.id('L'), 'L', tests.id('alice'), true, true);
-- 들어온 뒤 메시지만 보이므로(초대 뒤 대화만) 1시간 전에 들어온 것으로
insert into room_members (room_id, user_id, joined_at) select r, tests.id(u), now() - interval '1 hour'
  from (values (tests.id('G'), 'alice'), (tests.id('G'), 'bob'), (tests.id('L'), 'alice'), (tests.id('L'), 'bob'), (tests.id('L'), 'carol')) v(r, u);
-- 1:1 alice↔bob 메시지 9개(가운데가 신고 대상 m5), 다른 대화(alice↔carol, 그룹 G) 메시지가 사이사이
insert into direct_messages (id, sender_id, receiver_id, content, is_anonymous, created_at)
  select tests.id('m' || i), case when i % 2 = 0 then tests.id('alice') else tests.id('bob') end,
         case when i % 2 = 0 then tests.id('bob') else tests.id('alice') end, '1:1 ' || i, false, now() - (20 - i) * interval '1 minute'
  from generate_series(1, 9) i;
insert into direct_messages (id, sender_id, receiver_id, content, is_anonymous, created_at) values
  (tests.id('ac'), tests.id('alice'), tests.id('carol'), 'alice→carol 다른 대화', false, now() - interval '15 minutes 30 seconds');
insert into direct_messages (id, sender_id, room_id, content, is_anonymous, created_at)
  select tests.id('g' || i), tests.id('bob'), tests.id('G'), '그룹 ' || i, false, now() - (20 - i) * interval '1 minute' - interval '10 seconds'
  from generate_series(1, 6) i;
-- 라운지 익명 메시지: 앱처럼 로그인해서 보냄 (작성자는 anonymous_message_senders에만) — id는 정할 수 없어 내용으로 찾음
create function pg_temp.anon() returns uuid language sql security definer as $$ select id from public.direct_messages where content = '익명 글' $$;
select tests.login(tests.id('bob'));
insert into direct_messages (room_id, content, is_anonymous, nickname) values (tests.id('L'), '익명 글', true, '익명123');
select tests.logout();

-------------------------------------------------------------------------------
-- 구조·권한
-------------------------------------------------------------------------------
select tests.ok((select relrowsecurity from pg_class where oid = 'public.reports'::regclass), 'RLS 켜짐');
select tests.ok(not exists (select 1 from pg_policies where tablename = 'reports' and cmd <> 'INSERT'), '읽기·수정·삭제 정책 없음');
select tests.ok(not has_table_privilege(r, 'public.reports', p), r || ' ' || p || ' 권한 없음')
  from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'update', 'delete', 'truncate']) p;
select tests.ok(not has_column_privilege('anon', 'public.reports', c, 'insert'), 'anon ' || c || ' insert 없음')
  from unnest(array['target_type', 'target_id', 'reason', 'detail']) c;
select tests.ok(has_column_privilege('authenticated', 'public.reports', c, 'insert') = (c in ('target_type', 'target_id', 'reason', 'detail')), 'authenticated insert 칸: ' || c)
  from unnest(array['id', 'reporter_id', 'target_type', 'target_id', 'target_user_id', 'reason', 'detail', 'snapshot', 'created_at']) c;
select tests.ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'private.fill_report()'::regprocedure), 'fill_report: security definer · search_path ''''');
select tests.ok(not has_function_privilege('authenticated', 'private.fill_report()', 'execute'), 'fill_report: 직접 실행 불가');

-------------------------------------------------------------------------------
-- 되어야 함: 글·댓글·도시 채팅·사용자, 서버가 작성자·내용을 채움
-------------------------------------------------------------------------------
select tests.login(tests.id('alice'));
select tests.expect_rows(pg_temp.report('post', tests.id('bpost'), 'spam', '광고 같아요'), 1);
select tests.expect_rows(pg_temp.report('comment', tests.id('bcomment'), 'abuse'), 1);
select tests.expect_rows(pg_temp.report('city_message', tests.id('bcity'), 'hate'), 1);
select tests.expect_rows(pg_temp.report('user', tests.id('bob'), 'impersonation'), 1);
-- 막혀야 함: 신고자도 신고를 못 읽음 (RETURNING 포함)
select tests.expect_error($$select * from reports$$, '42501');
select tests.expect_error($$insert into reports (target_type, target_id, reason) values ('post', tests.id('apost'), 'spam') returning id$$, '42501');
-- 막혀야 함: 서버가 채우는 칸을 보냄
select tests.expect_error(format('insert into reports (target_type, target_id, reason, reporter_id) values (''post'', %L, ''spam'', %L)', tests.id('bpost'), tests.id('carol')), '42501');
select tests.expect_error(format('insert into reports (target_type, target_id, reason, snapshot) values (''user'', %L, ''spam'', ''{}'')', tests.id('carol')), '42501');
select tests.expect_error(format('insert into reports (target_type, target_id, reason, target_user_id) values (''user'', %L, ''spam'', %L)', tests.id('carol'), tests.id('carol')), '42501');
-- 막혀야 함: 같은 대상 두 번
select tests.expect_error(pg_temp.report('post', tests.id('bpost'), 'other'), '23505');
-- 막혀야 함: 자기 자신·내 글
select tests.ok(pg_temp.err(pg_temp.report('post', tests.id('apost'))) = 'P0001: report_self', '내 글 신고 불가');
select tests.ok(pg_temp.err(pg_temp.report('user', tests.id('alice'))) = 'P0001: report_self', '자기 자신 신고 불가');
-- 막혀야 함: 없는 대상, 틀린 값
select tests.expect_error(pg_temp.report('post', tests.id('없는글')), 'row-level security');
select tests.expect_error(pg_temp.report('user', tests.id('없는사람')), 'row-level security');
select tests.expect_error(pg_temp.report('photo', tests.id('bpost')), 'row-level security|check constraint'); -- 정책이 먼저 막음
select tests.expect_error(pg_temp.report('comment', tests.id('bcomment'), 'boring'), '23514');
select tests.expect_error(pg_temp.report('city_message', tests.id('bcity'), 'other', repeat('가', 501)), '23514');
select tests.logout();

select tests.ok((select reporter_id = tests.id('alice') and target_user_id = tests.id('bob') and detail = '광고 같아요'
  and snapshot ->> 'content' = 'bob 글' and snapshot -> 'image_urls' ->> 0 = 'https://yoqfswdtfhnrdktgndvk.supabase.co/storage/v1/object/public/post-images/' || tests.id('bob') || '/1.webp' from pg_temp.row('alice', 'post', tests.id('bpost'))), '글: 작성자·내용·사진');
select tests.ok((select target_user_id = tests.id('bob') and snapshot ->> 'content' = 'bob 댓글' and snapshot ->> 'post_id' = tests.id('apost')::text
  from pg_temp.row('alice', 'comment', tests.id('bcomment'))), '댓글: 작성자·내용·글');
select tests.ok((select target_user_id = tests.id('bob') and snapshot ->> 'content' = 'bob 도시 채팅' from pg_temp.row('alice', 'city_message', tests.id('bcity'))), '도시 채팅');
select tests.ok((select target_user_id = tests.id('bob') and snapshot ->> 'username' is not null from pg_temp.row('alice', 'user', tests.id('bob'))), '사용자');
select tests.ok((select count(*) = 4 from reports), '막힌 시도는 남지 않음');

-------------------------------------------------------------------------------
-- 메시지: 보이는 것만, 같은 대화의 앞뒤 3개까지만, 익명 작성자는 서버만
-------------------------------------------------------------------------------
-- 막혀야 함: 남의 1:1 대화(carol은 alice↔bob을 못 봄), 안 들어간 그룹
select tests.login(tests.id('carol'));
select tests.expect_error(pg_temp.report('direct_message', tests.id('m5')), 'row-level security');
select tests.expect_error(pg_temp.report('direct_message', tests.id('g3')), 'row-level security');
select tests.logout();
select tests.ok(not exists (select 1 from reports where reporter_id = tests.id('carol')), '못 보는 메시지는 저장 안 됨');

select tests.login(tests.id('alice'));
select tests.expect_rows(pg_temp.report('direct_message', tests.id('m5'), 'abuse'), 1);
select tests.expect_rows(pg_temp.report('direct_message', tests.id('g3'), 'abuse'), 1);
select tests.logout();
select tests.ok((select target_user_id = tests.id('bob') and snapshot -> 'message' ->> 'content' = '1:1 5'
  and (select array_agg(e ->> 'content' order by e ->> 'created_at') from jsonb_array_elements(snapshot -> 'context') e) = array['1:1 2', '1:1 3', '1:1 4', '1:1 6', '1:1 7', '1:1 8']
  from pg_temp.row('alice', 'direct_message', tests.id('m5'))), '1:1: 앞뒤 3개, 다른 대화·그룹 메시지 안 섞임');
select tests.ok((select snapshot ->> 'room_id' = tests.id('G')::text
  and (select array_agg(e ->> 'content' order by e ->> 'created_at') from jsonb_array_elements(snapshot -> 'context') e) = array['그룹 1', '그룹 2', '그룹 4', '그룹 5', '그룹 6']
  from pg_temp.row('alice', 'direct_message', tests.id('g3'))), '그룹: 같은 방만, 앞 2개(더 없음)·뒤 3개');

-- 익명 라운지: 신고는 되고 작성자는 저장, 신고자는 읽을 수 없음
select tests.login(tests.id('carol'));
select tests.expect_rows(pg_temp.report('direct_message', pg_temp.anon(), 'sexual'), 1);
select tests.expect_error($$select target_user_id from reports$$, '42501');
select tests.logout();
select tests.ok((select target_user_id = tests.id('bob') and snapshot -> 'message' ->> 'sender_id' = tests.id('bob')::text and snapshot -> 'message' ->> 'nickname' = (select nickname from direct_messages where id = pg_temp.anon())
  from pg_temp.row('carol', 'direct_message', pg_temp.anon())), '익명: 실제 작성자는 신고에만');
-- 막혀야 함: 내 익명 메시지를 내가 신고
select tests.login(tests.id('bob'));
select tests.ok(pg_temp.err(pg_temp.report('direct_message', pg_temp.anon())) = 'P0001: report_self', '내 익명 메시지 신고 불가');
select tests.logout();

-- 막혀야 함: 비로그인
select tests.login_anon();
select tests.expect_error(pg_temp.report('post', tests.id('bpost')), '42501');
select tests.logout();

-------------------------------------------------------------------------------
-- 하루 제한: 새 계정 5번, 보통 20번 (막힌 시도는 세지 않음)
-------------------------------------------------------------------------------
insert into posts (id, author_id, city_id, category, content)
  select tests.id('p' || i), tests.id('bob'), 'seoul', 'tip', 'bob 글 ' || i from generate_series(1, 25) i;
select tests.login(tests.id('dave'));
select tests.expect_rows(pg_temp.report('post', tests.id('p' || i)), 1) from generate_series(1, 5) i;
select tests.ok(pg_temp.err(pg_temp.report('post', tests.id('p6'))) = 'P0001: rate_limited:new_account_reports', '새 계정: 6번째 막힘');
select tests.logout();
select tests.login(tests.id('carol')); -- 라운지 신고 1번 했음
select tests.expect_rows(pg_temp.report('post', tests.id('p' || i)), 1) from generate_series(1, 19) i;
select tests.ok(pg_temp.err(pg_temp.report('post', tests.id('p20'))) = 'P0001: rate_limited:reports', '보통: 21번째 막힘');
select tests.logout();
-- 하루 지난 신고는 세지 않음
update reports set created_at = now() - interval '25 hours' where reporter_id = tests.id('carol');
select tests.login(tests.id('carol'));
select tests.expect_rows(pg_temp.report('post', tests.id('p20')), 1);
select tests.logout();

-------------------------------------------------------------------------------
-- 보관·탈퇴
-------------------------------------------------------------------------------
update reports set created_at = now() - interval '366 days' where reporter_id = tests.id('alice') and target_type = 'post';
select tests.login(tests.id('bob'));
select tests.expect_rows(pg_temp.report('user', tests.id('carol'), 'other'), 1);
select tests.logout();
select tests.ok(not exists (select 1 from reports where created_at < now() - interval '1 year'), '1년 지난 신고는 새 신고 때 지워짐');
select tests.ok(exists (select 1 from reports where reporter_id = tests.id('alice')), '1년 안 된 신고는 남음');
delete from auth.users where id = tests.id('carol');
select tests.ok((select count(*) from reports where reporter_id is null and target_type = 'direct_message' and target_id = pg_temp.anon()) = 1, '신고자가 탈퇴해도 신고는 남고 신고자만 비움');

rollback;
