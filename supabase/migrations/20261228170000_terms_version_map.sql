-- 개인정보 처리방침에 지도 서비스(OpenFreeMap·NASA GIBS·AWS 지형 자료: 브라우저가 직접 불러 IP 주소와 보고 있는 지도 영역이 전달됨)를 더해 문서 버전을 올림
-- 이 뒤 가입자는 새 버전으로 기록, 이미 가입한 사람의 기록(본 문서 버전)은 그대로 둠
-- 되돌리기: alter table public.profiles alter column terms_version set default '2026-12-28';
alter table public.profiles alter column terms_version set default '2026-12-28.2';
