import { useState } from "react"
import { useT } from "@/store/useLocale"
import { useTranslation } from "@/hooks/useTranslation"
import TranslateToggle from "./TranslateToggle"

const FOLD_LINES = 10
const FOLD_CHARS = 600

// 말풍선 글: 줄바꿈을 그대로 보이고, 길면(10줄·600자 넘음) 접어서 "더 보기" (todo2 D-05 — API로 줄바꿈만 잔뜩 보내도 화면을 밀어내지 않게)
export default function MessageText({ text }: { text: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const translation = useTranslation(text)
  const shown = translation.translated ?? text
  const long = shown.length > FOLD_CHARS || shown.split("\n").length > FOLD_LINES
  return (
    <>
      <span className={`whitespace-pre-wrap ${long && !open ? "line-clamp-[10]" : ""}`}>{shown}</span>
      {long && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="mt-1 block text-[11px] font-bold underline underline-offset-2 opacity-70 hover:opacity-100"
        >
          {open ? t.common.less : t.common.more}
        </button>
      )}
      <TranslateToggle {...translation} />
    </>
  )
}
