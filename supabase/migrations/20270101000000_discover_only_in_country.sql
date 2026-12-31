-- 새 도시는 그 나라에 있을 때만 등록 (개척자 칭호 +100 XP, 사용자 2026-12-31 결정).
-- 전에는 집에서 아무 나라의 새 장소에 글만 써도 최초 발견자가 됐음.
-- 접속 국가는 방문 인증과 같이 서버가 요청 IP로 정한 profiles.country_code. 모르면(null) 등록 못 함.
-- shortcut: 도시의 나라 코드는 화면이 보낸 값이고 VPN도 못 거름, GPS 방문 확인(④)을 켤 때 좌표로 바꿀 것
create or replace function public.guard_city_discovery()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then
    return new; -- 대시보드/서비스 키로 넣는 공식 도시는 제한 없음
  end if;
  new.priority := 3;
  new.is_official := false;
  new.discoverer_id := auth.uid();
  if not exists (select 1 from profiles where id = auth.uid() and country_code = new.country_code) then
    raise exception 'city discovery outside current country' using errcode = 'P0001';
  end if;
  if (select count(*) from cities where discoverer_id = auth.uid() and created_at > now() - interval '1 day') >= 3 then
    raise exception 'daily city discovery limit reached' using errcode = 'P0001';
  end if;
  return new;
end $$;
