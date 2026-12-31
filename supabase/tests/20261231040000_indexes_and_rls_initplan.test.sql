-- 20261231040000_indexes_and_rls_initplan: 정책이 auth.uid()를 한 번만 계산하고, 보이는 범위는 그대로
begin;

-- 1. 감싸지 않은 auth.uid()가 남은 정책이 없음 (앞으로 만드는 정책도 여기서 걸림)
do $$
declare v text;
begin
  select string_agg(c.relname || '.' || p.polname, ', ') into v
  from pg_policy p join pg_class c on c.oid = p.polrelid
  where c.relnamespace = 'public'::regnamespace
    and regexp_replace(concat_ws(' ', pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)), '\(\s*SELECT auth\.uid\(\) AS uid\)', '', 'g') like '%auth.uid()%';
  if v is not null then raise exception 'FAIL: auth.uid()를 (select auth.uid())로 감싸야 함: %', v; end if;
  if (select count(*) from pg_policy where polrelid = 'public.room_members'::regclass and polcmd = 'r') <> 1 then
    raise exception 'FAIL: room_members 읽기 정책은 하나여야 함';
  end if;
end $$;

-- 2. room_members 읽기 범위: 그룹은 멤버끼리 다 보고, 라운지(익명)는 자기 줄만, 밖의 사람·비로그인은 못 봄
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
insert into chat_rooms (id, name, created_by, is_open, is_anonymous) values
  (tests.id('G'), 'G', tests.id('alice'), false, false), (tests.id('L'), 'L', tests.id('alice'), true, true);
insert into room_members (room_id, user_id)
  select r, tests.id(u) from unnest(array[tests.id('G'), tests.id('L')]) r, unnest(array['alice', 'bob']) u;

select tests.login(tests.id('bob'));
select tests.expect_rows($$select 1 from room_members where room_id = tests.id('G')$$, 2);
select tests.expect_rows($$select 1 from room_members where room_id = tests.id('L')$$, 1);
select tests.expect_rows($$select 1 from room_members where room_id = tests.id('L') and user_id = tests.id('bob')$$, 1);
select tests.login(tests.id('carol'));
select tests.expect_rows($$select 1 from room_members where room_id in (tests.id('G'), tests.id('L'))$$, 0);
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select tests.expect_rows($$select 1 from room_members where room_id in (tests.id('G'), tests.id('L'))$$, 0);

rollback;
