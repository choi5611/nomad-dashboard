-- 빈 postgres:17에 운영 public 스키마 덤프를 올리기 전에, 덤프가 기대하는 Supabase 쪽 객체만 흉내 낸다
-- 정의는 운영 DB 읽기 조회(2026-12-21) 기준. 운영에서 public이 새로 참조하는 auth 컬럼·역할이 생기면 여기에 추가

-- 역할: 덤프의 GRANT·정책·ALTER DEFAULT PRIVILEGES가 참조하는 것 (운영과 같은 속성)
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role supabase_admin nologin;

-- 확장: 운영처럼 extensions 스키마에 (comments·likes·posts.id 기본값이 extensions.uuid_generate_v4())
create schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
create extension "uuid-ossp" with schema extensions;
create extension pgcrypto with schema extensions;

-- auth: public이 참조하는 것만 (FK 대상 users.id, handle_new_user가 읽는 email·raw_user_meta_data, auth.uid())
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (
  id uuid primary key,
  email varchar(255),
  raw_user_meta_data jsonb
);
-- 운영 정의 그대로
create function auth.uid() returns uuid language sql stable as $$
  select
  coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

-- Realtime: 덤프의 ALTER PUBLICATION supabase_realtime ADD TABLE이 붙을 대상 (wal_level 경고는 테스트와 무관)
create publication supabase_realtime;
