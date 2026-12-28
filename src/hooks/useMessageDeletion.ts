import { useCallback, useState } from "react"
import { toast } from "sonner"
import { userErrorMessage } from "@/utils/errorMessage"
import { supabase } from "@/lib/supabase"
import { getT } from "@/store/useLocale"
import { useStore } from "@/store/useStore"

// DB 함수(delete_own_message)가 원문 대신 넣는 문구와 같게 (저장된 값이라 번역하지 않음, 화면은 deleted_at을 보고 t.chat.deleted를 그림)
const DELETED_CONTENT = '삭제된 메시지입니다'

// 보낸 지 5분 안 내 메시지 삭제 + 삭제 상태 표시 (DM·방은 useMessages, 도시는 useCityChat)
// 내 삭제와 실시간 UPDATE 이벤트를 id → deleted_at 하나로 모아, 히스토리 캐시든 실시간 버퍼든 같은 메시지를 삭제 상태로 보여 준다
export function useMessageDeletion() {
  const [deletedAt, setDeletedAt] = useState<Record<string, string>>({})

  const markDeleted = useCallback((id: string, at: string) => {
    setDeletedAt(prev => (prev[id] ? prev : { ...prev, [id]: at }))
    useStore.getState().markPreviewDeleted(id) // 대화 목록 미리보기가 이 메시지면 '삭제된 메시지'로 (D-03)
  }, [])

  const withDeleted = useCallback(<T extends { id: string; content: string; deleted_at?: string | null }>(m: T): T =>
    deletedAt[m.id] && !m.deleted_at ? { ...m, content: DELETED_CONTENT, deleted_at: deletedAt[m.id] } : m,
  [deletedAt])

  // 5분 판정은 화면에서도 하지만 최종 판단은 서버. 메시지 항목(memo)이 다시 그려지지 않게 같은 함수 유지
  const deleteMessage = useCallback(async (id: string) => {
    const { error } = await supabase.rpc('delete_own_message', { p_id: id })
    if (error) {
      toast.error(getT().chat.deleteMessageFailed(userErrorMessage(error)))
      return
    }
    markDeleted(id, new Date().toISOString())
  }, [markDeleted])

  return { markDeleted, withDeleted, deleteMessage }
}
