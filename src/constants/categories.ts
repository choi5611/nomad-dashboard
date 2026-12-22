import { AlertTriangle, Building2, Coffee, Utensils, type LucideIcon } from 'lucide-react'

interface PostCategory {
  icon: LucideIcon
  label: string
}

// 글 카테고리의 아이콘·라벨 (피드·내 활동이 같이 씀). 글쓰기·탭에서 어떤 카테고리를 고르게 할지는 todo2 D-09
// Map인 이유: category는 사용자가 API로 아무 값이나 넣을 수 있어, 객체였으면 'constructor' 같은 값이 Object.prototype을 꺼내 카드가 깨짐
const POST_CATEGORIES = new Map<string, PostCategory>([
  ['experience', { icon: Building2, label: '경험담' }],
  ['restaurant', { icon: Utensils, label: '맛집' }],
  ['cafe', { icon: Coffee, label: '카페' }],
  ['tip', { icon: AlertTriangle, label: '팁' }],
])

const OTHER: PostCategory = { icon: Building2, label: '기타' }

/** 글의 category 값 → 아이콘·라벨. 모르는 값은 '기타' */
export function postCategory(category: string): PostCategory {
  return POST_CATEGORIES.get(category) ?? OTHER
}
