-- 20270101130000_delete_account_files_first: 내 파일이 남아 있으면 탈퇴를 거절하고 아무것도 지우지 않음. 남의 파일은 상관없음
begin;
select tests.create_user('alice'), tests.create_user('bob');
insert into posts (id, author_id, city_id, category, content) values (tests.id('apost'), tests.id('alice'), 'seoul', 'tip', 'alice 글');

-- 막혀야 함: 세 버킷 어디든, 폴더 안의 폴더라도
create function pg_temp.blocked(p_bucket text, p_name text) returns void language plpgsql as $$
begin
  insert into storage.objects (bucket_id, name) values (p_bucket, p_name);
  perform tests.login(tests.id('alice'));
  perform tests.expect_error($q$select public.delete_my_account('alice')$q$, 'P0001');
  perform tests.logout();
  perform tests.ok(exists (select 1 from auth.users where id = tests.id('alice')) and exists (select 1 from posts where id = tests.id('apost')), '거절되면 계정과 글이 그대로: ' || p_bucket);
  delete from storage.objects where bucket_id = p_bucket and name = p_name;
end $$;
select pg_temp.blocked(b, tests.id('alice') || n) from (values ('avatars', '/me.webp'), ('post-images', '/a.webp'), ('post-videos', '/v.mp4'), ('post-images', '/sub/b.webp')) v(b, n);

-- 엣지: 닉네임이 틀리면 파일이 있어도 닉네임 오류가 먼저
insert into storage.objects (bucket_id, name) values ('avatars', tests.id('alice') || '/me.webp');
do $$ begin
  perform tests.login(tests.id('alice'));
  begin
    perform public.delete_my_account('wrong');
    raise exception 'FAIL 틀린 닉네임으로 지워짐';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'username_mismatch' then raise; end if;
  end;
  perform tests.logout();
end $$;
delete from storage.objects where name = tests.id('alice') || '/me.webp';

-- 되어야 함: 내 파일이 없으면 남의 파일이 있어도 탈퇴됨
insert into storage.objects (bucket_id, name) values ('avatars', tests.id('bob') || '/me.webp'), ('post-images', 'x' || tests.id('alice') || '/a.webp');
select tests.login(tests.id('alice'));
select public.delete_my_account('alice');
select tests.logout();
select tests.ok(not exists (select 1 from auth.users where id = tests.id('alice')) and exists (select 1 from auth.users where id = tests.id('bob')), '파일이 없으면 탈퇴됨, bob은 그대로');

-- 막혀야 함: 로그인 안 한 사람
select tests.login_anon();
select tests.expect_error($$select public.delete_my_account('bob')$$, '42501');
select tests.logout();
rollback;
