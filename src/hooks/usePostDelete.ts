import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { toast } from "sonner"
import { updateCachedPost } from "./useInfinitePosts"
import { userErrorMessage } from "@/utils/errorMessage"
import { getT } from "@/store/useLocale"
import { myStorageFile } from "@/utils/media"
import { removeUploads } from "./usePostMedia"

interface UsePostDeleteProps {
  postId: string
  authorId: string
  imageUrls: string[] // 글의 사진·동영상 주소 (지운 뒤 Storage 파일도 지움)
  onDelete?: () => void
}

export function usePostDelete({ postId, authorId, imageUrls, onDelete }: UsePostDeleteProps) {
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false)
  const user = useAuth((state) => state.user)
  const queryClient = useQueryClient()

  const handleDelete = async () => {
    if (!user) {
      toast.error(getT().feed.loginRequired)
      return
    }

    if (user.id !== authorId) {
      toast.error(getT().feed.noDeletePermission)
      return
    }

    try {
      // 1. 본문 삭제 (작성자 ID를 조건에 추가하여 RLS 권한을 한 번 더 보증)
      const { error, count } = await supabase
        .from("posts")
        .delete({ count: 'exact' })
        .eq("id", postId)
        .eq("author_id", user.id)

      if (error) throw error

      if (count === 0) {
        console.warn("⚠️ No rows deleted. Potential reasons: Already deleted or permission denied.")
        toast.error(getT().feed.postAlreadyDeleted)
        return
      }

      // 글이 지워진 뒤에만 그 글의 파일을 지운다 (이 프로젝트 Storage의 내 폴더 파일만). 실패해도 글은 이미 지워졌으니 기록만
      await removeUploads(imageUrls.flatMap((url) => myStorageFile(url, user.id, ["post-images", "post-videos"]) ?? []))

      // 2. XP 환수(-10)는 posts DELETE 트리거(reclaim_xp_on_post_delete)가 서버에서 처리.
      // UI 갱신 실패는 게시글 삭제를 되돌리지 않음 (다음 로드 시 반영)
      try {
        await useAuth.getState().fetchProfile(user.id)
      } catch (xpError) {
        console.warn("Profile refresh after delete failed:", xpError)
      }

      toast.success(getT().feed.postDeleted)
      setIsDeleteModalOpen(false)

      // 3. 피드 전체를 비우지 않고 그 글만 캐시에서 뺀다 (스크롤 위치·불러온 페이지 유지)
      // 한 페이지가 짧아지면 '다음 페이지 없음'으로 보이므로 뒤에서 한 번 다시 불러와 맞춘다 (로딩 화면 없음)
      updateCachedPost(queryClient, postId, () => null)
      queryClient.invalidateQueries({ queryKey: ["posts"] })
      if (onDelete) {
        onDelete()
      }

    } catch (error) {
      console.error("❌ Deletion failed:", error)
      toast.error(getT().feed.deleteFailed(userErrorMessage(error)))
    }
  }

  // 삭제 중 표시는 확인 창이 handleDelete의 Promise를 기다리며 함 (UX-18)
  return {
    isDeleteModalOpen,
    setIsDeleteModalOpen,
    handleDelete
  }
}
