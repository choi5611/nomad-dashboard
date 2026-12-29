-- 계정 정지 + 신고 처리 (todo2 D-45 2번 "정지만", D-46 2단계: 운영자가 신고를 보고 처리)
--   운영자 = auth.users.raw_app_meta_data.admin = true. 사용자가 SQL 편집기에서 직접 넣음 (app_metadata는 본인이 못 바꿈, 저장소에 이메일을 안 적음)
--   정지 = 읽기 전용. 서버가 막는 것: 글·댓글·도시 채팅·DM·좋아요·친구 요청·도시 발견·방문 인증·방 만들기, 프로필 이름·소개·사진, 방 이름·설명·태그
--     남을 방에 초대하기도 막음(room_members에 남을 넣기). 그대로 되는 것: 로그인·읽기·내 것 지우기·신고·차단·방 들어가기·나가기(방장 넘기기 포함)·
--     받은 친구 요청 수락·탈퇴·내보내기 (이의제기·권리 행사 길을 막지 않음)
--     기간이 끝나면 저절로 풀림(ends_at), 영구는 ends_at null. 로그인 자체는 막지 않음 (Auth ban은 서비스 키가 필요해서 안 함)
--   신고 처리: admin_* 함수만, 같은 대상의 열린 신고를 한 번에 (기각 / 지우기 / 지우고 정지). 자동 숨김은 여전히 없음 (D-88)
--     처리된 대상은 같은 사람이 다시 신고할 수 있음 (한 번만 = 열린 신고 안에서만, 부분 유일 인덱스)
--     발견 도시를 지워도 그 이름을 글자로 가리키는 글·채팅·방문과 발견 XP·배지는 남음 (도시 표에 없어도 피드·지도는 동작)
--   지운 글의 사진·영상 파일: 운영자 DELETE 정책(맨 아래)을 열고, 운영자 화면이 신고 사본의 경로로 storage.remove를 부름
--     (storage.objects 주인은 supabase_storage_admin이지만 supautils.policy_grants가 postgres에 정책 관리를 허용 — 운영 설정 읽기 조회로 확인)
--   shortcut: 정지 중 Storage 업로드·덮어쓰기는 안 막음 — 기존 업로드·수정 정책을 다시 써야 해서. 정지된 사람은 글을 못 써서 새 파일은 어디에도 안 보이지만,
--     지금 프로필 사진 경로에 파일을 덮어쓰면(API 직접 호출) 사진이 바뀜 → 악용되면 avatars INSERT·UPDATE 정책에 not exists (select from public.my_suspension()) 추가
--   shortcut: 탈퇴하면 정지 기록도 지워져(profiles cascade) 같은 사람이 다시 가입하면 모름, 재가입 막기는 이메일 해시 보관(처리방침 근거 필요) 때
--
-- 되돌리기:
--   drop function public.admin_open_reports(), public.admin_handle_report(text, uuid, text, int), public.admin_suspensions(),
--     public.admin_lift_suspension(uuid), public.my_suspension(), private.admin_remove_target(text, uuid), private.guard_suspended(),
--     private.is_suspended(uuid), private.is_admin() cascade;  -- cascade로 trg_guard_suspended 트리거들도 지워짐
--   drop policy "Admins can delete post media" on storage.objects;
--   drop table public.account_sanctions;
--   drop index public.reports_open_once; alter table public.reports add constraint reports_reporter_id_target_type_target_id_key unique (reporter_id, target_type, target_id);
--   alter table public.reports drop column resolved_at, drop column resolution, drop column resolved_by;

alter table public.reports
  add column resolved_at timestamptz,
  add column resolution text check (resolution in ('dismissed', 'removed', 'suspended')),
  add column resolved_by uuid references public.profiles(id) on delete set null;
create index reports_open_target_idx on public.reports (target_type, target_id) where resolved_at is null;
-- 같은 대상 한 번은 열린 신고 안에서만 (전에는 처리된 뒤에도 영영 다시 신고 못 함 → 정지가 풀린 뒤 또 문제를 일으켜도 같은 신고자는 신고 불가)
alter table public.reports drop constraint reports_reporter_id_target_type_target_id_key;
create unique index reports_open_once on public.reports (reporter_id, target_type, target_id) where resolved_at is null;

