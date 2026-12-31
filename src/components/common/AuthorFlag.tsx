import CountryFlag from "./CountryFlag"
import { countryLabel, getFlagEmoji } from "@/types/city-chat"

/** 이름 옆 접속 국가 국기 (글·댓글·도시 채팅). 나라를 모르면 그리지 않는다 (예전엔 한국 국기, BUG-33) */
export default function AuthorFlag({ code, uncertain }: { code?: string | null; uncertain?: boolean | null }) {
  if (!code || !getFlagEmoji(code)) return null
  const label = countryLabel(code, !!uncertain)
  return (
    <span className="shrink-0 drop-shadow-sm" role="img" title={label} aria-label={label}>
      <CountryFlag code={code} />
    </span>
  )
}
