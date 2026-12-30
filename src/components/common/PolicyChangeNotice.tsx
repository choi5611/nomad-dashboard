import { useState } from "react"
import { useT } from "@/store/useLocale"

// 처리방침 개정 시행 시각 (한국 0시). DB private.vpn_check_starts_at()과 같은 시각
export const POLICY_CHANGE_AT = Date.parse("2027-01-05T00:00:00+09:00")
// 두 번째 개정 (정지 중 탈퇴한 이메일 재가입 막기). DB private.signup_block_starts_at()과 같은 시각
export const SIGNUP_BLOCK_AT = Date.parse("2027-01-06T00:00:00+09:00")

/** 처리방침의 '바뀌면 시행 7일 전부터 이 페이지와 서비스 안에서 알림': 처리방침 링크 옆에 개정마다 시행 전까지만 한 줄 */
export default function PolicyChangeNotice({ className = "" }: { className?: string }) {
  const t = useT()
  const [now] = useState(() => Date.now()) // 처음 그릴 때 한 번 (자정을 넘기면 새로고침 때 사라짐)
  const lines = [
    now < POLICY_CHANGE_AT ? t.common.policyChangeNotice : null,
    now < SIGNUP_BLOCK_AT ? t.common.policyChangeNotice2 : null,
  ].filter((l) => l !== null)
  if (lines.length === 0) return null
  return (
    <p className={`text-[11px] text-amber-300/80 ${className}`}>
      {lines.map((l) => <span key={l} className="block">{l}</span>)}
    </p>
  )
}
