import { toast } from "sonner"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { useStore } from "@/store/useStore"
import { getT } from "@/store/useLocale"
import { userErrorMessage } from "@/utils/errorMessage"

// 내 파일은 모두 '<내 id>/파일' 한 단계 (usePostMedia·useAvatarCrop). Storage 정책도 첫 폴더가 내 id여야 지울 수 있음
const BUCKETS = ["avatars", "post-images", "post-videos"] as const
const PAGE = 100

// 계정을 지우기 전에 내 사진·영상을 지운다 (DB 함수는 Storage 파일을 못 지움).
// 하나라도 못 지우면 멈춤: 계정이 남아 있어야 다시 시도해 마저 지울 수 있음
export async function removeMyFiles(userId: string): Promise<void> {
  for (const bucket of BUCKETS) {
    const storage = supabase.storage.from(bucket)
    const paths: string[] = []
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await storage.list(userId, { limit: PAGE, offset })
      if (error) throw error
      // id가 없는 항목은 폴더 (올리는 곳이 폴더를 만들지 않아 보통 없음)
      paths.push(...data.filter((f) => f.id).map((f) => `${userId}/${f.name}`))
      if (data.length < PAGE) break
    }
    for (let i = 0; i < paths.length; i += PAGE) {
      const chunk = paths.slice(i, i + PAGE)
      const { data, error } = await storage.remove(chunk)
      if (error) throw error
      // 권한이 없으면 오류 없이 빈 목록이 옴
      if ((data?.length ?? 0) < chunk.length) throw new Error(`storage remove incomplete: ${bucket}`)
    }
  }
}

export function useDeleteAccount() {
  // 실패 안내는 여기서 토스트로 함 (ConfirmModal은 끝나면 닫힘)
  const deleteAccount = async (typedUsername: string): Promise<void> => {
    const { user, profile } = useAuth.getState()
    const t = getT().settings
    if (!user || !profile) return
    // 파일부터 지우므로 닉네임은 먼저 확인 (서버도 다시 확인)
    if (typedUsername !== profile.username) {
      toast.error(t.deleteAccountFailed(getT().system.errors.usernameMismatch))
      return
    }
    try {
      await removeMyFiles(user.id)
      const { error } = await supabase.rpc("delete_my_account", { p_username: typedUsername })
      if (error) throw error
    } catch (error) {
      toast.error(t.deleteAccountFailed(userErrorMessage(error)))
      return
    }
    // 서버 세션은 계정과 함께 지워졌으니 이 기기의 세션만 지움 (SIGNED_OUT으로 App이 채팅·캐시를 정리)
    await supabase.auth.signOut({ scope: "local" })
    useAuth.setState({ session: null, user: null, profile: null })
    useStore.getState().closeSettings()
    toast.success(t.accountDeleted)
  }

  return { deleteAccount }
}
