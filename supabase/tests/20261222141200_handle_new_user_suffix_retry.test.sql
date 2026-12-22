-- 20261222141200_handle_new_user_suffix_retry: 가입 자동 닉네임이 접미사(_ + id 앞 4자)까지 겹쳐도 가입 성공 (N11)
--   겹치면 id의 다음 4자씩, 그것도 다 겹치면 무작위 4자. 처음 겹칠 때는 예전처럼 _ + id 앞 4자
begin;

create function pg_temp.username_of(name text) returns text language sql as $$
  select username from public.profiles where id = tests.id(name)
$$;
-- id(하이픈 뺀 32자)의 n번째 4자
create function pg_temp.part(name text, n int) returns text language sql as $$
  select substr(replace(tests.id(name)::text, '-', ''), n * 4 + 1, 4)
$$;

-- 처음 겹침: 예전과 같은 _ + id 앞 4자
select tests.create_user('d1', 'x1@a.com', '{"username": "dup"}');
select tests.create_user('d2', 'x2@a.com', '{"username": "dup"}');
select tests.ok(pg_temp.username_of('d2') = 'dup_' || pg_temp.part('d2', 0), '첫 겹침은 _ + id 앞 4자');

-- 접미사까지 겹침 (예전엔 23505로 가입 실패): 누가 이미 dup_<carol id 앞 4자>를 대문자로 쓰고 있음
select tests.create_user('squat', 'x3@a.com', jsonb_build_object('username', upper('dup_' || pg_temp.part('carol', 0))));
select tests.create_user('carol', 'x4@a.com', '{"username": "dup"}');
select tests.ok(pg_temp.username_of('carol') = 'dup_' || pg_temp.part('carol', 1), '접미사도 겹치면 id 다음 4자 (대소문자 무시)');

-- id로 만들 수 있는 접미사 8개가 모두 겹침 → 무작위 4자 (hex), 그래도 가입 성공
create function pg_temp.take(base text, who text) returns void language plpgsql as $$
begin
  for n in 0..7 loop
    perform tests.create_user('taken_' || base || n, null, jsonb_build_object('username', base || '_' || pg_temp.part(who, n)));
  end loop;
end $$;
select tests.create_user('l0', 'x5@a.com', '{"username": "lucky"}');
select pg_temp.take('lucky', 'dave');
select tests.create_user('dave', 'x6@a.com', '{"username": "lucky"}');
select tests.ok(pg_temp.username_of('dave') ~ '^lucky_[0-9a-f]{4}$', '무작위 4자 hex: ' || pg_temp.username_of('dave'));
select tests.ok(pg_temp.username_of('dave') not in (select 'lucky_' || pg_temp.part('dave', n) from generate_series(0, 7) n), 'id 접미사와 다름');

-- 10자 이름도 접미사 포함 15자 (앱 닉네임 규칙 안)
select tests.create_user('t0', 'x7@a.com', '{"username": "abcdefghij"}');
select tests.create_user('t1', 'x9@a.com', '{"username": "t1name"}');
update profiles set username = 'abcdefghij_' || pg_temp.part('erin', 0) where id = tests.id('t1');  -- 가입 이름은 10자로 잘리므로 직접
select tests.create_user('erin', 'x8@a.com', '{"username": "abcdefghij"}');
select tests.ok(pg_temp.username_of('erin') = 'abcdefghij_' || pg_temp.part('erin', 1), '10자 + 다음 4자');

-- 모든 가입이 프로필을 만들었고, 이름은 대소문자 무시로 겹치지 않고 규칙에 맞음
select tests.ok((select count(*) from auth.users) = (select count(*) from profiles), '가입마다 프로필 하나');
select tests.ok(not exists (select lower(username) from profiles group by 1 having count(*) > 1), '대소문자 무시 중복 없음');
select tests.ok(not exists (select 1 from profiles where username !~ '^[a-zA-Z0-9가-힣_]{2,15}$'), '모든 이름이 ^[a-zA-Z0-9가-힣_]{2,15}$');

rollback;
