-- 여행 기록을 숨기면 방문에서 나온 칭호(트래블러·글로브트로터)도 숨김 (규칙 R6, 사용자 01-01)
--   전에는 방문한 도시 목록만 숨고 칭호로 "인증한 방문이 있다 / 세 나라를 갔다"가 보였음
--   화면이 아니라 저장된 칭호에서 뺌(API로 직접 읽어도 안 보임). 끄면 방문 기록으로 다시 계산해 돌아옴. 켜 둔 동안은 본인에게도 안 보임
--   나라 국기(접속 국가)와 XP는 방문 기록이 아니라 그대로
-- 되돌리기: drop trigger trg_private_travel_badges on public.profiles; drop function private.sync_travel_badges();
--   award_badges는 20270101010000 정의로, select private.award_badges(id) from public.profiles where is_private_log and not is_test;
CREATE OR REPLACE FUNCTION private.award_badges(p_uid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_earned text[];
  v_private boolean := (select p.is_private_log from public.profiles p where p.id = p_uid);
begin
  v_earned := array_remove(array[
    case when exists (select 1 from public.posts x where x.author_id = p_uid) then 'first_step' end,
    case when exists (select 1 from public.visits v where v.user_id = p_uid and v.created_at >= timestamptz '2026-12-24 00:00:00+09') then 'traveler' end,
    case when exists (select 1 from public.chat_rooms r join public.room_members m on m.room_id = r.id
                      where r.created_by = p_uid and m.user_id <> p_uid) then 'connector' end,
    case when (select count(distinct c.country_code) from public.visits v
               cross join lateral (select x.country_code from public.cities x where lower(x.display_name) = v.city_id
                                   order by x.is_official desc nulls last, x.created_at limit 1) c
               where v.user_id = p_uid and v.created_at >= timestamptz '2026-12-24 00:00:00+09') >= 3 then 'globe_trotter' end
  ], null);
  if v_private then -- 여행 기록을 숨긴 동안은 방문에서 나온 칭호를 주지 않음
    v_earned := array_remove(array_remove(v_earned, 'traveler'), 'globe_trotter');
  end if;
  -- 동시에 두 번 불려도 행 잠금 뒤 다시 확인하는 WHERE·SET이 지금 badges를 보므로 중복이 생기지 않음
  update public.profiles p
    set badges = coalesce(p.badges, '[]') || (select jsonb_agg(b) from unnest(v_earned) b where not coalesce(p.badges, '[]') ? b)
    where p.id = p_uid and not coalesce(p.badges, '[]') ?& v_earned;
end $function$;

create function private.sync_travel_badges() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.is_private_log then
    update public.profiles set badges = badges - array['traveler', 'globe_trotter'] where id = new.id;
  else
    perform private.award_badges(new.id);
  end if;
  return null;
end $$;
revoke all on function private.sync_travel_badges() from public, anon, authenticated;
create trigger trg_private_travel_badges after update of is_private_log on public.profiles
  for each row when (new.is_private_log is distinct from old.is_private_log) execute function private.sync_travel_badges();

-- 이미 숨겨 둔 사람
update public.profiles set badges = badges - array['traveler', 'globe_trotter'] where is_private_log and badges ?| array['traveler', 'globe_trotter'];