create table public.account_sanctions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (reason in ('spam', 'abuse', 'hate', 'sexual', 'impersonation', 'other')), -- 신고 사유와 같은 목록
  ends_at timestamptz, -- null = 영구
  report_id uuid references public.reports(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  lifted_at timestamptz
);
create index account_sanctions_user_idx on public.account_sanctions (user_id) where lifted_at is null;
-- 정책 없음 = 아래 함수(security definer)로만 읽고 씀
alter table public.account_sanctions enable row level security;
revoke all on public.account_sanctions from public, anon, authenticated;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select u.raw_app_meta_data ->> 'admin' = 'true' from auth.users u where u.id = auth.uid()), false)
$$;

create function private.is_suspended(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.account_sanctions s
    where s.user_id = uid and s.lifted_at is null and (s.ends_at is null or s.ends_at > now()))
$$;
revoke all on function private.is_admin() from public, anon, authenticated;
revoke all on function private.is_suspended(uuid) from public, anon, authenticated;

-- 정지된 사람의 쓰기를 막는 트리거 하나 (표마다 정책을 다시 쓰지 않음). 서비스 키·대시보드(auth.uid() 없음)는 그대로
-- 이름이 trg_guard_…라 같은 표의 속도 제한(trg_rl_…)·기본 아바타(trg_profiles_…)보다 먼저 돎 → 정지 중 시도가 한도를 쓰지 않음
create function private.guard_suspended() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_suspended(auth.uid()) then
    return new;
  end if;
  if tg_table_name = 'room_members' then -- 내가 들어가는 것은 그대로, 남을 넣는(초대) 것만 막음
    if new.user_id = auth.uid() then
      return new;
    end if;
  elsif tg_op = 'UPDATE' then -- 프로필·방은 남에게 보이는 칸이 바뀔 때만 (언어·나라·방장 넘기기 등은 그대로)
    if tg_table_name = 'profiles' then
      if (new.username, new.bio, new.avatar_url) is not distinct from (old.username, old.bio, old.avatar_url) then
        return new;
      end if;
    elsif tg_table_name = 'chat_rooms' then
      if (new.name, new.description, new.tags) is not distinct from (old.name, old.description, old.tags) then
        return new;
      end if;
    end if;
  end if;
  raise exception 'suspended' using errcode = 'P0001';
end $$;
revoke all on function private.guard_suspended() from public, anon, authenticated;

create trigger trg_guard_suspended before insert on public.posts for each row execute function private.guard_suspended();
create trigger trg_guard_suspended before insert on public.comments for each row execute function private.guard_suspended();
create trigger trg_guard_suspended before insert on public.messages for each row execute function private.guard_suspended();
create trigger trg_guard_suspended before insert on public.direct_messages for each row execute function private.guard_suspended();
create trigger trg_guard_suspended before insert on public.likes for each row execute function private.guard_suspended();
create trigger trg_guard_suspended before insert on public.friendships for each row execute function private.guard_suspended();
create trigger trg_guard_suspended before insert on public.cities for each row execute function private.guard_suspended();
create trigger trg_guard_suspended before insert on public.visits for each row execute function private.guard_suspended();
create trigger trg_guard_suspended before insert or update on public.chat_rooms for each row execute function private.guard_suspended();
create trigger trg_guard_suspended before update on public.profiles for each row execute function private.guard_suspended();
create trigger trg_guard_suspended before insert on public.room_members for each row execute function private.guard_suspended();

