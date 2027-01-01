export interface Friend {
  id: string
  friendship_id: string
  username: string
  avatar_url: string | null
  status: 'pending' | 'accepted'
  isRequester: boolean
}

export interface ChatRoom {
  id: string
  name: string
  // 방장: chat_rooms에서는 못 읽고 내 방 목록(useStore.fetchJoinedRooms, rpc my_room_owners)만 채운다. 라운지는 내가 방장일 때만
  created_by?: string | null
  description?: string | null    
  is_open?: boolean | null
  is_anonymous?: boolean
  tags?: string[] | null
  member_count?: number
  custom_name?: string | null
  // 내 멤버십 행(room_members) id: 실시간 DELETE에는 이 id만 실려 와서, 내가 나간 것인지 이걸로 안다 (내 방 목록만 채움)
  member_id?: string
}
