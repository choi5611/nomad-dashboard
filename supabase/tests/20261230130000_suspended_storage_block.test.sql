-- 20261230130000_suspended_storage_block: 정지된 사람은 Storage에 새로 올리기·덮어쓰기 못 함 (세 통 모두), 지우기는 됨
--   정지 안 된 사람·풀린 정지·끝난 정지는 그대로, 영구 정지는 막힘, 서비스 키(postgres)는 그대로
begin;

select tests.create_user('alice'), tests.create_user('bob');

-- 운영의 내 폴더 올리기·수정·지우기·읽기 정책과 같은 permissive 정책 (테스트 안에서만. CI가 복사한 운영 정책과 OR라 결과가 같음)
create policy t_insert_own on storage.objects for insert to authenticated
  with check (bucket_id in ('avatars', 'post-images', 'post-videos') and (storage.foldername(name))[1] = auth.uid()::text);
create policy t_update_own on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy t_delete_own on storage.objects for delete to authenticated
  using ((storage.foldername(name))[1] = auth.uid()::text);
create policy t_read on storage.objects for select using (true);
-- 운영의 (bucket_id, name) 유일 제약 (Storage API의 덮어쓰기 = insert … on conflict do update)
create unique index t_objects_bucket_name on storage.objects (bucket_id, name);

select tests.ok(count(*) = 2, '정지 막기 정책 2개: RESTRICTIVE · INSERT/UPDATE · authenticated')
  from pg_policies where schemaname = 'storage' and tablename = 'objects' and permissive = 'RESTRICTIVE'
    and roles = array['authenticated']::name[] and cmd in ('INSERT', 'UPDATE')
    and policyname in ('Suspended users cannot upload', 'Suspended users cannot overwrite');

create function pg_temp.put(bucket text, file text) returns text language sql as $$
  select format($f$insert into storage.objects (bucket_id, name) values (%L, %L)$f$, bucket, auth.uid() || '/' || file)
$$;
create function pg_temp.overwrite(file text) returns text language sql as $$
  select format($f$insert into storage.objects (bucket_id, name) values ('avatars', %L)
    on conflict (bucket_id, name) do update set owner = excluded.owner$f$, auth.uid() || '/' || file)
$$;

-- 정지 전: 올리기·덮어쓰기 됨
select tests.login(tests.id('bob'));
select tests.expect_rows(pg_temp.put('avatars', 'a.webp'), 1);
select tests.expect_rows(pg_temp.put('post-images', 'old.webp'), 1);
select tests.expect_rows(pg_temp.overwrite('a.webp'), 1);
select tests.logout();

-- 7일 정지
insert into public.account_sanctions (user_id, reason, ends_at) values (tests.id('bob'), 'spam', now() + interval '7 days');
select tests.login(tests.id('bob'));
select tests.expect_error(pg_temp.put('avatars', 'b.webp'), '42501');
select tests.expect_error(pg_temp.put('post-images', 'p.webp'), '42501');
select tests.expect_error(pg_temp.put('post-videos', 'v.mp4'), '42501');
select tests.expect_error(pg_temp.overwrite('a.webp'), '42501');
select tests.expect_rows(format($f$update storage.objects set owner = %L where name = %L$f$, tests.id('bob'), tests.id('bob') || '/a.webp'), 0);
-- 지우기는 됨 (정지 중 탈퇴·내 파일 지우기)
select tests.expect_rows(format($f$delete from storage.objects where name = %L$f$, tests.id('bob') || '/old.webp'), 1);
-- 다른 사람은 그대로
select tests.login(tests.id('alice'));
select tests.expect_rows(pg_temp.put('avatars', 'a.webp'), 1);
select tests.expect_rows(pg_temp.overwrite('a.webp'), 1);
-- 서비스 키(postgres)는 그대로
select tests.logout();
select tests.expect_rows(format($f$insert into storage.objects (bucket_id, name) values ('avatars', %L)$f$, tests.id('bob') || '/svc.webp'), 1);

-- 풀린 정지 → 다시 됨
update public.account_sanctions set lifted_at = now() where user_id = tests.id('bob');
select tests.login(tests.id('bob'));
select tests.expect_rows(pg_temp.put('avatars', 'c.webp'), 1);
select tests.expect_rows(pg_temp.overwrite('a.webp'), 1);
select tests.logout();

-- 영구 정지 → 막힘
insert into public.account_sanctions (user_id, reason, ends_at) values (tests.id('bob'), 'spam', null);
select tests.login(tests.id('bob'));
select tests.expect_error(pg_temp.put('avatars', 'd.webp'), '42501');
select tests.logout();

-- 끝난 정지 → 됨
update public.account_sanctions set lifted_at = now() where user_id = tests.id('bob') and lifted_at is null;
insert into public.account_sanctions (user_id, reason, ends_at, created_at) values (tests.id('bob'), 'spam', now() - interval '1 second', now() - interval '8 days');
select tests.login(tests.id('bob'));
select tests.expect_rows(pg_temp.put('avatars', 'e.webp'), 1);
select tests.logout();

rollback;
