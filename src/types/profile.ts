/**
 * 사용자 프로필 타입 정의
 */

export interface Profile {
  id: string
  username: string
  avatar_url: string | null
  country_code: string | null // 접속 국가: 서버가 요청 IP로 정함 (refresh_my_country), 모르면 null
  country_since: string | null // 이 나라에서 접속하기 시작한 때
  xp: number | null
  username_updated_at: string | null
  is_stealth_mode: boolean | null
  is_private_log: boolean | null
  created_at?: string
  updated_at?: string | null
}

/**
 * 게시물/댓글 작성자 프로필 (간소화 버전)
 */
export interface AuthorProfile {
  username: string
  avatar_url: string | null
  country_code?: string
}
