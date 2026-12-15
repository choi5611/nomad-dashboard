-- S-09/S-10: Storage 정리
--  1) post-images에 본인 폴더 삭제 정책 추가 (지금은 삭제 정책이 없어 글을 지워도 파일을 못 지움)
--  2) avatars UPDATE 정책에 USING 추가 (지금은 WITH CHECK만 있음) + 로그인 사용자 한정
--  3) 허용 파일 형식을 명시 (image/*는 SVG도 허용)
--
-- 되돌리기:
--   drop policy "Users can delete their own post-images" on storage.objects;
--   avatars UPDATE 정책은 이전 정의(with check만, roles public)로 복원
--   update storage.buckets set allowed_mime_types = array['image/*'] where id in ('avatars','post-images');
--   update storage.buckets set allowed_mime_types = array['video/*'] where id = 'post-videos';

create policy "Users can delete their own post-images" on storage.objects
  for delete to authenticated
  using (bucket_id = 'post-images' and (storage.foldername(name))[1] = (auth.uid())::text);

drop policy if exists "Users can update their own avatar" on storage.objects;
create policy "Users can update their own avatar" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (auth.uid())::text);

update storage.buckets set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
  where id in ('avatars', 'post-images');
update storage.buckets set allowed_mime_types = array['video/mp4', 'video/webm', 'video/quicktime']
  where id = 'post-videos';

-- shortcut: 글 삭제 시 파일 자체를 지우는 코드는 없음 (정책만 열어 둠), 앱에서 storage.remove() 호출을 붙여야 효과가 있음
