-- 사용자가 발견한 도시(priority 3) 중 방문 기록이 하나라도 있는 것의 이름 (UX-21·D-23: 지구본에서 가까이 확대했을 때만 작게 핀)
--   방문 기록은 서버가 접속 국가로 확인하므로(check_visit_city) 아무나 핀을 세우기 어려움
--   부르는 사람 권한으로 읽어서 여행 기록을 숨긴 사람의 방문은 세지 않음 (visits 정책)
--
-- 되돌리기: drop function public.visited_discovered_cities();

create function public.visited_discovered_cities()
returns setof text language sql stable set search_path = '' as $$
  select c.display_name from public.cities c
  where c.priority = 3 and exists (select 1 from public.visits v where v.city_id = lower(c.display_name))
$$;
