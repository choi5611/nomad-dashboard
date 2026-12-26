-- 글 카테고리는 앱이 고르게 하는 4개만 받는다 (todo2 D-09). 다른 값으로 올린 글은 어느 카테고리 탭에도 안 나옴
-- not valid: 이미 있는 글은 검사하지 않고 새로 쓰는 글부터 (2026-12-26 운영 글은 모두 이 4개 안)
alter table public.posts add constraint posts_category_allowed
  check (category in ('experience', 'restaurant', 'cafe', 'tip')) not valid;
