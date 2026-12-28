export interface DMMessage {
  id: string
  sender_id?: string | null // DM. 익명 라운지는 비어 있다 (내 것인지는 anonymous_message_senders)
  user_id?: string    // Group
  receiver_id?: string
  room_id?: string
  content: string
  is_anonymous?: boolean
  nickname?: string | null
  nickname_code?: string | null // 익명 라운지: 서버가 정한 닉네임 낱말 번호 (화면 언어로 그림, loungeNickname)
  created_at: string
  deleted_at?: string | null // 보낸 사람이 5분 안에 지운 메시지 (content는 표시 문구로 바뀜)
  // 낙관적 메시지의 임시 id — 실제 id로 바뀌어도 React key를 유지해 다시 마운트되지 않게
  clientKey?: string
  pending?: boolean // 저장 응답을 기다리는 내 메시지 (항상 맨 아래, 삭제 메뉴 없음)
  // Joined fields
  sender?: {
    username: string
    avatar_url: string | null
    country_code?: string | null
  }
  profiles?: {
    username: string
    avatar_url: string | null
    country_code?: string | null
  }
}

export interface ChatInfo {
  type: 'dm' | 'group' | 'open'
  id: string
  name: string
  avatar_url?: string
}
