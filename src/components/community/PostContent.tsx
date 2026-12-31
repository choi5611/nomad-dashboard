import HashtagText from "../ui/HashtagText"
import { useTranslation } from "@/hooks/useTranslation"
import TranslateToggle from "./TranslateToggle"

interface PostContentProps {
  content: string
  onTagClick?: (tag: string) => void
  onOpen?: () => void
}

export default function PostContent({ content, onTagClick, onOpen }: PostContentProps) {
  const translation = useTranslation(content)
  return (
    // 긴 URL·단어는 줄을 바꿔 카드 밖으로 넘치지 않게 (BUG-31)
    // 글을 누르면 댓글이 펼쳐짐 (키보드는 아래 댓글 버튼으로). 태그·링크·번역 버튼을 눌렀거나 글자를 끌어 고르는 중이면 그대로
    <div
      className={`text-white/90 text-sm leading-relaxed mb-3 break-words ${onOpen ? "cursor-pointer" : ""}`}
      onClick={(e) => {
        if (!(e.target as Element).closest("a, button") && !window.getSelection()?.toString()) onOpen?.()
      }}
    >
      {translation.translated !== null
        ? <span className="whitespace-pre-wrap">{translation.translated}</span>
        : <HashtagText text={content} onTagClick={onTagClick} />}
      <TranslateToggle {...translation} />
    </div>
  )
}
