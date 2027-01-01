-- 사용자 신고: 정지하면서 사진·소개 / 닉네임도 한 번에 지우기 (전에는 정지하면 신고가 닫혀, 지우려면 한 번 더 신고해야 했음)
--   새 동작 이름 suspend_remove(사진·소개) · suspend_remove_name(닉네임) · suspend_remove_all(둘 다). 사용자 신고만
--   매개변수는 그대로라 지금 화면의 'suspend'도 전과 같음(프로필은 안 지움). 당사자에게는 정지 알림 + 무엇을 지웠는지 알림
--
-- 되돌리기: 20261230150000_moderation_notice.sql의 public.admin_handle_report 정의를 create or replace로 다시 실행

create or replace function public.admin_handle_report(p_target_type text, p_target_id uuid, p_action text, p_days int default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_report uuid;
  v_reason text;
  v_suspend boolean := p_action like 'suspend%';
  -- 지울 것: suspend_remove·suspend_remove_name·suspend_remove_all은 정지하면서 뒤의 것도 함
  v_clean text := case when p_action like 'suspend\_%' then substr(p_action, length('suspend_') + 1) else p_action end;
begin
  if not private.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('dismiss', 'remove', 'remove_name', 'remove_all', 'suspend', 'suspend_remove', 'suspend_remove_name', 'suspend_remove_all')
    or (p_action in ('remove_name', 'remove_all', 'suspend_remove', 'suspend_remove_name', 'suspend_remove_all') and p_target_type is distinct from 'user') then
    raise exception 'bad_action' using errcode = '22023';
  end if;
  if v_suspend and p_days is not null and p_days not between 1 and 3650 then
    raise exception 'bad_days' using errcode = '22023';
  end if;

  select r.target_user_id, r.id into v_user, v_report from public.reports r
    where r.target_type = p_target_type and r.target_id = p_target_id and r.resolved_at is null
    order by r.created_at desc limit 1
    for update;
  if not found then
    raise exception 'no_open_reports' using errcode = 'P0002';
  end if;

  if v_clean in ('remove', 'remove_all') or (v_suspend and p_target_type <> 'user') then
    perform private.admin_remove_target(p_target_type, p_target_id);
  end if;
  if v_clean in ('remove_name', 'remove_all') then
    perform private.admin_reset_username(p_target_id);
  end if;
  if v_suspend then
    if v_user is null or not exists (select 1 from public.profiles p where p.id = v_user) then
      raise exception 'target_user_gone' using errcode = '23503';
    end if;
    select r.reason into v_reason from public.reports r
      where r.target_type = p_target_type and r.target_id = p_target_id and r.resolved_at is null
      group by r.reason order by count(*) desc, max(r.created_at) desc limit 1;
    insert into public.account_sanctions (user_id, reason, ends_at, report_id, created_by)
      values (v_user, v_reason, case when p_days is null then null else now() + make_interval(days => p_days) end, v_report, auth.uid());
  end if;

  -- 당사자에게 알림 (기각·탈퇴한 사람은 빼고)
  if p_action <> 'dismiss' and exists (select 1 from public.profiles p where p.id = v_user) then
    insert into public.notifications (receiver_id, sender_id, type, detail)
      select v_user, null, 'moderation', d from unnest(array[
        case when v_suspend then 'suspended' end,
        case
          when v_clean = 'suspend' then null -- 정지만: 정지 알림 하나 (글·댓글이 같이 지워져도, 전과 같음)
          when v_clean = 'remove_name' then 'nickname'
          when v_clean = 'remove_all' then 'profile_nickname'
          when p_target_type = 'user' then 'profile'
          else p_target_type
        end
      ]) d where d is not null;
  end if;

  update public.reports r set resolved_at = now(), resolved_by = auth.uid(),
      resolution = case when v_suspend then 'suspended' when p_action = 'dismiss' then 'dismissed' else 'removed' end
    where r.target_type = p_target_type and r.target_id = p_target_id and r.resolved_at is null;
end $$;
