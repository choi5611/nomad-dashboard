-- 20261222141100_city_activity: 지구본 도시 활동 점수 (최근 30분 글 3점·도시 채팅 1점, 도시 id는 소문자로 묶음)
--   예전 브라우저 계산(useCityActivity)과 같아야 함: 빈 도시 id는 빼고, 지운 채팅(deleted_at)도 셈, 30분 정각은 뺌
begin;

select tests.create_user('alice'), tests.create_user('bob');

-- 앱처럼 로그인한 사용자가 글·채팅을 남김 (도시 id는 대소문자가 섞일 수 있음)
select tests.login(tests.id('alice'));
insert into posts (author_id, city_id, category, content) values
  (tests.id('alice'), 'Zz-Seoul', 'free', '글'),
  (tests.id('alice'), 'zz-tokyo', 'free', '오래된 글');
insert into messages (content, author_id, city_id) values
  ('채팅', tests.id('alice'), 'zz-seoul'),
  ('지운 채팅', tests.id('alice'), 'zz-tokyo'),
  ('29분 59초', tests.id('alice'), 'zz-osaka'),
  ('30분 정각', tests.id('alice'), 'zz-osaka'),
  ('빈 도시', tests.id('alice'), '');
select tests.login(tests.id('bob'));
insert into messages (content, author_id, city_id) values ('bob 채팅', tests.id('bob'), 'ZZ-SEOUL');
select tests.logout();

-- 시각 조정 (now()는 트랜잭션 시작 시각으로 고정이라 경계가 정확함)
update posts set created_at = now() - interval '31 minutes' where content = '오래된 글' and author_id = tests.id('alice');
update messages set deleted_at = now() where content = '지운 채팅' and author_id = tests.id('alice');
update messages set created_at = now() - interval '29 minutes 59 seconds' where content = '29분 59초' and author_id = tests.id('alice');
update messages set created_at = now() - interval '30 minutes' where content = '30분 정각' and author_id = tests.id('alice');

create function pg_temp.activity() returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(city_id, score), '{}') from public.city_activity() where city_id like 'zz-%' or city_id = ''
$$;

-- 로그인 안 한 브라우저(지구본은 로그인 전에도 보임)와 로그인한 사용자 모두 같은 값
select tests.login_anon();
select tests.ok(pg_temp.activity() = '{"zz-seoul": 5, "zz-tokyo": 1, "zz-osaka": 1}',
  '글 3 + 채팅 1 + 대문자 채팅 1 = 5, 31분 전 글은 빼고 지운 채팅은 셈, 29분 59초는 넣고 30분 정각은 뺌, 빈 도시 id 뺌: ' || pg_temp.activity()::text);
select tests.login(tests.id('bob'));
select tests.ok(pg_temp.activity() = '{"zz-seoul": 5, "zz-tokyo": 1, "zz-osaka": 1}', '로그인해도 같음');

-- 도시마다 한 줄 (소문자로 묶임)
select tests.ok((select count(*) from city_activity() where city_id like 'zz-%') = 3, '도시 3개, 대소문자 다른 seoul은 한 줄');

-- 함수 성격: 호출자 권한(RLS 그대로), search_path 고정, anon·authenticated 실행 가능
select tests.logout();
select tests.ok((select not prosecdef and proconfig = array['search_path=""'] and provolatile = 's'
  from pg_proc where oid = 'public.city_activity()'::regprocedure), 'security invoker · search_path '''' · stable');
select tests.ok(has_function_privilege('anon', 'public.city_activity()', 'execute')
  and has_function_privilege('authenticated', 'public.city_activity()', 'execute'), 'anon·authenticated 실행 가능');

rollback;
