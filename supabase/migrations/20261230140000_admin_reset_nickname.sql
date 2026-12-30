-- 신고된 사용자의 닉네임을 운영자가 기본 이름으로 바꿈 (계정 정지의 마지막 빈틈, 사용자 12-30 "닉네임 바꾸기 ㄱㄱ"). 전에는 사진·소개만 지울 수 있어서
--   욕설·사칭 닉네임은 정지로만 막을 수 있었고, 정지해도 그 닉네임은 모두에게 그대로 보였음
--   admin_handle_report에 사용자 신고용 동작 둘: remove_name = 닉네임만, remove_all = 사진·소개 + 닉네임. remove(사진·소개)·정지는 그대로
--     운영자가 확인 창에서 고름 — 사진만 문제인 사람의 멀쩡한 닉네임, 닉네임만 문제인 사람의 사진·소개를 같이 지우지 않게 (감시 세션 지적, 본인 알림은 없음)
--     신고는 한 번 처리하면 닫혀서 둘 다 지울 때는 remove_all 한 번으로. 글·댓글 등 다른 신고에는 못 씀(bad_action)
--   기본 이름 = nomad_ + id 앞 8자리 (14자, 닉네임 규칙 2~15자 안), 남이 쓰면(대소문자 무시) 다음 8자리, 넷 다 겹치면 무작위 8자리, 본인이 이미 그 이름이면 그대로
--     신고 사본(reports.snapshot)에는 신고 때 닉네임이 이미 남음
--   30일 제한: 본인이 바꿀 때만 (enforce_username_cooldown). 닉네임이 바뀐 행에서 바꾼 사람이 본인이 아니면(운영자 함수·대시보드, auth.uid() ≠ 행 주인)
--     제한 검사를 건너뛰고 기록(username_updated_at)을 비움 → 본인이 바로 새 닉네임을 고를 수 있음
--     (전에는 30일 안에 닉네임을 바꾼 사람이면 운영자가 바꿔도 오류, 대시보드에서 고쳐도 본인에게 30일 제한이 새로 걸렸음)
--     닉네임이 안 바뀌는 수정(남이 좋아요를 눌러 XP가 바뀌는 등)은 전처럼 기록을 그대로 둠. 본인 변경은 RLS로 자기 행만이라 제한 그대로
--     같은 닉네임으로 또 바꾸면 다음 신고에서 정지 (정지 중엔 본인이 못 바꿈)
--
-- 되돌리기:
--   20261230000000_account_suspension.sql의 public.admin_handle_report 정의를 create or replace로 다시 실행
--   20261101090005_xp_farming_guards.sql의 public.enforce_username_cooldown 정의를 create or replace로 다시 실행
--   drop function private.admin_reset_username(uuid);

create or replace function public.enforce_username_cooldown()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.username is distinct from old.username then
    if auth.uid() is distinct from new.id then
      new.username_updated_at := null;
      return new;
    end if;
    if old.username_updated_at is not null and old.username_updated_at > now() - interval '30 days' then
      raise exception 'username can be changed once every 30 days' using errcode = 'P0001';
    end if;
    new.username_updated_at := now();
  else
    new.username_updated_at := old.username_updated_at;
  end if;
  return new;
end $$;

create function private.admin_reset_username(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  hex text := replace(p_id::text, '-', '');
  uname text;
  i int := 0;
begin
  -- 10번 안에 못 찾으면 UNIQUE 위반으로 처리 실패 (사실상 없음)
  loop
    uname := 'nomad_' || case when i < 4 then substr(hex, i * 8 + 1, 8) else left(md5(random()::text), 8) end;
    exit when i >= 9 or not exists (select 1 from public.profiles where lower(username) = lower(uname) and id <> p_id);
    i := i + 1;
  end loop;
  update public.profiles set username = uname where id = p_id;
end $$;
revoke all on function private.admin_reset_username(uuid) from public, anon, authenticated;

create or replace function public.admin_handle_report(p_target_type text, p_target_id uuid, p_action text, p_days int default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_report uuid;
  v_reason text;
begin
  if not private.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('dismiss', 'remove', 'remove_name', 'remove_all', 'suspend')
    or (p_action in ('remove_name', 'remove_all') and p_target_type is distinct from 'user') then
    raise exception 'bad_action' using errcode = '22023';
  end if;
  if p_action = 'suspend' and p_days is not null and p_days not between 1 and 3650 then
    raise exception 'bad_days' using errcode = '22023';
  end if;

  select r.target_user_id, r.id into v_user, v_report from public.reports r
    where r.target_type = p_target_type and r.target_id = p_target_id and r.resolved_at is null
    order by r.created_at desc limit 1
    for update;
  if not found then
    raise exception 'no_open_reports' using errcode = 'P0002';
  end if;

  if p_action in ('remove', 'remove_all') or (p_action = 'suspend' and p_target_type <> 'user') then
    perform private.admin_remove_target(p_target_type, p_target_id);
  end if;
  if p_action in ('remove_name', 'remove_all') then
    perform private.admin_reset_username(p_target_id);
  end if;
  if p_action = 'suspend' then
    if v_user is null or not exists (select 1 from public.profiles p where p.id = v_user) then
      raise exception 'target_user_gone' using errcode = '23503';
    end if;
    select r.reason into v_reason from public.reports r
      where r.target_type = p_target_type and r.target_id = p_target_id and r.resolved_at is null
      group by r.reason order by count(*) desc, max(r.created_at) desc limit 1;
    insert into public.account_sanctions (user_id, reason, ends_at, report_id, created_by)
      values (v_user, v_reason, case when p_days is null then null else now() + make_interval(days => p_days) end, v_report, auth.uid());
  end if;

  update public.reports r set resolved_at = now(), resolved_by = auth.uid(),
      resolution = case p_action when 'dismiss' then 'dismissed' when 'suspend' then 'suspended' else 'removed' end
    where r.target_type = p_target_type and r.target_id = p_target_id and r.resolved_at is null;
end $$;
