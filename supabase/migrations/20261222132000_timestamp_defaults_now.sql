-- 시각 기본값을 세션 시간대와 상관없는 now()로 (timezone('utc', now())는 세션 시간대에 따라 값이 달라짐)
-- 운영 세션은 UTC라 지금까지 들어간 값은 now()와 같음. 기존 행은 안 바꿈
-- 되돌리기: 각 컬럼 set default timezone('utc'::text, now())
alter table public.posts alter column created_at set default now();
alter table public.comments alter column created_at set default now();
alter table public.messages alter column created_at set default now();
alter table public.likes alter column created_at set default now();
alter table public.notifications alter column created_at set default now();
alter table public.visits alter column visited_at set default now();
alter table public.profiles alter column updated_at set default now();
