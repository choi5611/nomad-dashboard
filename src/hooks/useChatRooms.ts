import { useState } from "react"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import { userErrorMessage } from "@/utils/errorMessage"
import { useStore } from "@/store/useStore"
import { getT } from "@/store/useLocale"
import type { User } from "@supabase/supabase-js"

// 방 목록 자체는 전역 스토어(joinedRooms, useRealtimeSync가 구독·갱신)를 쓰고 여기선 이름 변경만 다룬다
export function useChatRooms(user: User | null) {
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState("")

  const handleUpdateRoomName = async (roomId: string) => {
    if (!user || !editingName.trim()) {
      setEditingRoomId(null)
      return
    }

    try {
      const { error } = await supabase
        .from('room_members')
        .update({ custom_name: editingName.trim() })
        .eq('room_id', roomId)
        .eq('user_id', user.id)

      if (error) throw error

      toast.success(getT().chat.privateNameSaved)
      setEditingRoomId(null)
      setEditingName("")
      useStore.getState().fetchJoinedRooms(user.id)
    } catch (err) {
      console.error('❌ Update error:', err)
      toast.error(getT().chat.renameFailed(userErrorMessage(err)))
    }
  }

  return {
    editingRoomId,
    setEditingRoomId,
    editingName,
    setEditingName,
    handleUpdateRoomName
  }
}
