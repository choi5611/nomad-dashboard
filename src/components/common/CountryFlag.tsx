import { getFlagEmoji } from "@/types/city-chat"

// Windows의 Chrome·Edge는 국기 이모지 글꼴이 없어 🇰🇷이 'KR' 글자로 나와서 그 OS만 그림(flag-icons, MIT)으로 (BUG-42)
// 다른 OS는 이모지 그대로 — 수십 KB짜리 국기 그림을 받지 않게. 그림은 쓸 때만 받고 작아도 JS에 넣지 않음(no-inline)
// shortcut: Windows만 가림, 국기 이모지 글꼴이 없는 리눅스는 그대로 글자 — 그런 신고가 오면 캔버스로 지원 여부를 재서 가림
const FLAG_DIR = "/node_modules/flag-icons/flags/4x3/"
const flagUrls = import.meta.glob<string>("/node_modules/flag-icons/flags/4x3/*.svg", { eager: true, query: "?no-inline", import: "default" })

export default function CountryFlag({ code }: { code: string }) {
  const emoji = getFlagEmoji(code)
  if (!emoji) return null
  const url = /Windows/.test(navigator.userAgent) ? flagUrls[`${FLAG_DIR}${code.toLowerCase()}.svg`] : undefined
  // 이모지 국기와 비슷한 크기로 (글자 크기를 따라감)
  return url ? <img src={url} alt="" className="inline-block h-[0.8em] w-auto align-[-0.05em] rounded-[1px]" /> : <>{emoji}</>
}
