import { motion } from "framer-motion"
import { X, ChevronLeft, ChevronRight } from "lucide-react"
import { useEffect, useState } from "react"
import { postMediaKind } from "@/utils/media"
import Dialog from "@/components/ui/Dialog"
import { useT } from "@/store/useLocale"

interface ImageViewerProps {
  images: string[]
  initialIndex?: number
  isOpen: boolean
  onClose: () => void
}

export default function ImageViewer({
  images,
  initialIndex = 0,
  isOpen,
  onClose
}: ImageViewerProps) {
  const t = useT()
  const [currentIndex, setCurrentIndex] = useState(initialIndex)

  // Reset index when modal opens (effect 대신 렌더 단계 조정 패턴)
  const [lastResetKey, setLastResetKey] = useState<string | null>(null)
  const resetKey = isOpen ? `${initialIndex}` : "closed"
  if (resetKey !== lastResetKey) {
    setLastResetKey(resetKey)
    if (isOpen) setCurrentIndex(initialIndex)
  }

  const lastIndex = images.length - 1
  const nextImage = () => setCurrentIndex(prev => Math.min(prev + 1, lastIndex))
  const prevImage = () => setCurrentIndex(prev => Math.max(prev - 1, 0))

  // 좌우 화살표로 넘기기 (Esc 닫기는 Dialog. 최신 장 수를 쓰도록 의존성에 넣음)
  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") setCurrentIndex(prev => Math.max(prev - 1, 0))
      if (e.key === "ArrowRight") setCurrentIndex(prev => Math.min(prev + 1, lastIndex))
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isOpen, lastIndex])

  if (!isOpen) return null

  const url = images[currentIndex]
  const kind = postMediaKind(url)

  return (
    // 창(패널)은 가운데 사진 칸. static이라 닫기·넘기기 버튼은 화면 모서리에 붙고, 사진 칸 밖 어두운 곳을 누르면 닫힘
    <Dialog
      onClose={onClose}
      aria-label={t.feed.photoViewer}
      overlayClassName="z-[9999] p-0 bg-black/95 backdrop-blur-sm touch-none"
      className="static h-full max-w-7xl max-h-[90vh] flex items-center justify-center p-4"
    >
      {/* Close Button */}
      <button
        aria-label={t.common.close}
        onClick={onClose}
        className="absolute top-4 right-4 p-2 text-white/70 hover:text-white transition-colors z-50 rounded-full hover:bg-white/10"
      >
        <X className="w-8 h-8" />
      </button>

      {/* Navigation Buttons */}
      {images.length > 1 && (
        <>
          {currentIndex > 0 && (
            <button
              aria-label={t.feed.prevImage}
              onClick={prevImage}
              className="absolute left-4 top-1/2 -translate-y-1/2 p-3 text-white/70 hover:text-white transition-colors z-50 rounded-full hover:bg-white/10"
            >
              <ChevronLeft className="w-8 h-8" />
            </button>
          )}
          {currentIndex < images.length - 1 && (
            <button
              aria-label={t.feed.nextImage}
              onClick={nextImage}
              className="absolute right-4 top-1/2 -translate-y-1/2 p-3 text-white/70 hover:text-white transition-colors z-50 rounded-full hover:bg-white/10"
            >
              <ChevronRight className="w-8 h-8" />
            </button>
          )}
        </>
      )}

      {/* Image Counter */}
      {images.length > 1 && (
        <div className="absolute top-4 left-4 text-white/70 font-medium z-50">
          {currentIndex + 1} / {images.length}
        </div>
      )}

      <motion.div
        key={currentIndex}
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.9 }}
        transition={{ type: "spring", stiffness: 300, damping: 30 }}
        className="w-full h-full flex items-center justify-center"
        // 위아래로 밀면 닫기, 옆으로 밀면 다음·이전 장 (처음 민 방향으로 고정). 동영상은 재생 막대를 옆으로 끌 수 있게 위아래만
        drag={kind === 'video' ? 'y' : true}
        dragDirectionLock
        dragConstraints={{ top: 0, bottom: 0, left: 0, right: 0 }}
        dragElastic={0.2}
        onDragEnd={(_, info) => {
          if (Math.abs(info.offset.y) > 100) onClose()
          else if (info.offset.x < -80) nextImage()
          else if (info.offset.x > 80) prevImage()
        }}
      >
        {(() => {
          if (kind === 'video') {
            return (
              <video
                src={url}
                className="max-w-full max-h-full rounded-lg shadow-2xl"
                controls
                autoPlay
                playsInline
                loop
              />
            )
          }
          if (kind === 'image') {
            return (
              <img
                src={url}
                alt={t.feed.photoAlt(currentIndex + 1, images.length)}
                draggable={false}
                className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
              />
            )
          }
          // 이 앱 저장소 주소가 아니면 띄우지 않음
          return <p className="text-sm text-white/50">{t.feed.unsupportedMedia}</p>
        })()}
      </motion.div>
    </Dialog>
  )
}
