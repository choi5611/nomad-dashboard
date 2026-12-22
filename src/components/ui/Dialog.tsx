import { createContext, useContext, useEffect, useId, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { cn } from "@/lib/utils"
import { useStore } from "@/store/useStore"

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), video[controls], [tabindex]:not([tabindex="-1"])'

// 열린 창들 (마지막이 맨 위). Esc·Tab·포커스 되돌리기는 맨 위 창만 하고, 하나라도 열려 있으면 뒤 화면 스크롤을 잠근다
const openPanels: HTMLElement[] = []
let bodyOverflow = ""

const TitleIdContext = createContext<string | undefined>(undefined)

interface DialogProps {
  onClose: () => void
  children: ReactNode
  /** 창(패널) */
  className?: string
  style?: CSSProperties
  /** 흐린 배경 */
  overlayClassName?: string
  /** 보이는 제목(DialogTitle)이 없을 때의 이름 */
  "aria-label"?: string
  "aria-describedby"?: string
  /** 뒤 화면이 그대로 보이는 창(투명 배경 드롭다운): 열려 있어도 지구본 그리기를 멈추지 않게 세지 않는다 */
  seeThrough?: boolean
}

// 모든 모달의 틀: body로 띄워(사이드바 transform에 갇히지 않게) dialog 역할·이름, 열면 창으로 포커스, Tab 가두기,
// Esc·배경으로 닫기, 닫으면 연 버튼으로 포커스, 열린 동안 뒤 스크롤 잠금. 열고 닫기는 부모가 그리기 여부로 정한다
export default function Dialog({
  onClose,
  children,
  className,
  style,
  overlayClassName,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
  seeThrough = false,
}: DialogProps) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  // 배경에서 누르기 시작한 경우만 닫는다 — 길게 눌러 연 직후 손을 떼며 생기는 click(안드로이드)이나
  // 창 안(입력칸 글자 고르기 등)에서 누르고 배경에서 뗀 경우에 닫히지 않게
  const pressedOn = useRef<EventTarget | null>(null)
  // 그릴 때 기억: 창 안 autoFocus가 effect보다 먼저 포커스를 가져가도 연 버튼을 잃지 않게
  const [opener] = useState(() => document.activeElement as HTMLElement | null)

  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    openPanels.push(panel)
    if (openPanels.length === 1) {
      bodyOverflow = document.body.style.overflow
      document.body.style.overflow = "hidden"
    }
    return () => {
      openPanels.splice(openPanels.indexOf(panel), 1)
      if (openPanels.length === 0) document.body.style.overflow = bodyOverflow
      // 연 버튼이 사라졌으면(목록이 다시 그려짐 등) 아래에 남은 창으로
      ;(opener?.isConnected ? opener : openPanels.at(-1))?.focus()
    }
  }, [opener])

  // 뒤를 가리는 창이 열려 있는 동안 지구본이 그리기를 멈추게 센다 (N23)
  useEffect(() => {
    if (seeThrough) return
    useStore.setState((s) => ({ coveringDialogs: s.coveringDialogs + 1 }))
    return () => useStore.setState((s) => ({ coveringDialogs: s.coveringDialogs - 1 }))
  }, [seeThrough])

  // 열 때, 그리고 다시 그린 뒤 포커스가 창 밖이면(누른 버튼이 화면 전환으로 사라져 body로 빠짐 등) 창으로.
  // 입력칸이 아니라 창에 주는 건 휴대폰에서 열자마자 키보드가 올라와 내용을 가리지 않게 (창 안 autoFocus는 그대로 둠)
  useEffect(() => {
    const panel = panelRef.current
    if (panel && openPanels.at(-1) === panel && !panel.contains(document.activeElement)) panel.focus()
  })

  // window에서 들음: 포커스가 어디 있든 Esc로 닫히고, 창 밖으로 빠진 Tab은 창 안으로 되돌림
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const panel = panelRef.current
      if (!panel || openPanels.at(-1) !== panel || e.defaultPrevented) return
      if (e.key === "Escape") {
        if (!e.isComposing) onClose() // 한글 조합 중 Esc는 조합만 취소
        return
      }
      if (e.key !== "Tab") return
      const items = panel.querySelectorAll<HTMLElement>(FOCUSABLE)
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (!first) {
        e.preventDefault()
        panel.focus()
      } else if (!panel.contains(active)) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      } else if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [onClose])

  return createPortal(
    <div
      data-testid="dialog-backdrop"
      className={cn(
        "fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in",
        overlayClassName,
      )}
      onPointerDown={(e) => {
        pressedOn.current = e.target
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && pressedOn.current === e.currentTarget) onClose()
        pressedOn.current = null
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : titleId}
        aria-describedby={ariaDescribedBy}
        tabIndex={-1}
        className={cn("relative w-full outline-none", className)}
        style={style}
      >
        <TitleIdContext.Provider value={titleId}>{children}</TitleIdContext.Provider>
      </div>
    </div>,
    document.body,
  )
}

// 창의 이름이 되는 제목
export function DialogTitle(props: HTMLAttributes<HTMLHeadingElement>) {
  const id = useContext(TitleIdContext)
  return <h2 {...props} id={id} />
}
