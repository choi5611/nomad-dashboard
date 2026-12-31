-- 덤프를 올린 뒤에 실행 (public 함수가 있어야 만들 수 있는 것 + 테스트 헬퍼)

-- 운영 auth.users의 가입 트리거 (운영 정의 그대로)
create or replace trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 정지 회피 재가입 막기 트리거 (20261230120000, 운영 정의 그대로). 덤프는 auth 스키마를 안 담아 운영에 들어간 뒤엔 함수만 옴
-- → 함수가 있으면 여기서 만들고, 아직 운영 전(함수 없음)이면 그 마이그레이션이 만듦
do $$
begin
  if to_regprocedure('private.block_suspended_signup()') is not null then
    create or replace trigger trg_block_suspended_signup before insert or update of email on auth.users
      for each row execute function private.block_suspended_signup();
    create or replace trigger trg_keep_suspension_on_delete before delete on auth.users
      for each row execute function private.keep_suspension_on_delete();
  end if;
  if to_regprocedure('private.block_disposable_signup()') is not null then -- 일회용 이메일 (20270101040000)도 같음
    create or replace trigger trg_block_disposable_signup before insert on auth.users
      for each row execute function private.block_disposable_signup();
  end if;
end $$;

-- 테스트 헬퍼 (pgTAP 없이). *.test.sql은 begin; ... rollback;이라 테스트 데이터는 남지 않음
create schema tests;
grant usage on schema tests to anon, authenticated;

-- 이름 → 고정 uuid (테스트 SQL 문자열 안에서도 tests.id('alice')로 같은 값을 쓰려고)
create function tests.id(name text) returns uuid language sql immutable as $$
  select md5(name)::uuid
$$;

-- 가입: auth.users에 넣으면 가입 트리거(handle_new_user)가 profiles를 만든다
-- 가입 시각은 1년 전 (새 계정 제한(20261224120000)에 안 걸리는 보통 계정). 새 계정은 테스트에서 created_at을 바꿈
create function tests.create_user(name text, email text default null, meta jsonb default '{}') returns uuid
language sql as $$
  insert into auth.users (id, email, raw_user_meta_data, created_at)
  values (tests.id(name), coalesce(email, name || '@test.local'), meta, now() - interval '1 year')
  returning id
$$;

-- 이 사용자로 로그인한 상태 (PostgREST처럼 역할 + JWT claims, 트랜잭션이 끝날 때까지)
create function tests.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- 로그인 안 한 브라우저 (anon 키)
create function tests.login_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('role', 'anon', true);
end $$;

-- postgres로 돌아오기 (서비스 키·대시보드처럼 auth.uid()가 없음)
create function tests.logout() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'none', true);
end $$;

-- sql이 실패해야 통과: SQLSTATE가 expected이거나 오류 메시지가 expected(대소문자 무시 정규식)에 맞아야 함
-- 성공하거나 다른 오류로 실패하면 테스트 실패. 실패한 sql의 효과는 되돌려짐
create function tests.expect_error(sql text, expected text) returns void language plpgsql as $$
declare
  succeeded boolean := false;
begin
  begin
    execute sql;
    succeeded := true;
  exception when others then
    if sqlstate <> expected and sqlerrm !~* expected then
      raise exception 'FAIL 다른 오류 (기대: %) [%] %  <- %', expected, sqlstate, sqlerrm, sql;
    end if;
  end;
  if succeeded then
    raise exception 'FAIL 막혀야 하는데 성공 (기대: %)  <- %', expected, sql;
  end if;
end $$;

-- sql(SELECT·INSERT·UPDATE·DELETE)이 처리한 행 수가 n이어야 통과 (RLS에 걸린 UPDATE·DELETE는 오류 없이 0행)
create function tests.expect_rows(sql text, n int) returns void language plpgsql as $$
declare
  got int;
begin
  execute sql;
  get diagnostics got = row_count;
  if got is distinct from n then
    raise exception 'FAIL 행 수 % (기대 %)  <- %', got, n, sql;
  end if;
end $$;

-- 조건이 참이어야 통과
create function tests.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then
    raise exception 'FAIL %', what;
  end if;
end $$;

-- RLS와 상관없이 방 이름으로 id 찾기 (앱처럼 만든 방은 id를 정할 수 없어서)
create function tests.room(name text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.chat_rooms where chat_rooms.name = room.name
$$;
