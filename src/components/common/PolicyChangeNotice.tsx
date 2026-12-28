import { useState } from "react"
import { useT } from "@/store/useLocale"

// 처리방침 개정 시행 시각 (2027-01-05 0시 한국). DB private.vpn_check_starts_at()과 같은 시각
export const POLICY_CHANGE_AT = Date.parse("2027-01-05T00:00:00+09:00")

/** 처리방침의 '바뀌면 시행 7일 전부터 이 페이지와 서비스 안에서 알림': 처리방침 링크 옆에 시행 전까지만 한 줄 */
export default function PolicyChangeNotice({ className = "" }: { className?: string }) {
  const t = useT()
  const [before] = useState(() => Date.now() < POLICY_CHANGE_AT) // 처음 그릴 때 한 번 (자정을 넘기면 새로고침 때 사라짐)
  if (!before) return null
  return <p className={`text-[11px] text-amber-300/80 ${className}`}>{t.common.policyChangeNotice}</p>
}
