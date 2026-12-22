import HashtagText from "../ui/HashtagText"

interface PostContentProps {
  content: string
  onTagClick?: (tag: string) => void
}

export default function PostContent({ content, onTagClick }: PostContentProps) {
  return (
    // 긴 URL·단어는 줄을 바꿔 카드 밖으로 넘치지 않게 (BUG-31)
    <div className="text-white/90 text-sm leading-relaxed mb-3 break-words">
      <HashtagText text={content} onTagClick={onTagClick} />
    </div>
  )
}
