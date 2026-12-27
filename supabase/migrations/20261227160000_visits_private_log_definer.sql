-- visits 읽기 정책이 남의 profiles.is_private_log를 호출한 사람 권한으로 읽음 (D-27 3단계 앞 조건 ⓑ)
--   3단계에서 그 칸을 남이 못 읽게 줄이면, 남의 방문 기록을 읽는 순간 정책이 권한 오류를 내 방문 기록·발견 도시 핀이 통째로 깨짐
--   그 칸만 private 함수(정의자 권한)로 읽게 바꿈. 동작은 그대로: 본인 것은 다, 남의 것은 여행 기록을 숨기지 않은 사람 것만
--
-- 되돌리기: drop policy "Visits viewable unless travel log is private" on public.visits;
--   create policy "Visits viewable unless travel log is private" on public.visits for select using (
--     auth.uid() = user_id or exists (select 1 from public.profiles p where p.id = visits.user_id and p.is_private_log is false));
--   drop function private.travel_log_visible(uuid);

create function private.travel_log_visible(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = uid and p.is_private_log is false)
$$;
revoke all on function private.travel_log_visible(uuid) from public;
grant execute on function private.travel_log_visible(uuid) to anon, authenticated;

drop policy "Visits viewable unless travel log is private" on public.visits;
-- 프로필 행이 보이는지는 지금처럼 호출한 사람 권한으로(id 칸만): 나중에 프로필 정책이 사람을 숨기면 그 사람 기록도 숨겨지게
create policy "Visits viewable unless travel log is private" on public.visits for select using (
  auth.uid() = user_id
  or (exists (select 1 from public.profiles p where p.id = visits.user_id) and private.travel_log_visible(user_id))
);
