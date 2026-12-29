-- 20261230000000_account_suspension: 계정 정지 + 신고 처리
--   운영자 = app_metadata.admin(사용자가 바꿀 수 있는 user_metadata는 안 됨), 운영자만 신고 목록·처리·정지·풀기
--   정지 = 쓰기만 막음(글·댓글·채팅·DM·좋아요·친구 요청·도시·방문·방, 프로필 이름·소개·사진, 방 이름), 읽기·지우기·신고·차단·언어 바꾸기는 됨
--   기간이 끝나면 저절로 풀림, 영구는 풀기 전까지, 대시보드(auth.uid() 없음)는 안 막힘
begin;

create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return 'OK';
exception when others then
  return sqlstate || ': ' || sqlerrm;
end $$;
create function pg_temp.open_count() returns int language sql security definer as $$
  select count(*)::int from public.reports where resolved_at is null
$$;

-- 준비 (postgres): op = 운영자, fake = user_metadata에만 admin(본인이 바꿀 수 있는 칸), bob = 정지될 사람, alice·carol = 신고자
select tests.create_user('op'), tests.create_user('fake', null, '{"admin": true}'), tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
update auth.users set raw_app_meta_data = '{"admin": true}' where id = tests.id('op');
insert into friendships (user_id, friend_id, status) values (tests.id('alice'), tests.id('bob'), 'accepted');
insert into posts (id, author_id, city_id, category, content) values
  (tests.id('bpost'), tests.id('bob'), 'seoul', 'tip', 'bob 광고 글'),
  (tests.id('bpost2'), tests.id('bob'), 'seoul', 'tip', 'bob 다른 글'),
  (tests.id('apost'), tests.id('alice'), 'seoul', 'tip', 'alice 글');
insert into comments (id, post_id, author_id, content) values (tests.id('bcomment'), tests.id('apost'), tests.id('bob'), 'bob 욕설 댓글');
insert into messages (id, author_id, city_id, content) values (tests.id('bcity'), tests.id('bob'), 'seoul', 'bob 도시 채팅');
insert into cities (id, name, display_name, lat, lng, timezone, country_code, currency_code, priority, discoverer_id) values
  (tests.id('bcityname'), 'spamtown', 'Spamtown', 10, 10, 'UTC', 'KR', 'KRW', 3, tests.id('bob'));
insert into chat_rooms (id, name, created_by, is_open, is_anonymous) values (tests.id('broom'), 'bob 방', tests.id('bob'), false, false);
insert into chat_rooms (id, name, created_by, is_open, is_anonymous) values (tests.id('alounge'), 'alice 라운지', tests.id('alice'), true, true);
insert into room_members (room_id, user_id) values (tests.id('broom'), tests.id('bob')), (tests.id('alounge'), tests.id('alice'));

select tests.login(tests.id('carol'));
insert into reports (target_type, target_id, reason, detail) values ('post', tests.id('bpost'), 'spam', '광고예요');
insert into reports (target_type, target_id, reason) values ('comment', tests.id('bcomment'), 'abuse');
insert into reports (target_type, target_id, reason) values ('city_message', tests.id('bcity'), 'hate');
insert into reports (target_type, target_id, reason) values ('city', tests.id('bcityname'), 'other');
insert into reports (target_type, target_id, reason) values ('user', tests.id('bob'), 'impersonation');
select tests.login(tests.id('alice'));
insert into reports (target_type, target_id, reason, detail) values ('post', tests.id('bpost'), 'abuse', '또 광고');
insert into reports (target_type, target_id, reason) values ('city_message', tests.id('bcity'), 'hate');
select tests.login(tests.id('fake'));
insert into reports (target_type, target_id, reason) values ('city_message', tests.id('bcity'), 'spam'); -- 도시 채팅: hate 2 · spam 1
select tests.logout();

-------------------------------------------------------------------------------
-- 구조·권한
-------------------------------------------------------------------------------
select tests.ok((select relrowsecurity from pg_class where oid = 'public.account_sanctions'::regclass), 'account_sanctions RLS 켜짐');
select tests.ok(not exists (select 1 from pg_policies where tablename = 'account_sanctions'), 'account_sanctions 정책 없음(함수로만)');
select tests.ok(not has_table_privilege(r, 'public.account_sanctions', p), r || ' account_sanctions ' || p || ' 없음')
  from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) p;
