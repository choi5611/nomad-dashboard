-- 글·도시 채팅은 지도에 있는 도시에만 (규칙 R2, 사용자 01-01). 핀은 운영자만 만드는데 API로 직접 넣으면 아무 도시 이름이나 됐음
--   방문 인증(check_visit_city)과 같은 이름 비교: 도시 표시 이름의 소문자. 화면·앱은 이미 이 모양으로 보냄
--   대시보드·서비스 키(auth.uid() 없음)로 넣는 것은 그대로 (도배 제한과 같음)
-- 되돌리기: drop trigger trg_city_exists on public.posts; drop trigger trg_city_exists on public.messages; drop function private.check_city_exists();
create function private.check_city_exists() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not exists (select 1 from public.cities c where lower(c.display_name) = new.city_id) then
    raise exception 'unknown city' using errcode = '23503';
  end if;
  return new;
end $$;
revoke all on function private.check_city_exists() from public, anon, authenticated;
create trigger trg_city_exists before insert on public.posts for each row execute function private.check_city_exists();
create trigger trg_city_exists before insert on public.messages for each row execute function private.check_city_exists();
