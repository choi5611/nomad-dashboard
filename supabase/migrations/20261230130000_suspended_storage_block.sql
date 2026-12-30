-- 정지된 사람은 Storage에 파일을 새로 올리거나 덮어쓰지 못함 (20261230000000 계정 정지의 shortcut 해소)
--   빈틈: 정지 중에도 지금 프로필 사진 경로에 파일을 덮어쓰면(API 직접 호출, avatars UPDATE 정책) 같은 주소의 사진이 바뀌어 모두에게 보였음.
--     새 파일 올리기(세 통 INSERT)도 공개 주소가 생겨 정지 중 파일 올려 두는 곳으로 쓸 수 있었음
--   방법: 기존 정책은 그대로 두고 RESTRICTIVE 정책(기존 permissive 정책과 AND로 묶임) 두 개만 더함
--     지우기·읽기는 안 막음: 정지 중 탈퇴(내 파일 지우기)·사진 바꾸고 예전 파일 지우기는 되어야 함
--   검사는 public.my_suspension()(authenticated 실행 가능, security definer) — 정책 안에서는 private.is_suspended를 못 부름(private 사용 권한 없음)
--   서비스 키는 RLS를 건너뛰어 그대로, 비로그인은 원래 정책(첫 폴더 = auth.uid())으로 이미 못 올림
--   웹: 내 폴더 올리기가 RLS에 걸리면 my_suspension()으로 정말 정지인지 확인한 뒤 정지 문구로 (src/hooks/myFiles.ts uploadFailure — 로그인이 끊겨 비로그인으로 나가도 RLS에 걸림)
--   storage.objects가 있을 때만: 로컬 e2e Supabase는 Storage를 꺼 둬서 표가 없음. 운영·CI DB 테스트(스텁)에는 있음
--
-- 되돌리기:
--   drop policy "Suspended users cannot upload" on storage.objects;
--   drop policy "Suspended users cannot overwrite" on storage.objects;
do $$
begin
  if to_regclass('storage.objects') is not null then
    create policy "Suspended users cannot upload" on storage.objects
      as restrictive for insert to authenticated
      with check (not exists (select 1 from public.my_suspension()));
    create policy "Suspended users cannot overwrite" on storage.objects
      as restrictive for update to authenticated
      using (not exists (select 1 from public.my_suspension()))
      with check (not exists (select 1 from public.my_suspension()));
  end if;
end $$;