select tests.ok(not has_column_privilege('authenticated', 'public.reports', c, p), 'reports.' || c || ' ' || p || ' 없음')
  from unnest(array['resolved_at', 'resolution', 'resolved_by']) c, unnest(array['select', 'insert', 'update']) p;
select tests.ok(not has_function_privilege('anon', f, 'execute'), 'anon 실행 불가: ' || f)
  from unnest(array['public.admin_open_reports()', 'public.admin_handle_report(text,uuid,text,int)', 'public.admin_suspensions()',
    'public.admin_lift_suspension(uuid)', 'public.my_suspension()']) f;
select tests.ok(not has_function_privilege('authenticated', f, 'execute'), 'authenticated 직접 실행 불가: ' || f)
  from unnest(array['private.is_admin()', 'private.is_suspended(uuid)', 'private.guard_suspended()', 'private.admin_remove_target(text,uuid)']) f;
select tests.ok((select bool_and(prosecdef and proconfig = array['search_path=""']) from pg_proc
  where proname in ('is_admin', 'is_suspended', 'guard_suspended', 'admin_remove_target', 'my_suspension', 'admin_open_reports',
    'admin_handle_report', 'admin_suspensions', 'admin_lift_suspension')), '함수 모두 security definer · search_path ''''');
select tests.ok((select count(*) from pg_trigger where tgname = 'trg_guard_suspended') = 11, '정지 트리거 11개');

-------------------------------------------------------------------------------
-- 운영자만: 일반 사용자·user_metadata에 admin을 넣은 사람·비로그인은 막힘
-------------------------------------------------------------------------------
select tests.login(tests.id('alice'));
select tests.expect_error($$select * from admin_open_reports()$$, 'not_admin');
select tests.expect_error(format($$select admin_handle_report('post', %L, 'dismiss')$$, tests.id('bpost')), 'not_admin');
select tests.expect_error($$select * from admin_suspensions()$$, 'not_admin');
select tests.expect_error(format($$select admin_lift_suspension(%L)$$, tests.id('bob')), 'not_admin');
-- 운영자 표시를 스스로 넣을 수 없음
select tests.expect_error(format($$update auth.users set raw_app_meta_data = '{"admin": true}' where id = %L$$, tests.id('alice')), '42501');
select tests.login(tests.id('fake'));
select tests.expect_error($$select * from admin_open_reports()$$, 'not_admin');
select tests.expect_error(format($$select admin_handle_report('post', %L, 'suspend', 7)$$, tests.id('bpost')), 'not_admin');
select tests.login_anon();
select tests.expect_error($$select * from admin_open_reports()$$, '42501');
select tests.logout();
select tests.ok(pg_temp.open_count() = 8, '막힌 시도로 처리된 신고 없음');

-------------------------------------------------------------------------------
-- 신고 목록: 대상별로 묶고 신고 많은 순, 사유·설명·사본·작성자 이름
-------------------------------------------------------------------------------
select tests.login(tests.id('op'));
select tests.expect_rows($$select * from admin_open_reports()$$, 5);
select tests.ok((select array_agg(report_count) = array[3, 2, 1, 1, 1] from admin_open_reports()), '신고 많은 대상이 위');
select tests.ok((select report_count = 2 and reasons = array['abuse', 'spam'] and details = array['광고예요', '또 광고']
    and snapshot ->> 'content' = 'bob 광고 글' and target_username = (select username from profiles where id = tests.id('bob'))
    and target_user_id = tests.id('bob') and not target_suspended
  from admin_open_reports() where target_id = tests.id('bpost')), '글 신고 묶음: 사유·설명·사본·이름');
select tests.ok((select target_user_id = tests.id('bob') and snapshot ->> 'name' = 'spamtown' from admin_open_reports() where target_type = 'city'), '도시 신고: 발견한 사람');

-------------------------------------------------------------------------------
-- 처리: 잘못된 값
-------------------------------------------------------------------------------
select tests.expect_error(format($$select admin_handle_report('post', %L, 'ban')$$, tests.id('bpost')), 'bad_action');
select tests.expect_error(format($$select admin_handle_report('post', %L, null)$$, tests.id('bpost')), 'bad_action');
select tests.expect_error(format($$select admin_handle_report('city_message', %L, 'suspend', 0)$$, tests.id('bcity')), 'bad_days');
select tests.expect_error(format($$select admin_handle_report('city_message', %L, 'suspend', 3651)$$, tests.id('bcity')), 'bad_days');
select tests.expect_error(format($$select admin_handle_report('post', %L, 'dismiss')$$, tests.id('apost')), 'no_open_reports');
-- 사용자(프로필)는 지울 수 없음 → 아무것도 안 바뀜
select tests.expect_error(format($$select admin_handle_report('user', %L, 'remove')$$, tests.id('bob')), 'cannot_remove');
select tests.ok(pg_temp.open_count() = 8, '실패한 처리는 신고를 그대로 둠');

-------------------------------------------------------------------------------
-- 기각: 글은 그대로, 그 대상의 열린 신고 모두 닫힘(누가·언제·무엇으로)
-------------------------------------------------------------------------------
select admin_handle_report('post', tests.id('bpost'), 'dismiss');
select tests.logout();
select tests.ok(exists (select 1 from posts where id = tests.id('bpost')), '기각: 글 남음');
select tests.ok((select count(*) = 2 and bool_and(resolution = 'dismissed' and resolved_by = tests.id('op') and resolved_at is not null)
  from reports where target_id = tests.id('bpost')), '기각: 신고 2개 닫힘');
select tests.ok(not exists (select 1 from account_sanctions), '기각: 정지 없음');
select tests.login(tests.id('op'));
select tests.expect_error(format($$select admin_handle_report('post', %L, 'dismiss')$$, tests.id('bpost')), 'no_open_reports');
-- 처리된 대상은 다시 신고할 수 있음 (열린 신고 안에서만 한 번)
select tests.login(tests.id('carol'));
select tests.expect_rows(format($$insert into reports (target_type, target_id, reason) values ('post', %L, 'spam')$$, tests.id('bpost')), 1);
select tests.expect_error(format($$insert into reports (target_type, target_id, reason) values ('post', %L, 'abuse')$$, tests.id('bpost')), '23505');
select tests.login(tests.id('op'));
select tests.ok((select report_count = 1 from admin_open_reports() where target_id = tests.id('bpost')), '다시 신고: 열린 목록에 1개로');
select admin_handle_report('post', tests.id('bpost'), 'dismiss');

-------------------------------------------------------------------------------
-- 지우기: 댓글은 삭제, 발견 도시는 삭제
-------------------------------------------------------------------------------
select admin_handle_report('comment', tests.id('bcomment'), 'remove');
select admin_handle_report('city', tests.id('bcityname'), 'remove');
select tests.logout();
select tests.ok(not exists (select 1 from comments where id = tests.id('bcomment')), '지우기: 댓글 삭제');
select tests.ok(not exists (select 1 from cities where id = tests.id('bcityname')), '지우기: 발견 도시 삭제');
select tests.ok((select bool_and(resolution = 'removed') from reports where target_id in (tests.id('bcomment'), tests.id('bcityname'))), '지우기: removed로 닫힘');
select tests.ok(not exists (select 1 from account_sanctions), '지우기: 정지 없음');

-------------------------------------------------------------------------------
-- 정지 7일: 도시 채팅은 지운 모양으로, 사유는 가장 많은 것(hate 2 > spam 1), 신고 연결
-------------------------------------------------------------------------------
select tests.login(tests.id('op'));
select admin_handle_report('city_message', tests.id('bcity'), 'suspend', 7);
select tests.ok((select target_suspended from admin_open_reports() where target_type = 'user'), '목록: 정지된 사람 표시');
select tests.logout();
select tests.ok((select deleted_at is not null and content = '삭제된 메시지입니다' from messages where id = tests.id('bcity')), '정지: 도시 채팅 지운 모양');
select tests.ok((select count(*) = 1 and bool_and(reason = 'hate' and ends_at between now() + interval '7 days' - interval '1 minute' and now() + interval '7 days'
    and created_by = tests.id('op') and lifted_at is null
    and report_id in (select id from reports where target_id = tests.id('bcity'))) from account_sanctions where user_id = tests.id('bob')), '정지: 7일·사유·신고 연결');
select tests.ok((select bool_and(resolution = 'suspended') from reports where target_id = tests.id('bcity')), '정지: suspended로 닫힘');

-------------------------------------------------------------------------------
-- 정지된 bob: 쓰기는 막힘
-------------------------------------------------------------------------------
select tests.login(tests.id('bob'));
select tests.ok((select reason = 'hate' and ends_at > now() + interval '6 days' from my_suspension()), '내 정지: 사유·끝나는 때');
select tests.expect_error(format($$insert into posts (author_id, city_id, category, content) values (%L, 'seoul', 'tip', '또')$$, tests.id('bob')), '^suspended$');
select tests.expect_error(format($$insert into comments (post_id, author_id, content) values (%L, %L, '또')$$, tests.id('apost'), tests.id('bob')), '^suspended$');
select tests.expect_error(format($$insert into messages (author_id, city_id, content) values (%L, 'seoul', '또')$$, tests.id('bob')), '^suspended$');
select tests.expect_error(format($$insert into direct_messages (sender_id, receiver_id, content, is_anonymous) values (%L, %L, '또', false)$$, tests.id('bob'), tests.id('alice')), '^suspended$');
select tests.expect_error(format($$insert into likes (user_id, post_id) values (%L, %L)$$, tests.id('bob'), tests.id('apost')), '^suspended$');
select tests.expect_error(format($$insert into friendships (user_id, friend_id) values (%L, %L)$$, tests.id('bob'), tests.id('carol')), '^suspended$');
select tests.expect_error($$insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code, priority) values ('again', 'Again', 11, 11, 'UTC', 'KR', 'KRW', 3)$$, '^suspended$');
select tests.expect_error(format($$insert into visits (user_id, city_id) values (%L, 'seoul')$$, tests.id('bob')), '^suspended$');
select tests.expect_error(format($$insert into chat_rooms (name, created_by, is_open, is_anonymous) values ('새 방', %L, false, false)$$, tests.id('bob')), '^suspended$');
select tests.expect_error(format($$update profiles set bio = '광고' where id = %L$$, tests.id('bob')), '^suspended$');
select tests.expect_error(format($$update profiles set username = 'newbob' where id = %L$$, tests.id('bob')), '^suspended$');
select tests.expect_error(format($$update profiles set avatar_url = %L where id = %L$$,
  'https://yoqfswdtfhnrdktgndvk.supabase.co/storage/v1/object/public/avatars/' || tests.id('bob') || '/new.webp', tests.id('bob')), '^suspended$');
select tests.expect_error(format($$update chat_rooms set name = '광고 방' where id = %L$$, tests.id('broom')), '^suspended$');
-- 남을 방에 초대(친구 alice) 막힘, 내가 라운지에 들어가는 것은 됨
select tests.expect_error(format($$insert into room_members (room_id, user_id) values (%L, %L)$$, tests.id('broom'), tests.id('alice')), '^suspended$');
select tests.expect_rows(format($$insert into room_members (room_id, user_id) values (%L, %L)$$, tests.id('alounge'), tests.id('bob')), 1);

-- 정지된 bob: 읽기·내 것 지우기·신고·차단·언어·같은 값 저장은 됨
select tests.expect_rows($$select * from posts$$, 3);
select tests.expect_rows(format($$update profiles set locale = 'en' where id = %L$$, tests.id('bob')), 1);
select tests.expect_rows(format($$update profiles set username = username, bio = bio where id = %L$$, tests.id('bob')), 1);
select tests.expect_rows(format($$update chat_rooms set is_open = is_open where id = %L$$, tests.id('broom')), 1);
select tests.expect_rows(format($$delete from posts where id = %L$$, tests.id('bpost2')), 1);
select tests.expect_rows(format($$insert into reports (target_type, target_id, reason) values ('post', %L, 'other')$$, tests.id('apost')), 1);
select tests.expect_rows(format($$insert into user_blocks (blocked_id) values (%L)$$, tests.id('carol')), 1);
-- 정지 기록은 함수로만 (표는 못 읽음)
select tests.expect_error($$select * from account_sanctions$$, '42501');

-- 다른 사람은 그대로
select tests.login(tests.id('alice'));
select tests.expect_rows($$select * from my_suspension()$$, 0);
select tests.expect_rows(format($$insert into posts (author_id, city_id, category, content) values (%L, 'seoul', 'tip', 'alice 새 글')$$, tests.id('alice')), 1);
select tests.expect_rows(format($$insert into messages (author_id, city_id, content) values (%L, 'seoul', 'alice 채팅')$$, tests.id('alice')), 1);

-- 대시보드·서비스 키(auth.uid() 없음)는 정지된 사람 행도 넣을 수 있음
select tests.logout();
select tests.expect_rows(format($$insert into posts (author_id, city_id, category, content) values (%L, 'seoul', 'tip', '운영자가 넣음')$$, tests.id('bob')), 1);

-------------------------------------------------------------------------------
-- 기간이 끝나면 저절로 풀림
-------------------------------------------------------------------------------
update account_sanctions set ends_at = now() - interval '1 second' where user_id = tests.id('bob');
select tests.login(tests.id('bob'));
select tests.expect_rows($$select * from my_suspension()$$, 0);
select tests.expect_rows(format($$insert into posts (author_id, city_id, category, content) values (%L, 'seoul', 'tip', '풀린 뒤')$$, tests.id('bob')), 1);

-------------------------------------------------------------------------------
-- 영구 정지(사용자 신고, 프로필은 안 지움) → 목록 → 풀기 (기록은 남음)
-------------------------------------------------------------------------------
select tests.login(tests.id('op'));
select admin_handle_report('user', tests.id('bob'), 'suspend');
select tests.ok((select ends_at is null and reason = 'impersonation' and username is not null from admin_suspensions() where user_id = tests.id('bob')), '영구 정지: 목록에 끝 없음');
select tests.logout();
select tests.ok(exists (select 1 from profiles where id = tests.id('bob')), '영구 정지: 프로필 남음');
select tests.login(tests.id('bob'));
select tests.ok((select ends_at is null from my_suspension()), '내 정지: 영구');
select tests.expect_error(format($$insert into comments (post_id, author_id, content) values (%L, %L, '또')$$, tests.id('apost'), tests.id('bob')), '^suspended$');
select tests.login(tests.id('op'));
select admin_lift_suspension(tests.id('bob'));
select tests.expect_rows($$select * from admin_suspensions()$$, 0);
select tests.login(tests.id('bob'));
select tests.expect_rows($$select * from my_suspension()$$, 0);
select tests.expect_rows(format($$insert into comments (post_id, author_id, content) values (%L, %L, '풀림')$$, tests.id('apost'), tests.id('bob')), 1);
select tests.logout();
select tests.ok((select count(*) = 2 and count(lifted_at) = 1 from account_sanctions where user_id = tests.id('bob')), '풀어도 기록은 남음 (만료 1 + 풀린 영구 1)');

-------------------------------------------------------------------------------
-- 운영자 파일 삭제 정책: 토큰의 app_metadata.admin일 때 글 사진·영상 통만 (프로필 사진 통·일반 사용자·user_metadata는 안 됨)
-------------------------------------------------------------------------------
create function pg_temp.login_claims(uid uuid, extra jsonb) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', (jsonb_build_object('sub', uid, 'role', 'authenticated') || extra)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create policy t_public_read on storage.objects for select using (true); -- 운영의 공개 읽기 정책 대신 (테스트 안에서만)
insert into storage.objects (bucket_id, name) values
  ('post-images', tests.id('bob') || '/1.webp'), ('post-videos', tests.id('bob') || '/2.mp4'), ('avatars', tests.id('bob') || '/a.webp');
select tests.ok(exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'Admins can delete post media'
  and cmd = 'DELETE' and roles = array['authenticated']::name[]), '운영자 파일 삭제 정책: DELETE · authenticated');
select pg_temp.login_claims(tests.id('alice'), '{}');
select tests.expect_rows($$delete from storage.objects$$, 0);
select pg_temp.login_claims(tests.id('fake'), '{"user_metadata": {"admin": true}}');
select tests.expect_rows($$delete from storage.objects$$, 0);
select pg_temp.login_claims(tests.id('op'), '{"app_metadata": {"admin": true}}');
select tests.expect_rows($$delete from storage.objects$$, 2);
select tests.logout();
select tests.ok((select array_agg(bucket_id) = array['avatars'] from storage.objects), '프로필 사진 통은 남음');

-- 정지된 사람이 탈퇴하면 정지 기록도 지워짐 (shortcut, 마이그레이션 주석)
delete from profiles where id = tests.id('bob');
select tests.ok(not exists (select 1 from account_sanctions where user_id = tests.id('bob')), '탈퇴: 정지 기록도 지워짐');

rollback;
