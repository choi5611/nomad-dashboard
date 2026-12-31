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
  TRAVELER: badge('traveler', '🧳', 'text-amber-400'),
  CONNECTOR: badge('connector', '🤝', 'text-cyan-400'),
  // influencer(글 하나에 좋아요 50)는 지금 사용자 수로 아무도 못 받아 숨김, 서버도 지급하지 않음 (D-68). id·문구는 남겨 둠
  // shortcut: 숨긴 채로 둠, 사용자가 늘면 서버 지급 조건(private.award_badges)과 함께 다시 넣을 것
  GLOBE_TROTTER: badge('globe_trotter', '🌍', 'text-blue-400'),
}
