-- 1) 내 댓글 고치기: 내용만. 고친 시각은 서버가 적어 화면에 '수정됨'으로 보임 (글 수정 20261231060000과 같은 방식)
--    신고에는 신고한 때의 내용(reports.snapshot)이 그대로 남음
alter table public.comments add column edited_at timestamptz;
grant update (content) on public.comments to authenticated;
-- 차단된 사이면 새 댓글처럼(Comments Auth Insert) 고치기도 막음: 예전 댓글을 고쳐 말을 거는 우회 방지
alter policy "Comments Auth Update" on public.comments with check (
  (select auth.uid()) = author_id
  and not private.is_blocked_between(author_id, (select p.author_id from public.posts p where p.id = comments.post_id)));

create function private.mark_comment_edited() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.content is distinct from old.content then
    if new.content !~ '\S' then
      raise exception 'empty_comment' using errcode = 'P0001';
    end if;
    new.edited_at := now();
  end if;
  return new;
end $$;
revoke execute on function private.mark_comment_edited() from public;
create trigger trg_mark_comment_edited before update on public.comments for each row execute function private.mark_comment_edited();
create trigger trg_guard_suspended_edit before update of content on public.comments for each row execute function private.guard_suspended();

-- 2) 댓글을 지워도 남이 단 답글은 남김. 전에는 부모를 지우면(탈퇴·운영자 삭제 포함) 답글까지 말없이 지워졌음
--    parent_id가 이미 없는 댓글을 가리킬 수 있게 외래 키를 뺌 → 화면은 부모가 없는 답글 위에 '삭제된 댓글'을 보임. 글을 지우면 전처럼 모두 지워짐(post_id)
alter table public.comments drop constraint comments_parent_same_post_fkey, drop constraint comments_parent_id_fkey;
alter table public.comments drop constraint comments_id_post_id_key; -- 위 복합 외래 키만 쓰던 것

-- 외래 키가 하던 검사(N15): 답글의 부모는 같은 글의 댓글만. 부모가 지워졌어도 남은 답글들 아래에는 이어서 달 수 있음
create function private.check_comment_parent() returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.comments c where c.post_id = new.post_id and new.parent_id in (c.id, c.parent_id)) then
    raise exception 'parent comment not found' using errcode = '23503';
  end if;
  return new;
end $$;
revoke execute on function private.check_comment_parent() from public;
create trigger trg_check_comment_parent before insert or update of parent_id, post_id on public.comments
  for each row when (new.parent_id is not null) execute function private.check_comment_parent();
