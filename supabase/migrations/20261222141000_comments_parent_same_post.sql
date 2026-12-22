-- 답글의 부모(parent_id)는 같은 글의 댓글만 (N15). 운영 위반 0건 확인(2026-12-22)이라 바로 검사
-- (id, post_id) UNIQUE는 복합 외래 키 대상용. parent_id가 null이면 검사 안 함, 부모 삭제 cascade는 기존 comments_parent_id_fkey 그대로
-- 되돌리기:
--   alter table public.comments drop constraint comments_parent_same_post_fkey;
--   alter table public.comments drop constraint comments_id_post_id_key;
alter table public.comments add constraint comments_id_post_id_key unique (id, post_id);
alter table public.comments add constraint comments_parent_same_post_fkey
  foreign key (parent_id, post_id) references public.comments (id, post_id) on delete cascade;
