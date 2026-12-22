import { useEffect } from 'react'
import { useStore } from '@/store/useStore'

// index.html의 <title>과 같게
export const BASE_TITLE = 'Nomad Dashboard - Digital Nomad Hub'

/** 고른 도시를 문서 제목에 넣어 탭·방문 기록에서 구분되게 한다 */
export function useCityDocumentTitle() {
  const cityName = useStore((state) => state.selectedCity?.name)

  useEffect(() => {
    document.title = cityName ? `${cityName} · Nomad Dashboard` : BASE_TITLE
  }, [cityName])
}
