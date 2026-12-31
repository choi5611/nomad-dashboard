export interface Comment {
  id: string
  content: string
  created_at: string
  edited_at?: string | null // 고친 적이 없으면 null
  parent_id: string | null // 답글이면 부모 댓글. 부모는 이미 지워졌을 수 있음
  author: {
    id: string
    username: string | null
    avatar_url: string | null
    country_code?: string | null
    country_uncertain?: boolean | null
  }
}
