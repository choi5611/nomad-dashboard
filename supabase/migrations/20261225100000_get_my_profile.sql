-- 내 프로필 전체(설정 칸 포함)를 읽는 함수 (D-27). 남의 프로필은 공개 칸만 읽게 칸 권한을 줄일 예정이라 본인 칸은 이것으로 읽는다
-- 되돌리기: drop function public.get_my_profile();
create function public.get_my_profile()
returns setof public.profiles
language sql stable security definer set search_path = ''
as $$ select * from public.profiles where id = (select auth.uid()) $$;

revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;
