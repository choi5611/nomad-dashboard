import { useEffect } from 'react'
import { useStore } from '@/store/useStore'
import { useLocale } from '@/store/useLocale'
import { localName } from '@/hooks/useGeocoding'
import { primaryNameLang } from '@/utils/cityNames'

/** 고른 도시에 화면 언어 이름이 없으면(검색·길게 누르기로 연 도시, 사용자가 등록한 도시) 받아서 채운다. 못 받으면 영어 이름 그대로.
 *  App에서 부르므로 스토어 구독으로만 한다 (useCityDocumentTitle과 같은 이유) */
export function useCityLocalName() {
  useEffect(() => {
    const apply = () => {
      const { selectedCity: city, cities } = useStore.getState()
      const lang = primaryNameLang()
      // 도시 목록을 받기 전의 처음 기본값(서울)은 목록이 오면 이름이 채워지므로 묻지 않음
      if (!city || cities.length === 0 || lang === 'en' || city.names?.[lang]) return
      localName(city, lang).then(
        (name) => { if (name) useStore.getState().nameCity(city.name, { [lang]: name }) },
        (error) => console.error('City name lookup failed:', error),
      )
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
