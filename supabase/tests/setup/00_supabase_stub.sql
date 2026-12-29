-- 빈 postgres:17에 운영 public 스키마 덤프를 올리기 전에, 덤프가 기대하는 Supabase 쪽 객체만 흉내 낸다
-- 정의는 운영 DB 읽기 조회(2026-12-21) 기준. 운영에서 public이 새로 참조하는 auth 컬럼·역할이 생기면 여기에 추가

-- 역할: 덤프의 GRANT·정책·ALTER DEFAULT PRIVILEGES가 참조하는 것 (운영과 같은 속성)
-- 역할은 서버 전체에 하나라 같은 서버의 두 번째 DB(CI의 저장소 스키마 비교용)에서는 이미 있음
do $$ begin
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  create role supabase_admin nologin;
exception when duplicate_object then null;
end $$;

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
  raw_user_meta_data jsonb,
  -- 아래는 QA 계정 마이그레이션(20261222110000)이 넣는 컬럼
  instance_id uuid,
  aud varchar(255),
  role varchar(255),
  encrypted_password varchar(255),
  email_confirmed_at timestamptz,
  raw_app_meta_data jsonb,
  created_at timestamptz,
  updated_at timestamptz,
  confirmation_token varchar(255),
  recovery_token varchar(255),
  email_change_token_new varchar(255),
  email_change varchar(255)
);
create table auth.identities (
  id uuid primary key default gen_random_uuid(),
  provider_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  identity_data jsonb not null,
  provider text not null,
  last_sign_in_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  unique (provider_id, provider)
);
-- 운영 정의 그대로
create function auth.uid() returns uuid language sql stable as $$
  select
  coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

-- 운영 정의 그대로
create function auth.jwt() returns jsonb language sql stable as $$
  select
    coalesce(
        nullif(current_setting('request.jwt.claim', true), ''),
        nullif(current_setting('request.jwt.claims', true), '')
    )::jsonb
$$;

-- storage: 마이그레이션이 정책을 만드는 표만 (20261230000000 운영자 파일 삭제). 운영은 supabase_storage_admin 소유에 칸이 더 있음
--   운영에 적용된 정책은 CI가 운영 pg_policies에서 읽어 다시 만듦 (ci.yml db-test) → 그 정책들이 쓰는 foldername도 운영 정의 그대로
create schema storage;
grant usage on schema storage to anon, authenticated, service_role;
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
create function storage.foldername(name text) returns text[] language sql immutable parallel safe as $$
  select (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1]
$$;
grant execute on function storage.foldername(text) to anon, authenticated, service_role;
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to anon, authenticated;

-- Realtime: 덤프의 ALTER PUBLICATION supabase_realtime ADD TABLE이 붙을 대상 (wal_level 경고는 테스트와 무관)
create publication supabase_realtime;

-- realtime: DB에서 보내는 Broadcast(20261228230000 도시 채팅)가 쓰는 것만. 정의는 운영 DB 읽기 조회(2026-12-28) 기준
-- 운영 realtime.messages는 날짜별 파티션이고 컬럼이 더 있음(updated_at·binary_payload 등), 정책은 마이그레이션이 만듦
create schema realtime;
grant usage on schema realtime to anon, authenticated, service_role;
create table realtime.messages (
  topic text not null,
  extension text not null,
  payload jsonb,
  event text,
  private boolean default false,
  inserted_at timestamp without time zone default now() not null,
  id uuid default gen_random_uuid() not null
);
alter table realtime.messages enable row level security;
grant select on realtime.messages to anon, authenticated;
grant insert on realtime.messages to authenticated;
-- 운영 정의 그대로 (Realtime이 채널에 들어올 때 채널 이름을 realtime.topic에 둠)
create function realtime.topic() returns text language sql stable as $$
  select nullif(current_setting('realtime.topic', true), '')::text;
$$;
-- 운영처럼 정의자 권한 아님, 실패하면 경고만 (부르는 쪽 INSERT는 계속)
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
language plpgsql as $$
declare
  generated_id uuid;
  final_payload jsonb;
begin
  begin
    generated_id := gen_random_uuid();
    if payload ? 'id' then
      final_payload := payload;
    else
      final_payload := jsonb_set(payload, '{id}', to_jsonb(generated_id));
    end if;
    execute format('SET LOCAL realtime.topic TO %L', topic);
    insert into realtime.messages (id, payload, event, topic, private, extension)
    values (generated_id, final_payload, event, topic, private, 'broadcast');
  exception
    when others then
      raise warning 'ErrorSendingBroadcastMessage: %', SQLERRM;
  end;
end;
$$;

-- 마이그레이션 기록: supabase/migrate.sh가 읽고 쓰는 컬럼만 (운영은 statements 등 컬럼이 더 있음). 운영의 version은 CI가 복사해 넣음
create schema supabase_migrations;
create table supabase_migrations.schema_migrations (version text primary key, name text);
