-- 신고 최소판 (D-46): 글·댓글·도시 채팅·메시지(1:1·그룹·라운지)·사용자. 자동 숨김 없음, 운영자는 대시보드에서 보고 알림은 CI 작업(report-digest)
--   신고자는 넣기만 하고 자기 신고도 못 읽음. 작성자(target_user_id)·신고 시점 내용(snapshot)은 서버가 채움 (익명 라운지 작성자는 운영자만 앎)
--   보이는 대상만 신고 가능(정책이 신고자 권한으로 확인), 자기 자신·내 것은 안 됨, 같은 대상 한 번, 하루 20번(새 계정 5번)
--   메시지 신고는 그 메시지와 같은 대화의 앞뒤 3개까지만 저장. 보관 1년(처리방침에 적을 것), 신고자가 탈퇴해도 신고는 남고 신고자만 비움
-- 되돌리기: drop table public.reports; drop function private.fill_report();

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid default auth.uid() references public.profiles(id) on delete set null,
  target_type text not null check (target_type in ('post', 'comment', 'city_message', 'direct_message', 'user')),
  target_id uuid not null,
  target_user_id uuid,
  reason text not null check (reason in ('spam', 'abuse', 'hate', 'sexual', 'impersonation', 'other')),
  detail text check (char_length(detail) <= 500),
  snapshot jsonb,
  created_at timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);
create index reports_created_at_idx on public.reports (created_at);
create index reports_reporter_created_idx on public.reports (reporter_id, created_at);

-- 같은 대화의 메시지 하나를 저장 모양으로 (익명이면 실제 작성자는 sender_id에, 화면 이름은 nickname). fill_report 안에서만 씀
create function private.report_dm_json(d public.direct_messages) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', d.id, 'sender_id', coalesce(d.sender_id, (select a.sender_id from public.anonymous_message_senders a where a.message_id = d.id)),
    'is_anonymous', d.is_anonymous, 'nickname', d.nickname, 'content', d.content, 'created_at', d.created_at, 'deleted', d.deleted_at is not null)
$$;

create function private.fill_report() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_new boolean;
  v_max int;
  d public.direct_messages;
begin
  if v_uid is null then -- 서비스 키·대시보드(운영자)가 넣는 것은 그대로
    return new;
  end if;
  new.reporter_id := v_uid;
  new.created_at := now();
  new.target_user_id := null;
  new.snapshot := null;

  v_new := private.is_new_account(v_uid);
  v_max := case when v_new then 5 else 20 end;
  perform pg_advisory_xact_lock(hashtext('rl:reports'), hashtext(v_uid::text));
  if (select count(*) from public.reports r where r.reporter_id = v_uid and r.created_at > now() - interval '1 day') >= v_max then
    raise exception 'rate_limited:%', case when v_new then 'new_account_reports' else 'reports' end using errcode = 'P0001';
  end if;
  -- shortcut: 1년 지난 신고는 새 신고가 들어올 때 지움 (cron 없음), 신고가 오래 없으면 그만큼 늦게 지워짐
  delete from public.reports r where r.created_at < now() - interval '1 year';

  case new.target_type
    when 'post' then
      select p.author_id, jsonb_build_object('content', p.content, 'image_urls', p.image_urls, 'city_id', p.city_id, 'category', p.category, 'created_at', p.created_at)
        into new.target_user_id, new.snapshot from public.posts p where p.id = new.target_id;
    when 'comment' then
      select c.author_id, jsonb_build_object('content', c.content, 'post_id', c.post_id, 'created_at', c.created_at)
        into new.target_user_id, new.snapshot from public.comments c where c.id = new.target_id;
    when 'city_message' then
      select m.author_id, jsonb_build_object('content', m.content, 'city_id', m.city_id, 'created_at', m.created_at, 'deleted', m.deleted_at is not null)
        into new.target_user_id, new.snapshot from public.messages m where m.id = new.target_id;
    when 'direct_message' then
      select * into d from public.direct_messages x where x.id = new.target_id;
      if found then
        new.target_user_id := (private.report_dm_json(d) ->> 'sender_id')::uuid;
        new.snapshot := jsonb_build_object('room_id', d.room_id, 'message', private.report_dm_json(d), 'context', coalesce((
          select jsonb_agg(private.report_dm_json(c) order by c.created_at) from (
            (select x.* from public.direct_messages x where x.id <> d.id and x.created_at <= d.created_at
               and (case when d.room_id is not null then x.room_id = d.room_id
                         else x.room_id is null and ((x.sender_id = d.sender_id and x.receiver_id = d.receiver_id) or (x.sender_id = d.receiver_id and x.receiver_id = d.sender_id)) end)
             order by x.created_at desc limit 3)
            union all
            (select x.* from public.direct_messages x where x.id <> d.id and x.created_at > d.created_at
               and (case when d.room_id is not null then x.room_id = d.room_id
                         else x.room_id is null and ((x.sender_id = d.sender_id and x.receiver_id = d.receiver_id) or (x.sender_id = d.receiver_id and x.receiver_id = d.sender_id)) end)
             order by x.created_at limit 3)
          ) c), '[]'::jsonb));
      end if;
    when 'user' then
      select p.id, jsonb_build_object('username', p.username, 'avatar_url', p.avatar_url, 'bio', p.bio)
        into new.target_user_id, new.snapshot from public.profiles p where p.id = new.target_id;
    else
      null; -- 틀린 종류는 표의 check가 막음
  end case;

  if new.target_user_id = v_uid then
    raise exception 'report_self' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.fill_report() from public, anon, authenticated;
revoke all on function private.report_dm_json(public.direct_messages) from public, anon, authenticated;

create trigger trg_fill_report before insert on public.reports for each row execute function private.fill_report();

alter table public.reports enable row level security;
-- 신고자 권한으로 대상이 보이는지 확인 (못 보는 DM·없는 대상은 다른 RLS 실패와 같은 오류). SELECT·UPDATE·DELETE 정책 없음 = 대시보드에서만
create policy reports_insert on public.reports for insert to authenticated with check (
  reporter_id = (select auth.uid())
  and case target_type
    when 'post' then exists (select 1 from public.posts t where t.id = target_id)
    when 'comment' then exists (select 1 from public.comments t where t.id = target_id)
    when 'city_message' then exists (select 1 from public.messages t where t.id = target_id)
    when 'direct_message' then exists (select 1 from public.direct_messages t where t.id = target_id)
    when 'user' then exists (select 1 from public.profiles t where t.id = target_id)
    else false
  end
);
revoke all on public.reports from anon, authenticated;
grant insert (target_type, target_id, reason, detail) on public.reports to authenticated;
