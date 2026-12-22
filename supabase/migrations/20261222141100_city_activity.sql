-- 지구본 도시 활동: 최근 30분 글 3점·도시 채팅 1점을 도시 id(소문자)로 묶어 센다 (PERF-13·N24)
-- 예전엔 브라우저가 30분 안의 행을 전부 받아 셌음(useCityActivity). 같은 계산: 빈 도시 id는 빼고 지운 채팅도 셈
-- 호출자 권한이라 posts·messages RLS가 그대로 적용됨. 실행 권한은 public 스키마 기본값(anon·authenticated)
-- 되돌리기: drop function public.city_activity();
create function public.city_activity()
returns table (city_id text, score int)
language sql
stable
security invoker
set search_path = ''
as $$
  select lower(a.city_id), sum(a.weight)::int
  from (
    select p.city_id, 3 as weight from public.posts p where p.created_at > now() - interval '30 minutes'
    union all
    select m.city_id, 1 from public.messages m where m.created_at > now() - interval '30 minutes'
  ) a
  where a.city_id <> ''
  group by 1
$$;
