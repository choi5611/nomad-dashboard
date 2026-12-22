export interface DMMessage {
  id: string
  sender_id?: string  // DM
  user_id?: string    // Group
  receiver_id?: string
  room_id?: string
  content: string
  is_anonymous?: boolean
  nickname?: string
  created_at: string
  deleted_at?: string | null // 보낸 사람이 5분 안에 지운 메시지 (content는 표시 문구로 바뀜)
  // Joined fields
  sender?: {
    username: string
    avatar_url: string | null
    country_code?: string
  }
  profiles?: {
    username: string
    avatar_url: string | null
    country_code?: string
  }
}

export interface ChatInfo {
  type: 'dm' | 'group' | 'open'
  id: string
  name: string
  avatar_url?: string
}
