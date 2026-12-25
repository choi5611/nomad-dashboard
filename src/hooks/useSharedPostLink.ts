import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { supabase } from "@/lib/supabase"
import { useStore } from "@/store/useStore"
import { useAuth } from "@/store/useAuth"
import { getT } from "@/store/useLocale"

const PARAM = "post"
// 소셜 로그인은 다른 사이트를 다녀오며 주소의 ?post=를 잃는다 → 떠나기 직전 이 탭의 세션에 적어 두고, 돌아와서 한 번만 읽는다
const LOGIN_KEY = "nomad_shared_post"
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** 글 공유 링크 (D-52) */
export const sharedPostUrl = (postId: string) => `${window.location.origin}/?${PARAM}=${postId}`

// 이 페이지에서 링크로 연(또는 여는 중인) 글
let linkedPostId: string | null = null

/** 소셜 로그인으로 떠나기 직전에 부른다: 링크로 연 글이 있으면 돌아와서 다시 열리게 */
export function keepSharedPostForLogin() {
  if (linkedPostId) sessionStorage.setItem(LOGIN_KEY, linkedPostId)
}

function readLinkedPostId() {
  const id = new URLSearchParams(window.location.search).get(PARAM) ?? sessionStorage.getItem(LOGIN_KEY)
  return id && UUID.test(id) ? id : null
}

/**
 * 시작 주소의 ?post=<글 id>로 들어오면 그 글의 도시를 고르고 피드를 열어 알림 이동과 같은 길(navigationTarget)로 그 글을 강조한다.
 * 여는 중이거나 열었으면 true — 첫 진입 자동 위치(useInitialLocation)가 링크 도시를 덮어쓰지 않게
 */
export function useSharedPostLink() {
  const [postId] = useState(readLinkedPostId)
  // 글의 도시 id. undefined: 아직 모름, null: 못 염(지워짐·볼 수 없음·조회 오류)
  const [cityId, setCityId] = useState<string | null>()
  const cities = useStore((state) => state.cities)
  const authLoading = useAuth((state) => state.loading)
  const openedRef = useRef(false)

  useEffect(() => {
    // 새로고침해도 다시 열리지 않게 주소·세션에서 지운다 (다른 쿼리·해시는 그대로)
    const url = new URL(window.location.href)
    if (url.searchParams.has(PARAM)) {
      url.searchParams.delete(PARAM)
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash)
    }
    sessionStorage.removeItem(LOGIN_KEY)
    linkedPostId = postId
    if (!postId) return

    let stale = false
    supabase
      .from("posts")
      .select("id, city_id")
      .eq("id", postId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (stale) return
        if (error || !data) {
          toast.error(error ? getT().feed.postLoadFailed : getT().feed.postUnavailable)
          linkedPostId = null
          setCityId(null)
          return
        }
        setCityId(data.city_id)
      })
    return () => {
      stale = true
    }
  }, [postId])

  // 도시 목록과 로그인 여부(피드가 계정이 바뀌면 위에 붙인 글을 내림)를 안 뒤 한 번만, 알림을 눌러 글로 가는 것과 같게
  useEffect(() => {
    if (!postId || cityId == null || openedRef.current || cities.length === 0 || authLoading) return
    openedRef.current = true
    const { selectedCity, setSelectedCity, setNavigationTarget } = useStore.getState()
    const city = cities.find((c) => c.name.toLowerCase() === cityId)
    if (city && selectedCity?.name !== city.name) setSelectedCity(city)
    setNavigationTarget({ postId })
  }, [postId, cityId, cities, authLoading])

  return !!postId && cityId !== null
}
