import { useEffect } from 'react'
import { useStore } from '@/store/useStore'
import { getT, useLocale } from '@/store/useLocale'
import { cityLabel } from '@/utils/cityNames'

// index.html의 <title>과 같게
export const BASE_TITLE = 'Nomad Dashboard - Digital Nomad Hub'

/** 고른 도시를 문서 제목에 넣어 탭·방문 기록에서 구분되게 한다 (도시 이름은 화면 언어 이름).
 *  App에서 부르므로 스토어 구독으로만 바꾼다 (도시·언어가 바뀔 때 앱 전체를 다시 그리지 않게) */
export function useCityDocumentTitle() {
  useEffect(() => {
    const apply = () => {
      const city = useStore.getState().selectedCity
      const title = city ? getT().dashboard.tabTitle(cityLabel(city)) : BASE_TITLE
      if (document.title !== title) document.title = title
    }
    apply()
    const offCity = useStore.subscribe((s, prev) => {
      if (s.selectedCity !== prev.selectedCity) apply()
    })
    const offLocale = useLocale.subscribe(apply)
    return () => {
      offCity()
      offLocale()
    }
  }, [])
}
