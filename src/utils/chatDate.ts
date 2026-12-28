import { getLocale, getT } from "@/store/useLocale"

// 채팅 날짜 구분선 (BUG-32): 기기 시간대 기준 날짜가 바뀌는 지점에 '오늘'·'어제'·'12월 20일 (일)' — 화면 언어로
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

// 앞 메시지와 날짜가 다르면(첫 메시지 포함) 구분선 문구, 같으면 null
export function dayBreakLabel(created: string, prevCreated: string | undefined, now = new Date()): string | null {
  const d = new Date(created)
  if (prevCreated && startOfDay(new Date(prevCreated)) === startOfDay(d)) return null
  const daysAgo = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000)
  if (daysAgo === 0) return getT().chat.today
  if (daysAgo === 1) return getT().chat.yesterday
  return d.toLocaleDateString(getLocale(), {
    ...(d.getFullYear() !== now.getFullYear() && { year: "numeric" }),
    month: "long",
    day: "numeric",
    weekday: "short",
  })
}

// 대화 목록의 마지막 메시지 시각 (D-03, 카카오톡처럼): 오늘은 시각, 어제는 '어제', 올해는 '12월 20일', 그 전은 '2025. 12. 20.'
export function chatListTime(at: string, now = new Date()): string {
  const d = new Date(at)
  const daysAgo = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000)
  if (daysAgo <= 0) return d.toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit" })
  if (daysAgo === 1) return getT().chat.yesterday
  return d.toLocaleDateString(getLocale(), d.getFullYear() === now.getFullYear() ? { month: "long", day: "numeric" } : { dateStyle: "medium" })
}
