-- 보안 2차 (운영 데이터는 바꾸지 않음, 2026-12-22 개수 확인: 대소문자만 다른 닉네임 0쌍, 규칙 밖 도시 0개)
--   1. 여행 기록: 남에게는 is_private_log = false로 확인될 때만 보임 (프로필을 못 읽거나 null이면 숨김). 수정·삭제 권한 회수(앱이 안 씀, 정책도 없었음)
--   2. 닉네임: 대소문자만 다른 이름 금지. 가입 자동 닉네임의 겹침 검사도 대소문자 무시
--   3. 도시: 이름 길이·빈 이름·제어문자·좌표 범위 검사. 수정·삭제는 대시보드만 (앱은 insert·select만)
--   4. keep_alive: 비로그인은 읽기와 pinged_at 갱신만 (ping-supabase.yml이 쓰는 것). 로그인 사용자는 권한 없음
--   5. 트리거 전용 함수의 직접 실행 권한 회수 (트리거는 실행 권한과 상관없이 돎)
--   친구 맞요청 중복은 운영에 friendships_pair_undirected_uniq가 이미 있어 그대로 둠
--
-- 되돌리기:
--   drop policy "Visits viewable unless travel log is private" on public.visits;
--   create policy "Visits viewable unless travel log is private" on public.visits for select
--     using (auth.uid() = user_id or not exists (select 1 from public.profiles p where p.id = visits.user_id and p.is_private_log));
--   grant update, delete on public.visits, public.cities to anon, authenticated;
--   drop index public.profiles_username_lower_uq;  (handle_new_user는 20261221223000 본문으로 create or replace)
--   alter table public.cities drop constraint cities_display_name_check, drop constraint cities_name_check, drop constraint cities_coords_check;
--   grant all on public.keep_alive to anon, authenticated;
--   grant execute on function public.enforce_rate_limit(), public.guard_city_discovery(), public.enforce_username_cooldown(),
--     public.block_system_prefix(), public.check_visit_city() to public;

-- 1. 여행 기록
drop policy "Visits viewable unless travel log is private" on public.visits;
create policy "Visits viewable unless travel log is private" on public.visits for select using (
  auth.uid() = user_id
  or exists (select 1 from public.profiles p where p.id = visits.user_id and p.is_private_log is false)
);
revoke update, delete on public.visits from anon, authenticated;

-- 2. 닉네임 (중복 오류는 기존과 같은 23505라 앱의 "이미 사용 중인 닉네임" 안내가 그대로 뜸)
create unique index profiles_username_lower_uq on public.profiles (lower(username));

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uname text := left(regexp_replace(
    coalesce(new.raw_user_meta_data->>'username', new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1), ''),
    '[^A-Za-z0-9가-힣_]', '', 'g'), 10);
begin
  if length(uname) < 2 then
    uname := 'nomad';
  end if;
  if exists (select 1 from public.profiles where lower(username) = lower(uname)) then
    uname := uname || '_' || left(new.id::text, 4);
  end if;

  insert into public.profiles (id, username, avatar_url)
  values (
    new.id,
    uname,
    coalesce(new.raw_user_meta_data->>'avatar_url', 'https://api.dicebear.com/7.x/avataaars/svg?seed=' || new.id)
  );
  return new;
end;
$$;

-- 3. 도시 (name은 앱이 display_name을 소문자·하이픈으로 바꾼 주소용 이름)
alter table public.cities
  add constraint cities_display_name_check
    check (btrim(display_name) <> '' and char_length(display_name) <= 60 and display_name !~ '[[:cntrl:]]'),
  add constraint cities_name_check check (btrim(name) <> '' and char_length(name) <= 60),
  add constraint cities_coords_check check (lat between -90 and 90 and lng between -180 and 180);
revoke update, delete on public.cities from anon, authenticated;

-- 4. keep_alive
revoke all on public.keep_alive from anon, authenticated;
grant select, update (pinged_at) on public.keep_alive to anon;

-- 5. 트리거 전용 함수
revoke execute on function
  public.enforce_rate_limit(), public.guard_city_discovery(), public.enforce_username_cooldown(),
  public.block_system_prefix(), public.check_visit_city()
from public, anon, authenticated;
