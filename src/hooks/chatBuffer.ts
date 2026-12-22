import type { InfiniteData } from "@tanstack/react-query"

// 대화를 켜 둔 동안 실시간으로 쌓이는 메시지는 최근 이만큼만 (PERF-10)
// shortcut: 넘치면 잘린 지점보다 오래된 기록은 다시 열 때 불러옴, 페이지를 시각 커서로 바꾸면 이어서 불러오기 가능
export const MAX_REALTIME = 500

// cutMs: 잘렸으면 남은 것 중 가장 오래된 메시지 시각 — 그 전 기록은 숨긴다 (사이가 비어 보이지 않게)
export interface RealtimeList<T> {
  list: T[]
  cutMs: number | null
}

export function capRealtime<T extends { created_at: string }>(s: RealtimeList<T>, list: T[]): RealtimeList<T> {
  if (list === s.list) return s
  if (list.length <= MAX_REALTIME) return { list, cutMs: s.cutMs }
  const kept = list.slice(-MAX_REALTIME)
  return { list: kept, cutMs: new Date(kept[0].created_at).getTime() }
}

export const keptAfterCut = (cutMs: number | null, m: { created_at: string }) =>
  cutMs === null || new Date(m.created_at).getTime() >= cutMs

// 대화를 떠날 때 위로 불러온 옛 페이지는 버리고 최신 한 페이지만 캐시에 남긴다 (PERF-10)
export function firstPageOnly<T>(d: InfiniteData<T> | undefined): InfiniteData<T> | undefined {
  return d && d.pages.length > 1 ? { pages: d.pages.slice(0, 1), pageParams: d.pageParams.slice(0, 1) } : d
}
