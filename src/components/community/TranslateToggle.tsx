import type { Translation } from '@/hooks/useTranslation'
import { useT } from '@/store/useLocale'

// 글·댓글·채팅 아래 "번역 보기 / 원문 보기" (useTranslation이 번역할 만하다고 본 글만)
export default function TranslateToggle({ visible, translated, busy, failed, toggle }: Translation) {
  const t = useT()
  if (!visible) return null
  return (
    <span className="mt-1 block text-[11px]">
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        className="font-bold underline underline-offset-2 opacity-70 hover:opacity-100 disabled:no-underline"
      >
        {busy ? t.common.translating : translated !== null ? t.common.showOriginal : t.common.translate}
      </button>
      {failed && <span role="status" className="ml-2 text-red-300">{t.common.translateFailed}</span>}
    </span>
  )
}
