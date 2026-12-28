import { useState } from "react"
import { toast } from "sonner"
import { useQueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { getT } from "@/store/useLocale"
import { userErrorMessage } from "@/utils/errorMessage"

// 가입 뒤 온보딩 마치기: 닉네임·약관 동의·만 14세 확인을 서버(complete_onboarding)가 한 번에 기록하고, 프로필을 다시 읽어 창이 닫힘
export function useCompleteOnboarding() {
  const [pending, setPending] = useState(false)
  const queryClient = useQueryClient()

  const completeOnboarding = async (username: string) => {
    const { user, profile, fetchProfile } = useAuth.getState()
    if (!user) return
    setPending(true)
    const { error } = await supabase.rpc("complete_onboarding", { p_username: username })
    if (error) {
      // 규칙 위반(CHECK)·30일 제한은 userErrorMessage가 앎, 겹치는 닉네임만 설정과 같은 문구로
      toast.error(userErrorMessage(error, new Map([["23505", getT().settings.nicknameTaken]])))
      setPending(false)
      return
    }
    // 닉네임을 바꿨으면 받아 둔 글·댓글의 작성자 이름도 새로 (useProfileUpdate와 같음)
    if (username !== profile?.username) {
      queryClient.invalidateQueries({ queryKey: ["posts"] })
      queryClient.invalidateQueries({ queryKey: ["comments"] })
    }
    // 다시 읽기에 실패하면 창이 남아 다시 누를 수 있음 (서버는 두 번째 호출을 그냥 넘김)
    await fetchProfile(user.id, true)
    setPending(false)
  }

  return { completeOnboarding, pending }
}
