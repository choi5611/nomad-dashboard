-- 신고된 프로필(사용자 신고)의 사진·소개를 운영자가 지움 (D-46 후속). 전에는 사용자 신고는 지울 수 없어(cannot_remove) 정지만 돼서,
--   음란·사칭 프로필 사진이 정지 중에도 모두에게 보였음
--   지우기 = 프로필 사진·소개를 비움 (닉네임·계정·글은 그대로). 정지는 전처럼 프로필을 안 지움 (admin_handle_report 그대로):
--     사용자 신고는 사진이 아니라 행동(채팅 괴롭힘·도배) 때문인 경우가 많아, 정지할 때마다 멀쩡한 사진·소개를 지우면 되돌릴 수 없음
--     프로필도 문제면 '지우기'로 처리하고, 또 문제를 일으키면 다음 신고에서 정지
--   사진 파일: 운영자 화면이 그 사람의 프로필 사진 폴더를 비움(avatar_url을 비운 뒤라 어디서도 안 쓰는 파일, 신고 뒤 바꾼 사진까지)
--     → 프로필 사진 통에도 운영자 DELETE 정책 (목록은 기존 공개 읽기 정책으로 됨)
--     (글 사진·영상 정책과 같은 방식·같은 확인: 토큰의 app_metadata.admin, storage.objects가 있을 때만)
--
-- 되돌리기:
--   20261230000000_account_suspension.sql의 private.admin_remove_target 정의를 create or replace로 다시 실행
--   drop policy if exists "Admins can delete reported avatars" on storage.objects;

create or replace function private.admin_remove_target(p_type text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  case p_type
    when 'post' then delete from public.posts where id = p_id;
    when 'comment' then delete from public.comments where id = p_id;
    -- 작성자가 지운 것과 같은 모양 (delete_own_message)
    when 'city_message' then update public.messages set deleted_at = now(), content = '삭제된 메시지입니다' where id = p_id and deleted_at is null;
    when 'direct_message' then update public.direct_messages set deleted_at = now(), content = '삭제된 메시지입니다' where id = p_id and deleted_at is null;
    when 'city' then delete from public.cities where id = p_id and priority = 3;
    -- 프로필은 사진·소개만 비움 (닉네임은 그대로: 바꾸려면 30일 제한·형식 검사와 겹쳐서, 필요하면 정지로)
    when 'user' then update public.profiles set avatar_url = null, bio = null where id = p_id;
    else raise exception 'cannot_remove' using errcode = '22023';
  end case;
end $$;
revoke all on function private.admin_remove_target(text, uuid) from public, anon, authenticated;

-- 운영자가 신고 처리로 비운 프로필의 사진 파일 지우기 (운영자 화면이 그 사람 폴더를 목록으로 읽어 storage.remove)
do $$
begin
  if to_regclass('storage.objects') is not null then
    create policy "Admins can delete reported avatars" on storage.objects
      for delete to authenticated
      using (bucket_id = 'avatars' and (select auth.jwt() -> 'app_metadata' ->> 'admin') = 'true');
  end if;
end $$;
