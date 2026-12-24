import type { ReactNode } from "react"

// 내가 차단한 사람의 그룹방·도시 채팅 메시지: 대화 흐름은 남기고 내 화면에서만 접는다 (눌러서 펼칠 수 있음)
export default function BlockedFold({ children }: { children: ReactNode }) {
  return (
    <details>
      <summary className="cursor-pointer select-none text-center text-[11px] text-white/50 font-mono py-1">차단한 사용자의 메시지</summary>
      <div className="mt-2">{children}</div>
    </details>
  )
}
