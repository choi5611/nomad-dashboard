-- 사용자가 발견한 도시(priority 3) 이름 신고 (D-23): 발견 도시가 지구본에 핀으로 보이게 되면서(UX-21) 낙서·광고 이름을 신고할 길
--   대상 작성자는 발견한 사람, 사본은 신고 시점의 이름·나라·좌표. 내가 발견한 도시는 못 함(report_self). 운영 도시(1·2)는 신고 대상 아님
--   fill_report(trg_fill_report)가 먼저 돌아 신고자·한도·비우기를 하고, 이 트리거가 그 뒤에 도시 칸을 채움 (이름 순서)
--
-- 되돌리기:
--   drop trigger trg_fill_report_city on public.reports; drop function private.fill_city_report();
--   alter table public.reports drop constraint reports_target_type_check; alter table public.reports add constraint reports_target_type_check
--     check (target_type in ('post', 'comment', 'city_message', 'direct_message', 'user'));
--   reports_insert 정책은 20261225110000 정의로 다시

alter table public.reports drop constraint reports_target_type_check;
alter table public.reports add constraint reports_target_type_check
  check (target_type in ('post', 'comment', 'city_message', 'direct_message', 'user', 'city'));

create function private.fill_city_report() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then -- 서비스 키·대시보드(운영자)가 넣는 것은 그대로
    return new;
  end if;
  select c.discoverer_id, jsonb_build_object('name', c.name, 'display_name', c.display_name, 'country_code', c.country_code,
      'lat', c.lat, 'lng', c.lng, 'created_at', c.created_at)
    into new.target_user_id, new.snapshot from public.cities c where c.id = new.target_id;
  if new.target_user_id = auth.uid() then
    raise exception 'report_self' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.fill_city_report() from public, anon, authenticated;

create trigger trg_fill_report_city before insert on public.reports
  for each row when (new.target_type = 'city') execute function private.fill_city_report();

drop policy reports_insert on public.reports;
create policy reports_insert on public.reports for insert to authenticated with check (
  reporter_id = (select auth.uid())
  and case target_type
    when 'post' then exists (select 1 from public.posts t where t.id = target_id)
    when 'comment' then exists (select 1 from public.comments t where t.id = target_id)
    when 'city_message' then exists (select 1 from public.messages t where t.id = target_id)
    when 'direct_message' then exists (select 1 from public.direct_messages t where t.id = target_id)
    when 'user' then exists (select 1 from public.profiles t where t.id = target_id)
    when 'city' then exists (select 1 from public.cities t where t.id = target_id and t.priority = 3)
    else false
  end
);
