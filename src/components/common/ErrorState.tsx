import { AlertTriangle, RotateCw } from "lucide-react"
import { useT } from "@/store/useLocale"

interface ErrorStateProps {
  message: string
  onRetry: () => void
}

// 조회 실패를 '없음'과 구분해 보여 주는 공통 카드 (다시 시도 버튼)
export default function ErrorState({ message, onRetry }: ErrorStateProps) {
  const t = useT()
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-3 py-10 px-6 text-center text-white/50">
      <AlertTriangle className="w-8 h-8 text-amber-400/70" />
      <p className="text-sm">{message}</p>
      <button
        onClick={onRetry}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-cyan-400 bg-cyan-500/10 border border-cyan-500/30 hover:bg-cyan-500/20 transition-colors"
      >
        <RotateCw className="w-3.5 h-3.5" />
        {t.common.retry}
      </button>
    </div>
  )
}
