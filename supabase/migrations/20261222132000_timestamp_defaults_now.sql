-- 시각 기본값을 세션 시간대와 상관없는 now()로
-- timezone('utc', now())는 시간대 없는 UTC 시각을 세션 시간대로 다시 읽음. API 요청에 Prefer: timezone=Etc/GMT-14를 붙이면
-- PostgREST가 set local timezone을 해서 created_at이 14시간 전으로 들어가 글·댓글·도시 채팅 속도 제한이 풀리고, GMT+12면 미래 시각이라 피드 맨 위에 머묾
-- 운영 세션은 UTC라 지금까지 들어간 값은 now()와 같음. 기존 행은 안 바꿈
-- 되돌리기: 각 컬럼 set default timezone('utc'::text, now())
alter table public.posts alter column created_at set default now();
alter table public.comments alter column created_at set default now();
alter table public.messages alter column created_at set default now();
alter table public.likes alter column created_at set default now();
alter table public.notifications alter column created_at set default now();
alter table public.visits alter column visited_at set default now();
alter table public.profiles alter column updated_at set default now();
