-- 운영 처리 알림: 운영자가 신고를 처리해 내 글·댓글·메시지·도시를 지우거나, 프로필 사진·소개를 지우거나, 닉네임을 바꾸거나, 정지하면
--   당사자 알림함에 한 줄 (사용자 12-30 "ㄱㄱ" — 전에는 아무 말 없이 바뀌어 로그인해 보고서야 알았음, 닉네임 초기화 20261230140000 뒤)
--   알림 종류 'moderation' + detail(무엇을 했는지): post·comment·city_message·direct_message·city(그 내용을 지움), profile(사진·소개),
--     nickname(닉네임), profile_nickname(둘 다), suspended(정지 — 기간·사유·이의는 내 정보의 정지 안내)
--   보낸 사람은 비움 (어느 운영자가 처리했는지 안 보이게) → sender_id NOT NULL을 풀고, 'moderation'만 비고 다른 알림은 지금처럼 꼭 있게 검사
--     차단 알림 거르기(skip_blocked_notification)는 보낸 사람이 없으면 차단 아님으로 통과, 내보내기(export_my_data)는 칸을 통째로 담아 detail도 같이
--   기각은 알리지 않음 (신고당한 줄도 모르게), 당사자가 탈퇴했으면 안 보냄. 사용자는 알림을 쓸 수 없음(INSERT 권한 없음, 그대로)
--   앱(nomad-app)은 알림을 안 씀
--
-- 되돌리기:
--   delete from public.notifications where type = 'moderation';
--   alter table public.notifications drop constraint notifications_moderation_shape, drop column detail, alter column sender_id set not null;
--   20261230140000_admin_reset_nickname.sql의 public.admin_handle_report 정의를 create or replace로 다시 실행

alter table public.notifications
  alter column sender_id drop not null,
  add column detail text,
  add constraint notifications_moderation_shape check (
    case when type = 'moderation'
      then sender_id is null and detail is not null and detail in ('post', 'comment', 'city_message', 'direct_message', 'city', 'profile', 'nickname', 'profile_nickname', 'suspended')
      else sender_id is not null and detail is null
    end
  );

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

  -- 당사자에게 알림 (기각·탈퇴한 사람은 빼고)
  if p_action <> 'dismiss' and exists (select 1 from public.profiles p where p.id = v_user) then
    insert into public.notifications (receiver_id, sender_id, type, detail)
      values (v_user, null, 'moderation', case
        when p_action = 'suspend' then 'suspended'
        when p_action = 'remove_name' then 'nickname'
        when p_action = 'remove_all' then 'profile_nickname'
        when p_target_type = 'user' then 'profile'
        else p_target_type
      end);
  end if;

  update public.reports r set resolved_at = now(), resolved_by = auth.uid(),
      resolution = case p_action when 'dismiss' then 'dismissed' when 'suspend' then 'suspended' else 'removed' end
    where r.target_type = p_target_type and r.target_id = p_target_id and r.resolved_at is null;
end $$;
