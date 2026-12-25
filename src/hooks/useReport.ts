import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"

// city_message는 도시 채팅(messages), direct_message는 1:1·그룹방·익명 라운지(direct_messages), user는 프로필
export type ReportTargetType = "post" | "comment" | "city_message" | "direct_message" | "user"

export const REPORT_REASONS = [
  { value: "spam", label: "스팸·광고" },
  { value: "abuse", label: "욕설·괴롭힘" },
  { value: "hate", label: "혐오 표현" },
  { value: "sexual", label: "음란물" },
  { value: "impersonation", label: "사칭" },
  { value: "other", label: "기타" },
] as const
export type ReportReason = (typeof REPORT_REASONS)[number]["value"]

export const REPORT_DETAIL_MAX = 500 // reports.detail CHECK와 같게

// 신고 보내기 (D-46). 신고자·대상 작성자·스냅숏·시각은 서버가 채운다. 자동 숨김·상대 알림 없음
export function useReport() {
  const myId = useAuth((s) => s.user?.id)

  const report = async (targetType: ReportTargetType, targetId: string, reason: ReportReason, detail: string) => {
    if (!myId) throw new Error("not_signed_in") // 버튼은 로그인해야 보이고 창은 로그아웃하면 닫힘 — 혹시 남아도 보내지 않음
    const trimmed = detail.trim()
    // .select()를 붙이지 않는다: 신고 표는 신고자도 못 읽어 RETURNING을 요청하면 42501로 실패
    const { error } = await supabase
      .from("reports")
      .insert({ target_type: targetType, target_id: targetId, reason, ...(trimmed ? { detail: trimmed } : {}) })
    if (error) throw error
  }

  return { report }
}
