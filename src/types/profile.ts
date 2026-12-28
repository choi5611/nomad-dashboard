/**
 * 사용자 프로필 타입 정의
 */

export interface Profile {
  id: string
  username: string
  avatar_url: string | null
  country_code: string | null // 접속 국가: 서버가 요청 IP로 정함 (refresh_my_country), 모르면 null
  country_since: string | null // 이 나라에서 접속하기 시작한 때
  signup_country?: string | null // 가입 국가: 서버가 처음 판정한 접속 국가, 바뀌지 않음
  country_changes?: number // 접속 국가가 바뀐 횟수
  country_uncertain?: boolean // 접속 국가가 정확하지 않을 수 있음 (신고된 계정을 서버가 확인한 결과, 서버만 씀)
  xp: number | null
  username_updated_at: string | null
  is_stealth_mode: boolean | null
  is_private_log: boolean | null
  locale?: string | null // 화면 언어 (D-56): ko·en, null이면 브라우저·기기 언어. 본인 프로필(get_my_profile)에만 있음
  onboarded_at?: string | null // 가입 뒤 온보딩(닉네임·약관 동의·만 14세 확인)을 마친 때, null이면 아직. 본인 프로필에만 있음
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
