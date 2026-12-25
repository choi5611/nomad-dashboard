import { getT } from '@/store/useLocale'
import type { Dict } from '@/i18n/types'

export interface Badge {
  id: string
  name: string
  icon: string
  description: string
  condition?: string
  color?: string
}

type BadgeId = keyof Dict['social']['badgeInfo']

// 이름·설명은 읽는 때의 화면 언어 (D-56). id는 profiles.badges에 저장되는 값이라 그대로
const badge = (id: BadgeId, icon: string, color: string): Badge => ({
  id,
  icon,
  color,
  get name() {
    return getT().social.badgeInfo[id].name
  },
  get description() {
    return getT().social.badgeInfo[id].description
  },
})

export const BADGES: Record<string, Badge> = {
  FIRST_STEP: badge('first_step', '🌱', 'text-green-400'),
  PIONEER: badge('pioneer', '🚩', 'text-amber-400'),
  CONNECTOR: badge('connector', '🤝', 'text-cyan-400'),
  INFLUENCER: badge('influencer', '🌟', 'text-pink-400'),
  GLOBE_TROTTER: badge('globe_trotter', '🌍', 'text-blue-400'),
}
