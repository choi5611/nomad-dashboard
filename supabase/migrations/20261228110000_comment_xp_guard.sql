-- 댓글 XP 파밍 막기 (todo2 D-83): 자기 글에 단 댓글은 XP 0, 댓글 XP는 24시간에 100까지(댓글 20개분)
-- 댓글마다 실제로 준 XP를 적어 두고, 본인이 지울 때는 그만큼만 회수 (받지 않은 5가 깎이지 않게)
-- 되돌리기: award_xp_on_comment는 baseline.sql, reclaim_xp_on_comment_delete는 20261221223100_comment_xp_reclaim_own_only.sql 정의로,
--   drop trigger trg_xp_comment_amount on public.comments; drop function private.comment_xp_amount();
--   drop index public.comments_author_id_created_at_idx; alter table public.comments drop column xp_awarded;

-- 이미 있는 댓글은 모두 5를 받았음 (지울 때 예전처럼 5 회수). 새 댓글의 기본값은 0이고 트리거가 정함 (앱은 이 칸을 못 씀: insert 권한이 칸별)
alter table public.comments add column xp_awarded smallint not null default 5 check (xp_awarded between 0 and 5);
alter table public.comments alter column xp_awarded set default 0;
-- 24시간 합계와 도배 제한(enforce_rate_limit)이 작성자·시각으로 셈
create index comments_author_id_created_at_idx on public.comments (author_id, created_at);

create function private.comment_xp_amount() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.author_id = (select author_id from public.posts where id = new.post_id) then
    new.xp_awarded := 0;
  else
    -- shortcut: 같은 사람이 동시에 보낸 댓글은 합계를 서로 못 봐 상한을 조금 넘을 수 있음 (도배 제한 10분 30개 안), 넘는 일이 보이면 잠금
    new.xp_awarded := least(5, greatest(0, 100 - (select coalesce(sum(xp_awarded), 0) from public.comments
      where author_id = new.author_id and created_at > now() - interval '24 hours')));
  end if;
  return new;
end $$;
revoke all on function private.comment_xp_amount() from public, anon, authenticated;
create trigger trg_xp_comment_amount before insert on public.comments
  for each row execute function private.comment_xp_amount();

create or replace function public.award_xp_on_comment()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if new.xp_awarded > 0 then
    update profiles set xp = coalesce(xp, 0) + new.xp_awarded where id = new.author_id;
  end if;
  return new;
end $function$;

create or replace function public.reclaim_xp_on_comment_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is distinct from old.author_id or old.xp_awarded = 0 then
    return old; -- cascade로 지워질 때 auth.uid()는 글·부모 댓글을 지운 사람
  end if;
  update profiles set xp = greatest(coalesce(xp, 0) - old.xp_awarded, 0) where id = old.author_id;
  return old;
end $$;
