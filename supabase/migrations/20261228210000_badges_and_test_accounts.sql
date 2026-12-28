-- QA 테스트 계정 표시(todo2 D-82 1번)와 뱃지 실제 지급(todo2 D-68 1번)
--
-- 1. profiles.is_test: 서버만 바꾸는 표시 칸. profiles는 테이블 단위 UPDATE·INSERT 권한 없이 컬럼 grant만 있어 새 컬럼은 사용자가 못 씀
--    20261222110000이 만든 QA 계정 5개(그 파일의 고정 id aaaaaaaa-0000-4000-8000-00000000000{1..5})만 true.
--    닉네임·이메일 모양으로 고르지 않음: 일반 사용자가 qa_tester9라고 지어도 숨겨지지 않게
-- 2. listed_profiles: 사용자 검색·리더보드가 읽는 뷰. QA 계정을 빼고 화면에 쓰는 공개 칸만. 호출자 권한이라 profiles 정책·권한을 그대로 탐
--    (프로필 창·글 작성자 표시는 그대로 profiles를 읽어 QA 계정의 글·프로필은 보통처럼 보임)
-- 3. 뱃지: 서버 트리거만 profiles.badges에 붙임(브라우저는 badges를 못 씀, 20261101090005). 중복 없음, 한 번 받으면 글·방·방문을 지워도 유지
--    first_step    글을 1개 이상 씀
--    pioneer       새 도시를 발견(등록)함 — 하루 3곳 한도·발견자 고정(guard_city_discovery), 이름 길이·빈 이름·제어문자 검사(S-18)가 이미 서버에 있음
--    connector     내가 방장인 채팅방(그룹방·라운지)에 나 말고 다른 사람이 들어옴 — "채팅방을 열어 사람들을 모았어요". 1:1 메시지는 채팅방이 아님
--    globe_trotter 서버가 접속 국가로 확인한 방문의 나라가 3곳 이상. 방문 나라 확인은 20261223100000부터(운영 적용 2026-12-23 23:10쯤),
--                  그 전 방문은 브라우저가 정한 나라라 셈하지 않음. 도시 → 나라는 check_visit_city와 같은 방식으로 찾음
--    influencer(글 하나에 좋아요 50)는 지금 사용자 수로 아무도 못 받아 지급하지 않고 화면에서 숨김 (id·문구는 남겨 둠)
--    XP는 주지 않음 (뱃지에 XP를 준다는 설계가 없음, XP는 기존 트리거 그대로)
--    QA 계정도 앞으로의 활동으로는 받음 (뱃지 지급을 실제로 확인하는 데 씀). 소급 지급에서만 뺌
-- 4. 소급: 이미 조건을 채운 기존 사용자에게 지급 (QA 계정 제외)

-- 1. QA 계정 표시
alter table public.profiles add column is_test boolean not null default false;
update public.profiles set is_test = true
  where id in (select ('aaaaaaaa-0000-4000-8000-00000000000' || n)::uuid from generate_series(1, 5) n);

-- 2. 검색·리더보드용 목록
create view public.listed_profiles with (security_invoker = true) as
  select p.id, p.username, p.avatar_url, p.country_code, p.xp from public.profiles p where not p.is_test;
revoke all on public.listed_profiles from public, anon, authenticated;
grant select on public.listed_profiles to anon, authenticated;

-- 3. 뱃지: 이 사용자가 지금 조건을 채운 뱃지 중 아직 없는 것만 붙임 (조건이 한곳에 있어 트리거·소급이 같은 규칙)
create function private.award_badges(p_uid uuid) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_earned text[];
begin
  v_earned := array_remove(array[
    case when exists (select 1 from public.posts x where x.author_id = p_uid) then 'first_step' end,
    case when exists (select 1 from public.cities x where x.discoverer_id = p_uid) then 'pioneer' end,
    case when exists (select 1 from public.chat_rooms r join public.room_members m on m.room_id = r.id
                      where r.created_by = p_uid and m.user_id <> p_uid) then 'connector' end,
    case when (select count(distinct c.country_code) from public.visits v
               cross join lateral (select x.country_code from public.cities x where lower(x.display_name) = v.city_id
                                   order by x.is_official desc nulls last, x.created_at limit 1) c
               where v.user_id = p_uid and v.created_at >= timestamptz '2026-12-24 00:00:00+09') >= 3 then 'globe_trotter' end
  ], null);
  -- 동시에 두 번 불려도 행 잠금 뒤 다시 확인하는 WHERE·SET이 지금 badges를 보므로 중복이 생기지 않음
  update public.profiles p
    set badges = coalesce(p.badges, '[]') || (select jsonb_agg(b) from unnest(v_earned) b where not coalesce(p.badges, '[]') ? b)
    where p.id = p_uid and not coalesce(p.badges, '[]') ?& v_earned;
end $$;

-- 글·도시·방문은 tg_argv[0] 칸의 사용자, 방 멤버는 들어온 사람이 아니라 그 방의 방장
create function private.award_badges_trigger() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
begin
  if tg_table_name = 'room_members' then
    v_id := (select r.created_by from public.chat_rooms r where r.id = v_id);
  end if;
  perform private.award_badges(v_id);
  return null;
end $$;

-- 소급 지급 (QA 계정 제외). 함수로 둔 것은 DB 테스트가 같은 규칙을 확인하고, 숨긴 뱃지를 다시 켤 때 다시 돌리려고
create function private.backfill_badges() returns void
language plpgsql
set search_path = ''
as $$
begin
  perform private.award_badges(p.id) from public.profiles p where not p.is_test;
end $$;

revoke all on function private.award_badges(uuid), private.award_badges_trigger(), private.backfill_badges() from public, anon, authenticated;

create trigger trg_badges_post after insert on public.posts
  for each row execute function private.award_badges_trigger('author_id');
create trigger trg_badges_city after insert on public.cities
  for each row execute function private.award_badges_trigger('discoverer_id');
create trigger trg_badges_room_member after insert on public.room_members
  for each row execute function private.award_badges_trigger('room_id');
create trigger trg_badges_visit after insert on public.visits
  for each row execute function private.award_badges_trigger('user_id');

-- 4. 소급
select private.backfill_badges();

-- 되돌리기 (받은 뱃지는 profiles.badges에 남음):
--   drop trigger trg_badges_post on public.posts; drop trigger trg_badges_city on public.cities;
--   drop trigger trg_badges_room_member on public.room_members; drop trigger trg_badges_visit on public.visits;
--   drop function private.backfill_badges(), private.award_badges_trigger(), private.award_badges(uuid);
--   drop view public.listed_profiles; alter table public.profiles drop column is_test;
