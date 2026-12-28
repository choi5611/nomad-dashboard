import { cn } from "@/lib/utils"

// 한도의 80%부터 "글자 수/한도"를 보여 줌, 한도에 닿으면 빨갛게 (입력칸 maxLength가 더 못 쓰게 막음 — 붙여 넣은 글이 잘린 것도 이걸로 알 수 있음)
export default function CharCount({ value, max, className }: { value: string; max: number; className?: string }) {
  if (value.length < max * 0.8) return null
  return (
    <span className={cn("text-[11px] tabular-nums", value.length >= max ? "text-red-400" : "text-white/50", className)}>
      {value.length}/{max}
    </span>
  )
}
