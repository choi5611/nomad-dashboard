interface HashtagTextProps {
  text: string;
  onTagClick?: (tag: string) => void;
}

export default function HashtagText({ text, onTagClick }: HashtagTextProps) {
  // 해시태그 정규식 (앞에 공백이나 줄바꿈이 있는 #태그 형태)
  // @ 앞에서 끝낸다: "#태그@이름"을 통째로 태그로 누르면 검색어에서 @가 빠져(sanitizeHashtag) 이 글도 못 찾음, 댓글 화면과 같은 규칙
  const tagRegex = /(#[^\s#@]+)/g;
  const parts = text.split(tagRegex);

  return (
    <span className="whitespace-pre-wrap">
      {parts.map((part, i) => {
        if (part.match(tagRegex)) {
          // 누를 곳이 없으면(onTagClick 없음) 강조만, 있으면 키보드로도 누르게 버튼 (A11Y-02)
          if (!onTagClick) return <span key={i} className="text-cyan-400">{part}</span>;
          return (
            <button
              type="button"
              key={i}
              onClick={(e) => {
                e.stopPropagation();
                onTagClick(part.substring(1)); // # 제외하고 전달
              }}
              className="inline text-cyan-400 hover:text-cyan-300 hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/50 rounded-sm transition-colors"
            >
              {part}
            </button>
          );
        }
        return part;
      })}
    </span>
  );
}
