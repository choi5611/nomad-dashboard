-- 정지 중 탈퇴한 사람이 같은 이메일로 다시 가입해 정지를 피하는 것을 막는다 (todo2 D-90, 사용자 12-30 "ㅇㅇ 만들어")
--   남기는 것: 이메일(소문자·앞뒤 공백 제거·+태그 제거·gmail 점 제거)의 HMAC-SHA256과 만료 시각뿐. 사용자 id·사유·닉네임·IP는 안 남김
--   언제: 2027-01-06 0시(한국, 처리방침 개정 시행일)부터, 정지가 살아 있는 계정이 지워질 때 (본인 탈퇴·대시보드 삭제 모두 auth.users 삭제)
--   기간: 정지가 끝나는 때까지, 영구 정지는 삭제한 때부터 1년. 만료된 값은 매일 핑(keep_alive 갱신)과 가입 확인 때 지움
--   막는 곳: auth.users에 넣기(이메일·구글·깃허브 가입)와 이메일 바꾸기. 가입이 실패하고 Auth는 "Database error saving new user"를 돌려줌
--   근거: 개인정보 보호법 제15조 제1항 제6호(정당한 이익), 처리방침 3번 (개정 예고 2026-12-30)
--   키: Vault 'signup_block_key' — 이 마이그레이션이 서버 안에서 무작위로 만듦 (저장소·로그에 없음). 키나 Vault가 없으면 아무것도 막지 않음
--   기간이 지나 다시 가입하면 정지 기록이 없는 새 계정 (탈퇴 때 정지 기록은 계정과 함께 지워짐, 의도: 처리방침의 기간만 남김)
--   트리거는 막힌 이메일일 때만 오류를 냄. 그 밖의 오류(키·Vault·권한 등)는 경고만 남기고 가입·삭제·핑을 그대로 통과 (탈퇴 권리·가입을 막지 않게)
-- shortcut: 다른 이메일로 새로 가입하면 못 막음(이메일만 봄), 본인인증(D-88)을 하게 되면 그 값으로
--
-- 잘못 막힌 사람 풀기 (SQL 편집기): delete from private.signup_blocks where email_hash = private.signup_email_hash('주소');
--
-- 되돌리기:
--   drop trigger trg_block_suspended_signup on auth.users; drop trigger trg_keep_suspension_on_delete on auth.users;
--   drop trigger trg_purge_signup_blocks on public.keep_alive;
--   drop function private.block_suspended_signup(), private.keep_suspension_on_delete(), private.purge_signup_blocks(),
--     private.signup_email_hash(text), private.normalize_email(text), private.signup_block_starts_at();
--   drop table private.signup_blocks; delete from vault.secrets where name = 'signup_block_key';

create table private.signup_blocks (
  email_hash bytea primary key,
  expires_at timestamptz not null
);

-- 같은 받은편지함으로 가는 주소는 같은 값으로 (대소문자, +태그, gmail의 점·googlemail)
create function private.normalize_email(p_email text) returns text
language sql immutable set search_path = '' as $$
  select case when d in ('gmail.com', 'googlemail.com') then replace(l, '.', '') || '@gmail.com' else l || '@' || d end
  from (select split_part(e, '@', 1) as l, split_part(e, '@', 2) as d
        from (select regexp_replace(lower(btrim(p_email)), '\+[^@]*@', '@') as e) x) y
$$;
revoke all on function private.normalize_email(text) from public, anon, authenticated;

-- 키가 없거나 Vault가 없으면 null (가입을 오류로 막지 않게)
create function private.signup_email_hash(p_email text) returns bytea
language plpgsql stable security definer set search_path = '' as $$
declare v_key text;
begin
  if p_email is null or to_regclass('vault.decrypted_secrets') is null then
    return null;
  end if;
  select s.decrypted_secret into v_key from vault.decrypted_secrets s where s.name = 'signup_block_key';
  if coalesce(v_key, '') = '' then
    return null;
  end if;
  return extensions.hmac(private.normalize_email(p_email), v_key, 'sha256');
end $$;
revoke all on function private.signup_email_hash(text) from public, anon, authenticated;

-- 처리방침 개정 예고(2026-12-30)의 시행 시각 전에는 남기지 않음
create function private.signup_block_starts_at() returns timestamptz language sql volatile set search_path = '' as $$
  select timestamptz '2027-01-06 00:00:00+09'
$$;
revoke all on function private.signup_block_starts_at() from public, anon, authenticated;

-- 계정이 지워지기 직전(정지 기록이 cascade로 지워지기 전): 살아 있는 정지가 있으면 이메일 값을 남김
create function private.keep_suspension_on_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_until timestamptz;
  v_hash bytea;
begin
  if now() < private.signup_block_starts_at() then
    return old;
  end if;
  begin
    select max(coalesce(s.ends_at, now() + interval '1 year')) into v_until
      from public.account_sanctions s
      where s.user_id = old.id and s.lifted_at is null and (s.ends_at is null or s.ends_at > now());
    v_hash := private.signup_email_hash(old.email);
    if v_until is not null and v_hash is not null then
      insert into private.signup_blocks as b (email_hash, expires_at) values (v_hash, v_until)
        on conflict (email_hash) do update set expires_at = greatest(b.expires_at, excluded.expires_at);
    end if;
  exception when others then
    raise warning 'signup_block: 기록 건너뜀 (%)', sqlstate; -- 삭제(탈퇴)는 그대로
  end;
  return old;
end $$;
revoke all on function private.keep_suspension_on_delete() from public, anon, authenticated;
create trigger trg_keep_suspension_on_delete before delete on auth.users
  for each row execute function private.keep_suspension_on_delete();

-- 가입·이메일 바꾸기: 막힌 이메일이면 실패 (Auth가 가입 전체를 되돌림)
create function private.block_suspended_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_blocked boolean := false;
begin
  if new.email is null or (tg_op = 'UPDATE' and new.email is not distinct from old.email) then
    return new;
  end if;
  begin
    delete from private.signup_blocks where expires_at <= now();
    v_blocked := exists (select 1 from private.signup_blocks b where b.email_hash = private.signup_email_hash(new.email) and b.expires_at > now());
  exception when others then
    raise warning 'signup_block: 확인 건너뜀 (%)', sqlstate; -- 가입은 그대로
  end;
  if v_blocked then
    raise exception 'signup_blocked' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.block_suspended_signup() from public, anon, authenticated;
create trigger trg_block_suspended_signup before insert or update of email on auth.users
  for each row execute function private.block_suspended_signup();

-- 매일 핑(ping-supabase.yml이 keep_alive를 갱신)할 때 만료된 값을 지움 (cron 없음)
create function private.purge_signup_blocks() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.signup_blocks where expires_at <= now();
  return null;
exception when others then
  raise warning 'signup_block: 만료값 정리 건너뜀 (%)', sqlstate; -- 핑은 그대로
  return null;
end $$;
revoke all on function private.purge_signup_blocks() from public, anon, authenticated;
create trigger trg_purge_signup_blocks after update on public.keep_alive
  for each statement execute function private.purge_signup_blocks();

-- 키: 서버 안에서 무작위 32바이트 (이미 있으면 그대로)
do $$
begin
  if to_regprocedure('vault.create_secret(text, text, text, uuid)') is null then
    return; -- Vault가 없는 DB (CI 테스트 DB): 키 없음 → 아무것도 막지 않음
  end if;
  if not exists (select 1 from vault.secrets where name = 'signup_block_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'signup_block_key', '정지 중 탈퇴한 이메일의 재가입 막기 HMAC 키 (D-90)');
  end if;
end $$;
