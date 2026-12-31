-- XP 하루 상한을 "준 기록"으로 셈 (규칙 R1·R11, 사용자 01-01)
--   댓글: 하루 100은 그대로인데 지금 남은 댓글만 세서, 글쓴이가 글을 지우면(남의 댓글도 지워짐) 받은 XP는 남고 상한은 다시 비었음
--     → 회수되지 않고 지워진 댓글의 XP를 도배 제한의 "지워진 것 기억"(rate_limit_gone)에 같이 적고 상한에 계속 셈. XP는 회수 안 함(댓글 쓴 사람 잘못이 아님)
--   좋아요: 상한이 없었음 → 글쓴이마다 24시간에 100(좋아요 50개). 좋아요마다 실제로 준 XP를 적고(xp_awarded) 취소·글 삭제 때 그만큼만 회수
--     누른 사람이 탈퇴해 사라진 좋아요도 상한에 셈 (계정을 만들어 누르고 탈퇴하기를 반복하지 못하게)
-- 되돌리기: comment_xp_amount는 20261228110000, remember_rate_limited_row는 20261227100000, award_xp_on_like는 baseline.sql,
--   reclaim_xp_on_unlike·reclaim_xp_on_post_delete는 20261228140000 정의로, drop trigger trg_xp_like_amount on public.likes;
--   drop function private.like_xp_amount(); alter table public.likes drop column xp_awarded; alter table private.rate_limit_gone drop column xp;

alter table private.rate_limit_gone add column xp smallint not null default 0;

-- 이미 있는 좋아요는 남의 글이면 2를 받았음. 새 좋아요는 트리거가 정함 (앱은 이 칸을 못 씀: insert 권한이 칸별)
alter table public.likes add column xp_awarded smallint not null default 0 check (xp_awarded between 0 and 2);
update public.likes l set xp_awarded = 2 from public.posts p where p.id = l.post_id and p.author_id <> l.user_id;

create or replace function private.remember_rate_limited_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (to_jsonb(old) ->> tg_argv[0])::uuid;
begin
  -- 탈퇴로 지워지는 행은 건너뜀 (그 계정은 이미 없어 기록할 수 없음)
  if v_uid is not null and old.created_at > now() - interval '1 day'
     and exists (select 1 from auth.users u where u.id = v_uid) then
    delete from private.rate_limit_gone where created_at <= now() - interval '1 day';
    insert into private.rate_limit_gone (kind, user_id, is_anonymous, created_at, xp)
      values (tg_table_name, v_uid, (to_jsonb(old) ->> 'is_anonymous')::boolean, old.created_at,
        -- 본인이 지운 댓글은 XP를 회수하므로(reclaim_xp_on_comment_delete) 0
        case when auth.uid() is distinct from v_uid then coalesce((to_jsonb(old) ->> 'xp_awarded')::smallint, 0) else 0 end);
  end if;
  return null;
end $$;

create function private.gone_xp(p_uid uuid, p_kind text) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(g.xp), 0) from private.rate_limit_gone g
  where g.user_id = p_uid and g.kind = p_kind and g.created_at > now() - interval '24 hours'
$$;
revoke all on function private.gone_xp(uuid, text) from public, anon, authenticated;

create or replace function private.comment_xp_amount() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.author_id = (select author_id from public.posts where id = new.post_id) then
    new.xp_awarded := 0;
  else
    -- shortcut: 같은 사람이 동시에 보낸 댓글은 합계를 서로 못 봐 상한을 조금 넘을 수 있음 (도배 제한 10분 30개 안), 넘는 일이 보이면 잠금
    new.xp_awarded := least(5, greatest(0, 100 - private.gone_xp(new.author_id, 'comments')
      - (select coalesce(sum(xp_awarded), 0) from public.comments where author_id = new.author_id and created_at > now() - interval '24 hours')));
  end if;
  return new;
end $$;

create function private.like_xp_amount() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_author uuid;
begin
  select p.author_id into v_author from public.posts p where p.id = new.post_id;
  new.xp_awarded := 0;
  if v_author is null or v_author = new.user_id then
    return new;
  end if;
  -- 여러 계정이 한꺼번에 눌러도 합계를 차례로 보게 (바로 뒤에 award_xp_on_like가 어차피 이 행을 고침)
  perform 1 from public.profiles where id = v_author for no key update;
  new.xp_awarded := least(2, greatest(0, 100 - private.gone_xp(v_author, 'likes')
    - (select coalesce(sum(l.xp_awarded), 0) from public.posts p join public.likes l on l.post_id = p.id
       where p.author_id = v_author and l.created_at > now() - interval '24 hours')));
  return new;
end $$;
revoke all on function private.like_xp_amount() from public, anon, authenticated;
create trigger trg_xp_like_amount before insert on public.likes for each row execute function private.like_xp_amount();

create or replace function public.award_xp_on_like() returns trigger
language plpgsql security definer set search_path = 'public' as $$
begin
  if new.xp_awarded > 0 then
    update profiles set xp = coalesce(xp, 0) + new.xp_awarded where id = (select author_id from posts where id = new.post_id);
  end if;
  return new;
end $$;

create or replace function public.reclaim_xp_on_unlike() returns trigger
language plpgsql security definer set search_path = 'public' as $$
declare v_author uuid;
begin
  select author_id into v_author from posts where id = old.post_id; -- 글이 지워지는 중이면 없음 (reclaim_xp_on_post_delete가 회수)
  if v_author is null then
    return old;
  end if;
  -- 누른 사람이 없으면 탈퇴로 지워지는 좋아요 (likes.user_id는 profiles FK라 평소 취소에서는 늘 있음): XP는 남기고 상한에 계속 셈
  if exists (select 1 from profiles where id = old.user_id) then
    update profiles set xp = greatest(coalesce(xp, 0) - old.xp_awarded, 0) where id = v_author;
  elsif old.created_at > now() - interval '1 day' and exists (select 1 from auth.users where id = v_author) then
    insert into private.rate_limit_gone (kind, user_id, created_at, xp) values ('likes', v_author, old.created_at, old.xp_awarded);
  end if;
  return old;
end $$;

create or replace function public.reclaim_xp_on_post_delete() returns trigger
language plpgsql security definer set search_path = 'public' as $$
begin
  update profiles
  set xp = greatest(coalesce(xp, 0) - 10 - (select coalesce(sum(xp_awarded), 0) from likes where post_id = old.id), 0)
  where id = old.author_id;
  return old;
end $$;
