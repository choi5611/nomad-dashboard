-- 화면 언어 (D-56). 웹·앱이 같은 값을 쓴다. null = 브라우저·기기 언어를 따름. 지원 언어가 늘면 check를 새 파일로 바꾼다
-- 남에게 보일 필요 없는 칸: D-27 3단계에서 공개 칸 목록에 넣지 않는다 (본인은 get_my_profile로 읽음)
-- 되돌리기: alter table public.profiles drop column locale;
alter table public.profiles add column locale text check (locale in ('ko', 'en'));
grant update (locale) on public.profiles to authenticated;
