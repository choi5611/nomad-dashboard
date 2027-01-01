-- 표를 통째로 비우는 TRUNCATE 권한을 로그인 전·후 사용자에게서 뺌 (한 겹 더: 지금 API로 부를 길은 없지만, TRUNCATE는 RLS를 거치지 않음)
-- 다른 권한(select·insert·update·delete)은 그대로
revoke truncate on all tables in schema public from anon, authenticated;
-- 앞으로 만드는 표에도 붙지 않게
alter default privileges for role postgres in schema public revoke truncate on tables from anon, authenticated;
