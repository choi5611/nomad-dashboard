-- 거주 국가 (본인이 고름, 사용자 01-01: 거주 국가만, 출신 국가는 받지 않음) — 담을 자리와 규칙만, 아직 아무도 못 부름
--   새 개인정보라 처리방침 개정과 7일 전 알림이 먼저: 그때까지 함수 실행 권한을 주지 않아 화면을 거치지 않은 호출로도 저장되지 않음
--   → 화면을 올릴 때 새 마이그레이션으로: grant execute on function public.set_residence_country(text), public.admin_set_residence_country(uuid, text) to authenticated;
--   규칙: 바꾸기는 1년에 한 번. 처음 정한 뒤 14일 안에는 한 번 더 자유롭게(잘못 고름). 그 밖의 예외는 운영자 함수로
--   방문 인증·국기는 지금처럼 접속 국가(country_code). 내 데이터 내보내기는 프로필 행 전체라 저절로 들어가고, 탈퇴하면 프로필과 함께 지워짐
-- 되돌리기: drop function public.set_residence_country(text), public.admin_set_residence_country(uuid, text);
--   alter table public.profiles drop column residence_country, drop column residence_set_at, drop column residence_changes;
alter table public.profiles
  add column residence_country text check (residence_country ~ '^[A-Z]{2}$'), -- shortcut: 모양만 봄, 없는 코드(ZZ)도 들어감. 문제가 보이면 나라 목록과 비교
  add column residence_set_at timestamptz,
  add column residence_changes int not null default 0;

create function public.set_residence_country(p_country text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.profiles;
begin
  select * into v from public.profiles where id = auth.uid() for update;
  if not found then
    raise exception 'login required' using errcode = '42501';
  end if;
  if p_country is null or p_country !~ '^[A-Z]{2}$' then
    raise exception 'invalid_country' using errcode = 'P0001';
  end if;
  if v.residence_country = p_country then
    return;
  end if;
  if v.residence_country is not null
     and not (v.residence_changes = 0 and v.residence_set_at > now() - interval '14 days')
     and v.residence_set_at > now() - interval '1 year' then
    raise exception 'residence_cooldown' using errcode = 'P0001';
  end if;
  update public.profiles set residence_country = p_country, residence_set_at = now(),
    residence_changes = residence_changes + (v.residence_country is not null)::int
    where id = v.id;
end $$;

-- 운영자: 이사처럼 1년을 기다릴 수 없을 때. 바꾼 때는 새로 적음
create function public.admin_set_residence_country(p_user_id uuid, p_country text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  update public.profiles set residence_country = p_country, residence_set_at = now(), residence_changes = residence_changes + 1 where id = p_user_id;
  if not found then
    raise exception 'user not found' using errcode = '23503';
  end if;
end $$;

revoke all on function public.set_residence_country(text), public.admin_set_residence_country(uuid, text) from public, anon, authenticated;
