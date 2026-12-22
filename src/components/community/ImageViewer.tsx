import { motion, AnimatePresence } from "framer-motion"
import { X, ChevronLeft, ChevronRight } from "lucide-react"
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { postMediaKind } from "@/utils/media"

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

  // Keyboard navigation (최신 onClose·장 수를 쓰도록 의존성에 넣음)
  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
      if (e.key === "ArrowLeft") setCurrentIndex(prev => Math.max(prev - 1, 0))
      if (e.key === "ArrowRight") setCurrentIndex(prev => Math.min(prev + 1, lastIndex))
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isOpen, onClose, lastIndex])

  if (!isOpen) return null

  const url = images[currentIndex]
  const kind = postMediaKind(url)

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[9999] bg-black/95 backdrop-blur-sm flex items-center justify-center touch-none"
          onClick={onClose}
        >
          {/* Close Button */}
          <button
            aria-label="닫기"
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
                  aria-label="이전 이미지"
                  onClick={(e) => { e.stopPropagation(); prevImage(); }}
                  className="absolute left-4 top-1/2 -translate-y-1/2 p-3 text-white/70 hover:text-white transition-colors z-50 rounded-full hover:bg-white/10"
                >
                  <ChevronLeft className="w-8 h-8" />
                </button>
              )}
              {currentIndex < images.length - 1 && (
                <button
                  aria-label="다음 이미지"
                  onClick={(e) => { e.stopPropagation(); nextImage(); }}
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

          {/* Main Content */}
          <div 
            className="relative w-full h-full max-w-7xl max-h-[90vh] flex items-center justify-center p-4"
            onClick={(e) => e.stopPropagation()}
          >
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
                      alt={`게시글 사진 ${currentIndex + 1}/${images.length}`}
                      draggable={false}
                      className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
                    />
                  )
                }
                // 이 앱 저장소 주소가 아니면 띄우지 않음
                return <p className="text-sm text-white/50">표시할 수 없는 첨부</p>
              })()}
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  )
}
