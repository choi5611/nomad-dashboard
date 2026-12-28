-- 가입할 때 시행 중이던 이용약관·개인정보 처리방침 버전과 시각을 남긴다 (todo2 D-58, C27 "가입 때 고지·동의" 기록)
-- 로그인 창이 "계속하면 이용약관과 개인정보 처리방침에 동의"를 보여 준 뒤 가입되므로, 새 프로필에 서버가 기본값으로 채움
-- 브라우저는 profiles를 직접 못 바꾸므로(쓰기 권한 없음) 이 값도 서버만 씀. 읽기는 프로필처럼 공개지만 동의 시각 = 이미 공개인 created_at이라 새로 드러나는 것 없음. 기존 가입자는 비어 있음(다시 동의 받는 흐름은 나중)
-- 문서(public/terms.html·privacy.html)를 고치면 새 마이그레이션으로 기본값 버전을 바꾼다
-- 되돌리기: alter table public.profiles drop column terms_version, drop column terms_accepted_at;
alter table public.profiles add column terms_version text, add column terms_accepted_at timestamptz;
alter table public.profiles alter column terms_version set default '2026-12-28', alter column terms_accepted_at set default now();
