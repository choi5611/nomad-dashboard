-- 글·댓글 하나를 고치는 것은 24시간에 10번까지 (규칙 R9, 사용자 01-01). 글 하나를 계속 바꿔 가며 광고를 돌리지 못하게
--   시간 제한은 없음: 여행 정보는 나중에 고치는 것이 가치. 내용이 그대로면 안 셈. 대시보드·서비스 키는 제외
--   남기는 것: 글·댓글 번호와 고친 시각만, 하루 뒤 다음 수정 때 지움
-- 좋아요는 고칠 일이 없어 남아 있던 UPDATE 권한도 뺌 (정책이 없어 지금도 못 고치지만, xp_awarded 칸이 생겨 한 겹 더)
-- 되돌리기: grant update on public.likes to anon, authenticated; drop trigger trg_limit_edits on public.posts; drop trigger trg_limit_edits on public.comments;
--   drop function private.limit_edits(); drop table private.recent_edits;
create table private.recent_edits (target_id uuid not null, created_at timestamptz not null default now());
create index recent_edits_target_id_idx on private.recent_edits (target_id);
create index recent_edits_created_at_idx on private.recent_edits (created_at);
revoke all on private.recent_edits from public, anon, authenticated;

create function private.limit_edits() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or (to_jsonb(new) ->> 'content', to_jsonb(new) ->> 'category') is not distinct from (to_jsonb(old) ->> 'content', to_jsonb(old) ->> 'category') then
    return new;
  end if;
  delete from private.recent_edits where created_at <= now() - interval '24 hours';
  if (select count(*) from private.recent_edits where target_id = new.id) >= 10 then
    raise exception 'rate_limited:edits' using errcode = 'P0001';
  end if;
  insert into private.recent_edits (target_id) values (new.id);
  return new;
end $$;
revoke all on function private.limit_edits() from public, anon, authenticated;
create trigger trg_limit_edits before update of content, category on public.posts for each row execute function private.limit_edits();
create trigger trg_limit_edits before update of content on public.comments for each row execute function private.limit_edits();

revoke update on public.likes from anon, authenticated;
