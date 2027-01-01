-- 20270101160000_revoke_truncate: 로그인 전·후 사용자는 어떤 표도 통째로 비우지 못한다
begin;
-- 막혀야 함: 모든 표와, 앞으로 만드는 표
create table public.truncate_probe (id int);
select tests.ok(not exists (
  select 1 from pg_class c, unnest(array['anon', 'authenticated']) r
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f') and has_table_privilege(r, c.oid, 'truncate')
), 'public 표에 anon·authenticated TRUNCATE 없음 (새 표 포함)');

-- 되어야 함: 다른 기본 권한과 서버(service_role) 권한은 그대로
select tests.ok(bool_and(has_table_privilege(r, 'public.truncate_probe', p)), r || ' 새 표 ' || string_agg(p, ','))
  from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) p group by r;
select tests.ok(has_table_privilege('service_role', 'public.truncate_probe', 'truncate') and has_table_privilege('service_role', 'public.posts', 'truncate'), 'service_role은 그대로');
select tests.ok(has_table_privilege('authenticated', 'public.posts', 'select') and has_table_privilege('authenticated', 'public.posts', 'delete')
  and has_table_privilege('authenticated', 'public.comments', 'delete') and has_table_privilege('anon', 'public.posts', 'select')
  and has_table_privilege('anon', 'public.cities', 'select'), '글·댓글 읽기·지우기 권한은 그대로');

-- 실제로도 막힘, 내 글 지우기는 그대로
select tests.create_user('alice');
insert into public.posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'tip', '글');
select tests.login(tests.id('alice'));
select tests.expect_error('truncate public.likes', '42501');
select tests.expect_rows($$delete from public.posts where author_id = auth.uid() returning 1$$, 1);
select tests.logout();
rollback;
