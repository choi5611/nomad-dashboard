import { useQuery } from "@tanstack/react-query"
import { useT } from "@/store/useLocale"
import { loungeNickname } from "@/utils/nicknameUtils"
import { loungeNicknameQuery } from "./messageSenders"

// 라운지에서 내 익명 닉네임 (서버가 방·사람마다 정함, 보낼 때도 서버가 같은 닉네임을 붙인다 — todo2 D-01)
// 기기·계정이 바뀌어도 같고, 라운지가 아니거나 로그아웃·멤버가 아니면 빈 글자
export function useAnonymousNickname(chatId: string, chatType: string, userId: string | undefined) {
  const t = useT()
  const { data } = useQuery({ ...loungeNicknameQuery(chatId, userId), enabled: chatType === "open" && !!userId })
  return chatType === "open" && userId ? loungeNickname(data, "", t) : ""
}