-- 내 정지 (화면 위 안내): 지금 걸린 것 중 가장 늦게 끝나는 것, 없으면 0행
create function public.my_suspension() returns table (reason text, ends_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.reason, s.ends_at from public.account_sanctions s
  where s.user_id = auth.uid() and s.lifted_at is null and (s.ends_at is null or s.ends_at > now())
  order by s.ends_at desc nulls first limit 1
$$;
revoke all on function public.my_suspension() from public, anon;
grant execute on function public.my_suspension() to authenticated;

-- 신고 대상 지우기 (운영자 처리 안에서만). 이미 지운 것은 그대로, 사용자(프로필)는 지울 수 없음
create function private.admin_remove_target(p_type text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  case p_type
    when 'post' then delete from public.posts where id = p_id;
    when 'comment' then delete from public.comments where id = p_id;
    -- 작성자가 지운 것과 같은 모양 (delete_own_message)
    when 'city_message' then update public.messages set deleted_at = now(), content = '삭제된 메시지입니다' where id = p_id and deleted_at is null;
    when 'direct_message' then update public.direct_messages set deleted_at = now(), content = '삭제된 메시지입니다' where id = p_id and deleted_at is null;
    when 'city' then delete from public.cities where id = p_id and priority = 3;
    else raise exception 'cannot_remove' using errcode = '22023';
  end case;
end $$;
revoke all on function private.admin_remove_target(text, uuid) from public, anon, authenticated;

-- 열린 신고를 대상별로 (신고 많은 순, 최대 100개). 내용은 신고 시점 사본(snapshot), 익명 라운지 작성자도 운영자에게는 보임
create function public.admin_open_reports() returns table (
  target_type text, target_id uuid, target_user_id uuid, target_username text, report_count int,
  reasons text[], details text[], snapshot jsonb, first_at timestamptz, last_at timestamptz, target_suspended boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  return query
    select g.target_type, g.target_id, g.target_user_id, p.username, g.n, g.reasons, g.details, g.snapshot, g.first_at, g.last_at,
      private.is_suspended(g.target_user_id)
    from (
      select r.target_type, r.target_id,
        (array_agg(r.target_user_id order by r.created_at desc))[1] as target_user_id,
        count(*)::int as n,
        array_agg(distinct r.reason) as reasons,
        array_remove(array_agg(r.detail order by r.created_at), null) as details,
        (array_agg(r.snapshot order by r.created_at desc))[1] as snapshot,
        min(r.created_at) as first_at, max(r.created_at) as last_at
      from public.reports r
      where r.resolved_at is null
      group by r.target_type, r.target_id
    ) g
    left join public.profiles p on p.id = g.target_user_id
    order by g.n desc, g.last_at desc
    limit 100;
end $$;

-- 같은 대상의 열린 신고를 한 번에 처리. dismiss = 기각, remove = 지우기, suspend = 지우고(지울 수 있는 것이면) 작성자 정지
--   p_days: suspend일 때 1~3650일, null이면 영구. 정지 사유는 열린 신고에서 가장 많은 사유
create function public.admin_handle_report(p_target_type text, p_target_id uuid, p_action text, p_days int default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_report uuid;
  v_reason text;
begin
  if not private.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('dismiss', 'remove', 'suspend') then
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

  if p_action = 'remove' or (p_action = 'suspend' and p_target_type <> 'user') then
    perform private.admin_remove_target(p_target_type, p_target_id);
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
      resolution = case p_action when 'dismiss' then 'dismissed' when 'remove' then 'removed' else 'suspended' end
    where r.target_type = p_target_type and r.target_id = p_target_id and r.resolved_at is null;
end $$;

-- 지금 정지된 계정 (풀어 주기 목록)
create function public.admin_suspensions() returns table (user_id uuid, username text, reason text, ends_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  return query
    select s.user_id, p.username, s.reason, s.ends_at, s.created_at
    from public.account_sanctions s join public.profiles p on p.id = s.user_id
    where s.lifted_at is null and (s.ends_at is null or s.ends_at > now())
    order by s.created_at desc
    limit 200;
end $$;

-- 그 사람의 지금 정지를 모두 풀기 (기록은 남음)
create function public.admin_lift_suspension(p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  update public.account_sanctions s set lifted_at = now()
    where s.user_id = p_user_id and s.lifted_at is null and (s.ends_at is null or s.ends_at > now());
end $$;

revoke all on function public.admin_open_reports(), public.admin_handle_report(text, uuid, text, int),
  public.admin_suspensions(), public.admin_lift_suspension(uuid) from public, anon;
grant execute on function public.admin_open_reports(), public.admin_handle_report(text, uuid, text, int),
  public.admin_suspensions(), public.admin_lift_suspension(uuid) to authenticated;

-- 운영자가 신고 처리로 지운 글의 사진·영상 파일 지우기 (운영자 화면이 사본의 image_urls로 storage.remove)
--   정책에서는 private.is_admin()을 못 부름(authenticated에 private 사용 권한 없음) → 토큰의 app_metadata (운영자 표시를 넣은 뒤 한 번 다시 로그인해야 들어감)
--   storage.objects가 있을 때만: 로컬 e2e Supabase는 Storage를 꺼 둬서(e2e/supabase/config.jsonc) 표가 없음. 운영·CI DB 테스트(스텁)에는 있음
do $$
begin
  if to_regclass('storage.objects') is not null then
    create policy "Admins can delete post media" on storage.objects
      for delete to authenticated
      using (bucket_id in ('post-images', 'post-videos') and (select auth.jwt() -> 'app_metadata' ->> 'admin') = 'true');
  end if;
end $$;
