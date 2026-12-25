import { useEffect } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/store/useAuth'
import { getLocale, getT, isLocale, LOCALE_STORAGE_KEY, useLocale, type Locale } from '@/store/useLocale'
import type { Profile } from '@/types/profile'

function remember(locale: Locale) {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale)
  } catch {
    // 저장소를 못 쓰는 브라우저면 이번 방문에만 적용
  }
}

/** 설정의 언어 바꾸기: 이 기기에 기억하고, 로그인했으면 계정(profiles.locale)에도 저장해 웹·앱이 같은 언어를 쓴다 */
export function useLocaleSetting() {
  const locale = useLocale((s) => s.locale)

  const changeLocale = async (next: Locale) => {
    const user = useAuth.getState().user // 고른 사람 (사전을 받는 사이 계정이 바뀌어도 고른 사람 계정에 저장)
    try {
      await useLocale.getState().setLocale(next, true)
    } catch {
      toast.error(getT().settings.languageChangeFailed) // 사전 파일을 못 받음 (망 끊김·새 배포)
      return
    }
    remember(next)
    if (!user) return
    const { error } = await supabase.from('profiles').update({ locale: next }).eq('id', user.id)
    if (error) {
      toast.error(getT().settings.languageSaveFailed)
      return
    }
    // 스토어의 내 프로필도 맞춰 둔다 (다음 로그인 때 예전 값으로 되돌아가지 않게)
    const profile = useAuth.getState().profile
    if (profile?.id === user.id) useAuth.setState({ profile: { ...profile, locale: next } })
  }

  return { locale, changeLocale }
}

/** 로그인하면 계정에 저장된 언어로 맞춘다 (사용자마다 한 번, 저장된 값이 없으면 지금 언어 그대로).
 *  App에서 부르므로 프로필을 구독해 다시 그리지 않고 스토어 구독으로만 본다 (프로필이 바뀔 때마다 앱 전체가 다시 그려지지 않게) */
export function useApplyProfileLocale() {
  useEffect(() => {
    let appliedFor: string | null = null
    const apply = (profile: Profile | null) => {
      if (!profile || appliedFor === profile.id) return
      appliedFor = profile.id
      const saved = profile.locale
      if (!isLocale(saved) || saved === getLocale()) return
      remember(saved)
      useLocale.getState().setLocale(saved, true).catch(() => toast.error(getT().settings.languageChangeFailed))
    }
    apply(useAuth.getState().profile)
    return useAuth.subscribe((s) => apply(s.profile))
  }, [])
}
