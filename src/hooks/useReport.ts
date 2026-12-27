import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { getT } from "@/store/useLocale"

// city_message는 도시 채팅(messages), direct_message는 1:1·그룹방·익명 라운지(direct_messages), user는 프로필, city는 사용자가 발견한 도시 이름
export type ReportTargetType = "post" | "comment" | "city_message" | "direct_message" | "user" | "city"

const REASON_VALUES = ["spam", "abuse", "hate", "sexual", "impersonation", "other"] as const
export type ReportReason = (typeof REASON_VALUES)[number]
// value는 reports.reason에 저장되는 값, label은 읽는 때의 화면 언어 (D-56)
export const REPORT_REASONS = REASON_VALUES.map((value) => ({
  value,
  get label() {
    return getT().social.reportReasons[value]
  },
}))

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
