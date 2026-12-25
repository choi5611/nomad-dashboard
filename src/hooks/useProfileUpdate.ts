import { useState, useEffect } from "react"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import { useQueryClient } from "@tanstack/react-query"
import type { User } from "@supabase/supabase-js"
import type { Profile } from "@/types/profile"
import { userErrorMessage } from "@/utils/errorMessage"
import { normalizeUsername, USERNAME_PATTERN } from "@/utils/nicknameUtils"
import { getT } from "@/store/useLocale"

const DAY_MS = 1000 * 60 * 60 * 24

export function useProfileUpdate(user: User | null, profile: Profile | null, fetchProfile: (userId: string, silent?: boolean) => Promise<void>) {
  const [username, setUsername] = useState("")
  const [loading, setLoading] = useState(false)
  const queryClient = useQueryClient()

  // 닉네임이 바뀔 때만 입력칸을 맞춘다 (국가·XP 갱신 같은 다른 프로필 재조회로 입력 중인 글자가 지워지지 않게)
  const savedUsername = profile?.username
  useEffect(() => {
    if (savedUsername) {
      setUsername(savedUsername)
    }
  }, [savedUsername])

  const handleUpdateProfile = async () => {
    if (!user) return false
    const t = getT().settings
    const name = normalizeUsername(username)
    if (!name) {
      toast.error(t.nicknameEmpty)
      return false
    }

    // 닉네임 규칙: 2~15자, 한글/영문/숫자/밑줄(_)만 허용
    if (!USERNAME_PATTERN.test(name)) {
      toast.error(t.nicknameInvalid)
      return false
    }

    setLoading(true)
    try {
      // 30일 제한 체크: 서버 트리거(enforce_username_cooldown)와 같게 꼭 30일이 지나야 한다 (29.5일을 30일로 올림하면 서버가 거절)
      if (profile?.username_updated_at) {
        const leftMs = 30 * DAY_MS - (Date.now() - new Date(profile.username_updated_at).getTime())

        if (leftMs > 0) {
          toast.error(t.nicknameCooldown(Math.ceil(leftMs / DAY_MS)))
          setLoading(false)
          return false
        }
      }

      const { error } = await supabase
        .from("profiles")
        .update({
          username: name,
          username_updated_at: new Date().toISOString()
        })
        .eq("id", user.id)

      if (error) {
        if (error.code === "23505") {
          toast.error(t.nicknameTaken)
          return false
        }
        throw error
      }

      await fetchProfile(user.id)

      // 캐시 무효화
      queryClient.invalidateQueries({ queryKey: ["posts"] })
      queryClient.invalidateQueries({ queryKey: ["comments"] })

      toast.success(t.profileSaved)
      return true
    } catch (error) {
      toast.error(t.saveFailed(userErrorMessage(error)))
      return false
    } finally {
      setLoading(false)
    }
  }

  const handleUpdatePrivacy = async (key: 'is_stealth_mode' | 'is_private_log', value: boolean) => {
    if (!user) return false
    
    try {
      const { error } = await supabase
        .from("profiles")
        .update({ [key]: value })
        .eq("id", user.id)

      if (error) throw error
      
      // 배경에서 조용히 데이터 갱신 (화면 깜빡임 방지)
      await fetchProfile(user.id, true)
      return true
    } catch (error) {
      toast.error(getT().settings.privacySaveFailed(userErrorMessage(error)))
      return false
    }
  }

  return {
    username,
    setUsername,
    loading,
    handleUpdateProfile,
    handleUpdatePrivacy
  }
}
