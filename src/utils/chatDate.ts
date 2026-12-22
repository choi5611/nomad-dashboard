// 채팅 날짜 구분선 (BUG-32): 기기 시간대 기준 날짜가 바뀌는 지점에 '오늘'·'어제'·'12월 20일 (일)'
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

// 앞 메시지와 날짜가 다르면(첫 메시지 포함) 구분선 문구, 같으면 null
export function dayBreakLabel(created: string, prevCreated: string | undefined, now = new Date()): string | null {
  const d = new Date(created)
  if (prevCreated && startOfDay(new Date(prevCreated)) === startOfDay(d)) return null
  const daysAgo = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000)
  if (daysAgo === 0) return "오늘"
  if (daysAgo === 1) return "어제"
  return d.toLocaleDateString("ko-KR", {
    ...(d.getFullYear() !== now.getFullYear() && { year: "numeric" }),
    month: "long",
    day: "numeric",
    weekday: "short",
  })
}
