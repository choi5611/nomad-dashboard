import { AlertTriangle, Building2, Coffee, Utensils, type LucideIcon } from 'lucide-react'
import { getT } from '@/store/useLocale'
import type { Dict } from '@/i18n/types'

interface PostCategory {
  icon: LucideIcon
  label: string
}

type CategoryKey = keyof Dict['feed']['category']

// 글 카테고리의 아이콘·라벨 (피드·내 활동이 같이 씀). 글쓰기·탭에서 어떤 카테고리를 고르게 할지는 todo2 D-09
// Map인 이유: category는 사용자가 API로 아무 값이나 넣을 수 있어, 객체였으면 'constructor' 같은 값이 Object.prototype을 꺼내 카드가 깨짐
const POST_CATEGORIES = new Map<string, { icon: LucideIcon; key: CategoryKey }>([
  ['experience', { icon: Building2, key: 'experience' }],
  ['restaurant', { icon: Utensils, key: 'restaurant' }],
  ['cafe', { icon: Coffee, key: 'cafe' }],
  ['tip', { icon: AlertTriangle, key: 'tip' }],
])

const OTHER = { icon: Building2, key: 'other' } as const

/** 글쓰기에서 고르는 카테고리 = DB가 받는 값(posts_category_allowed, BUG-02·todo2 D-09) */
export const POST_CATEGORY_IDS = [...POST_CATEGORIES.keys()]

/** 글의 category 값 → 아이콘·라벨(부르는 때의 화면 언어). 모르는 값은 '기타' */
export function postCategory(category: string): PostCategory {
  const { icon, key } = POST_CATEGORIES.get(category) ?? OTHER
  return { icon, label: getT().feed.category[key] }
}
