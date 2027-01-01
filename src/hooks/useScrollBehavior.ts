import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react"
import { useInView } from "react-intersection-observer"

interface ChatScrollOptions<T> {
  messages: T[]
  isOwn: (m: T) => boolean
  loading: boolean
  hasNextPage: boolean
  isFetchingNextPage: boolean
  loadOlderFailed: boolean // 옛 메시지를 못 받음: 저절로 다시 받지 않고 사용자가 누를 때만 (서버가 아플 때 요청이 쉬지 않고 이어지지 않게)
  fetchNextPage: () => void
}

// 낙관적 메시지가 실제 id로 바뀌어도 같은 메시지로 본다
const keyOf = (m: { id: string; clientKey?: string }) => m.clientKey ?? m.id

// 채팅 목록 스크롤 (도시 채팅·DM·방 공통, CH-02): 처음엔 맨 아래, 새 메시지 따라 내리기/알림, 위 끝에서 옛 메시지 불러오고 보던 자리 유지
export function useScrollBehavior<T extends { id: string; clientKey?: string }>({
  messages,
  isOwn,
  loading,
  hasNextPage,
  isFetchingNextPage,
  loadOlderFailed,
  fetchNextPage,
}: ChatScrollOptions<T>) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [isScrolledUp, setIsScrolledUp] = useState(false)
  // 사용자가 본 마지막 메시지 — 올려 보는 중에 이것과 다른 남의 메시지가 맨 아래에 오면 알림
  const [seenKey, setSeenKey] = useState<string | null>(null)
  const lastKeyRef = useRef<string | null>(null)

  const last = messages.at(-1)
  const lastKey = last ? keyOf(last) : null

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    // 바닥에서 50px 이상 떨어져 있으면 "올려본 상태"
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 50
    // 바닥에 있었거나 지금 바닥이면 마지막 메시지까지 본 것
    if (atBottom || !isScrolledUp) setSeenKey(lastKey)
    setIsScrolledUp(!atBottom)
  }

  const scrollToBottom = () => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
    setIsScrolledUp(false)
    setSeenKey(lastKey)
  }

  // 맨 아래 메시지가 바뀌었을 때: 처음이면 바로 맨 아래, 내 메시지거나 바닥에 있었으면 따라 내림 (그리기 전에)
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || loading) return
    if (!last) {
      lastKeyRef.current = null
      return
    }
    const key = keyOf(last)
    if (key === lastKeyRef.current) return // 위에 옛 메시지가 붙거나 삭제 표시만 바뀜
    const first = lastKeyRef.current === null
    lastKeyRef.current = key
    if (first) el.scrollTop = el.scrollHeight
    else if (isOwn(last) || !isScrolledUp) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" })
  }, [last, loading, isOwn, isScrolledUp])

  // 위 끝(센티널)이 보이면 옛 메시지를 불러오고, 그 전 위치와 맨 위 메시지(기준점) 위치를 기억
  const { ref: inViewRef, inView } = useInView({ threshold: 0 })
  const sentinelNode = useRef<Element | null>(null)
  const sentinelRef = useCallback((node?: Element | null) => {
    inViewRef(node)
    sentinelNode.current = node ?? null
  }, [inViewRef])
  const savedRef = useRef<{ anchor: HTMLElement | null; anchorTop: number; height: number; top: number } | null>(null)
  const loadOlder = useCallback(() => {
    const el = scrollRef.current
    const anchor = (sentinelNode.current?.nextElementSibling as HTMLElement | null) ?? null
    if (el) savedRef.current = { anchor, anchorTop: anchor?.offsetTop ?? 0, height: el.scrollHeight, top: el.scrollTop }
    fetchNextPage()
  }, [fetchNextPage])
  useEffect(() => {
    if (loading || !inView || !hasNextPage || isFetchingNextPage || loadOlderFailed) return
    loadOlder()
  }, [loading, inView, hasNextPage, isFetchingNextPage, loadOlderFailed, loadOlder])

  // 불러오기가 끝나면 위에 붙은 만큼 내려 보던 메시지가 제자리에 (그리기 전에).
  // 기준점이 밀린 만큼만 — 그사이 아래에 붙은 새 메시지 높이까지 더하면 튄다. 기준점이 없으면 전체 높이 차이
  useLayoutEffect(() => {
    const el = scrollRef.current
    const saved = savedRef.current
    if (isFetchingNextPage || !el || !saved) return
    savedRef.current = null
    const added = saved.anchor?.isConnected ? saved.anchor.offsetTop - saved.anchorTop : el.scrollHeight - saved.height
    if (added > 0) el.scrollTop = saved.top + added
  }, [isFetchingNextPage])

  return {
    scrollRef,
    sentinelRef,
    handleScroll,
    scrollToBottom,
    loadOlder,
    showNewMessageAlert: isScrolledUp && !!last && lastKey !== seenKey && !isOwn(last),
  }
}
