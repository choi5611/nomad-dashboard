-- 이용 정지 규칙 정리 (사용자 01-01 결정, R7·R8). 기준: 남에게 닿는 새 행동은 막고, 내 것을 지우거나 내 기록만 남기는 것은 허용
-- 상태 × 행동 표 전체는 supabase/tests/20270101030000_suspension_table.test.sql

-- 받은 친구 요청 수락(status 수정)도 막음. 전에는 보내기(INSERT)만 막혔음. 거절·끊기(삭제)는 그대로 됨
drop trigger trg_guard_suspended on public.friendships;
create trigger trg_guard_suspended before insert or update on public.friendships for each row execute function private.guard_suspended();

-- 방문 인증은 내 기록만 남기는 것이라 허용
drop trigger trg_guard_suspended on public.visits;

-- 랭킹: 정지 중인 사람은 빼고 정지가 끝나면 돌아옴. 정지 여부는 표를 못 읽는 사용자 대신 함수가 봄 (이미 공개된 칸만 돌려줌)
-- 사용자 검색(listed_profiles)에는 그대로 둠: 이름으로 찾았을 때 사라지면 정지된 사실이 드러남
create function public.get_leaderboard() returns table (id uuid, username text, avatar_url text, country_code text, xp int)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.avatar_url, p.country_code, p.xp from public.profiles p
  where not p.is_test and not exists (select 1 from public.account_sanctions s
    where s.user_id = p.id and s.lifted_at is null and (s.ends_at is null or s.ends_at > now()))
  order by p.xp desc nulls last, p.id limit 100
$$;
revoke execute on function public.get_leaderboard() from public;
grant execute on function public.get_leaderboard() to anon, authenticated, service_role;

-- 1년 지난 신고 지우기: 전에는 새 신고가 들어올 때만 지워서(fill_report) 신고가 오래 없으면 1년을 넘겼음 → 매일 핑 때도 지움
create function private.purge_old_reports() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.reports where created_at < now() - interval '1 year';
  return null;
exception when others then
  raise warning '오래된 신고 정리 건너뜀 (%)', sqlstate; -- 핑은 그대로
  return null;
end $$;
revoke execute on function private.purge_old_reports() from public;
create trigger trg_purge_old_reports after update on public.keep_alive for each statement execute function private.purge_old_reports();
