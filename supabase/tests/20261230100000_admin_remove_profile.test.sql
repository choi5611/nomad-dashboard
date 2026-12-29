-- 20261230100000_admin_remove_profile: 운영자가 신고된 프로필의 사진·소개를 비움 (닉네임·계정·글은 그대로), 정지는 프로필을 안 지움
--   + 운영자 파일 삭제 정책: 토큰의 app_metadata.admin일 때 글 사진·영상·프로필 사진 통만 (일반 사용자·user_metadata는 안 됨)
begin;

select tests.create_user('op'), tests.create_user('fake', null, '{"admin": true}'), tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
update auth.users set raw_app_meta_data = '{"admin": true}' where id = tests.id('op');
create function pg_temp.dress(uid uuid) returns void language sql as $$
  update public.profiles set bio = '나쁜 소개',
    avatar_url = 'https://yoqfswdtfhnrdktgndvk.supabase.co/storage/v1/object/public/avatars/' || uid || '/a.webp' where id = uid
$$;
select pg_temp.dress(tests.id('bob')), pg_temp.dress(tests.id('carol'));
create temp table before_names as select id, username from profiles where id in (tests.id('bob'), tests.id('carol'));
grant select on before_names to authenticated;
insert into posts (id, author_id, city_id, category, content) values (tests.id('bpost'), tests.id('bob'), 'seoul', 'tip', 'bob 글');

select tests.login(tests.id('alice'));
insert into reports (target_type, target_id, reason) values ('user', tests.id('bob'), 'sexual');
select tests.login(tests.id('carol'));
insert into reports (target_type, target_id, reason) values ('user', tests.id('bob'), 'impersonation');

-- 운영자가 아니면 못 지움 (user_metadata에만 admin인 사람 포함)
select tests.login(tests.id('alice'));
select tests.expect_error(format($$select admin_handle_report('user', %L, 'remove')$$, tests.id('bob')), 'not_admin');
select tests.login(tests.id('fake'));
select tests.expect_error(format($$select admin_handle_report('user', %L, 'remove')$$, tests.id('bob')), 'not_admin');
select tests.logout();
select tests.ok((select bio = '나쁜 소개' and avatar_url is not null from profiles where id = tests.id('bob')), '운영자가 아니면 그대로');

-- 지우기: 사진·소개만 비움, 닉네임·글·계정 그대로, 신고 닫힘(removed), 정지 없음, 다른 사람 프로필 그대로
select tests.login(tests.id('op'));
select admin_handle_report('user', tests.id('bob'), 'remove');
select tests.logout();
select tests.ok((select p.avatar_url is null and p.bio is null and p.username = b.username from profiles p join before_names b using (id) where p.id = tests.id('bob')), '지우기: 사진·소개 비움, 닉네임 그대로');
select tests.ok(exists (select 1 from posts where id = tests.id('bpost')), '지우기: 글 그대로');
select tests.ok((select count(*) = 2 and bool_and(resolution = 'removed') from reports where target_id = tests.id('bob')), '지우기: 열린 신고 2개 모두 removed');
select tests.ok(not exists (select 1 from account_sanctions where user_id = tests.id('bob')), '지우기: 정지 아님');
select tests.ok((select bio = '나쁜 소개' and avatar_url is not null from profiles where id = tests.id('carol')), '다른 사람 프로필 그대로');
select tests.ok((select snapshot ->> 'bio' = '나쁜 소개' and snapshot ->> 'avatar_url' like '%/avatars/%' from reports where target_id = tests.id('bob') limit 1),
  '신고 사본에 지우기 전 사진·소개가 남음');

-- 다시 꾸미고 다시 신고 → 7일 정지는 프로필을 안 지움 (사용자 신고는 행동 때문인 경우가 많아, 지우기는 따로 고름)
select pg_temp.dress(tests.id('bob'));
select tests.login(tests.id('alice'));
insert into reports (target_type, target_id, reason) values ('user', tests.id('bob'), 'sexual');
select tests.login(tests.id('op'));
select admin_handle_report('user', tests.id('bob'), 'suspend', 7);
select tests.logout();
select tests.ok((select bio = '나쁜 소개' and avatar_url like '%/avatars/%' from profiles where id = tests.id('bob')), '정지: 사진·소개 그대로');
select tests.ok((select reason = 'sexual' and ends_at > now() + interval '6 days' from account_sanctions where user_id = tests.id('bob')), '정지: 7일, 사유 sexual');

-- 정지된 사람은 사진·소개를 못 바꿈 (20261230000000 정지 트리거), 운영자는 정지 뒤 새 신고로 지울 수 있음
select tests.login(tests.id('bob'));
select tests.expect_error(format($$update profiles set bio = '또' where id = %L$$, tests.id('bob')), '^suspended$');
select tests.login(tests.id('carol'));
insert into reports (target_type, target_id, reason) values ('user', tests.id('bob'), 'sexual');
select tests.login(tests.id('op'));
select admin_handle_report('user', tests.id('bob'), 'remove');
select tests.logout();
select tests.ok((select avatar_url is null and bio is null from profiles where id = tests.id('bob')), '정지 중인 사람도 지우기 됨');

-------------------------------------------------------------------------------
-- 운영자 파일 삭제 정책 (20261230000000 글 사진·영상 + 이 파일 프로필 사진)
-------------------------------------------------------------------------------
create function pg_temp.login_claims(uid uuid, extra jsonb) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', (jsonb_build_object('sub', uid, 'role', 'authenticated') || extra)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create policy t_public_read on storage.objects for select using (true); -- 운영의 공개 읽기 정책 대신 (테스트 안에서만)
insert into storage.objects (bucket_id, name) values
  ('post-images', tests.id('bob') || '/1.webp'), ('post-videos', tests.id('bob') || '/2.mp4'), ('avatars', tests.id('bob') || '/a.webp'),
  ('other-bucket', tests.id('bob') || '/x.bin');
select tests.ok(count(*) = 2, '운영자 파일 삭제 정책 2개: DELETE · authenticated')
  from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd = 'DELETE' and roles = array['authenticated']::name[]
    and policyname in ('Admins can delete post media', 'Admins can delete reported avatars');
select pg_temp.login_claims(tests.id('alice'), '{}');
select tests.expect_rows($$delete from storage.objects$$, 0);
select pg_temp.login_claims(tests.id('fake'), '{"user_metadata": {"admin": true}}');
select tests.expect_rows($$delete from storage.objects$$, 0);
select pg_temp.login_claims(tests.id('op'), '{"app_metadata": {"admin": true}}');
select tests.expect_rows($$delete from storage.objects$$, 3);
select tests.logout();
select tests.ok((select array_agg(bucket_id) = array['other-bucket'] from storage.objects), '다른 통은 남음');

rollback;
