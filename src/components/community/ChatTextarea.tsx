import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react"

type ChatTextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value" | "rows"> & {
  value: string
  onChange: (value: string) => void
}

// 채팅 입력칸 (todo2 D-05): 줄바꿈 가능, 내용만큼 늘어남(최대 5줄쯤, 넘으면 안에서 스크롤)
// 마우스·키보드 기기는 Enter 전송·Shift+Enter 줄바꿈, 터치 기기는 Enter 줄바꿈·전송 버튼으로만 (화면 너비가 아니라 주 입력 장치로 가름)
// 한글 조합 중의 Enter는 조합을 끝내는 키라 보내지 않는다 (보내면 마지막 글자가 남거나 한 번 더 감)
export default function ChatTextarea({ value, onChange, onKeyDown, className = "", ...rest }: ChatTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  // matchMedia가 없는 환경(테스트 등)은 마우스·키보드 기기로
  const touch = window.matchMedia?.("(pointer: coarse)").matches === true

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${el.scrollHeight}px`
  }, [value])

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      enterKeyHint={touch ? "enter" : "send"}
      onKeyDown={(e) => {
        onKeyDown?.(e)
        if (e.key !== "Enter" || e.shiftKey || touch || e.nativeEvent.isComposing || e.keyCode === 229) return
        e.preventDefault()
        e.currentTarget.form?.requestSubmit()
      }}
      className={`block resize-none max-h-32 overflow-y-auto ${className}`}
      {...rest}
    />
  )
}
