import { motion, AnimatePresence } from "framer-motion"
import { ChevronLeft, ChevronRight, Layers, Maximize2 } from "lucide-react"
import { useRef, useState } from "react"
import { useInView } from "react-intersection-observer"
import ImageViewer from "./ImageViewer"
import { postMediaKind } from "@/utils/media"
import { useT } from "@/store/useLocale"

interface ImageCarouselProps {
  images: string[]
  page: number
  direction: number
  currentImageIndex: number
  hasMultipleImages: boolean
  onPaginate: (newDirection: number) => void
}

const variants = {
  enter: (direction: number) => ({
    x: direction > 0 ? 300 : -300,
    opacity: 0
  }),
  center: {
    zIndex: 1,
    x: 0,
    opacity: 1
  },
  exit: (direction: number) => ({
    zIndex: 0,
    x: direction < 0 ? 300 : -300,
    opacity: 0
  })
}

// 손가락을 빠르고 길게 밀수록 커지는 값. 이보다 크면 다음·이전 장으로 (framer-motion 슬라이드 예제 값)
const SWIPE_POWER = 10000

export default function ImageCarousel({
  images,
  page,
  direction,
  currentImageIndex,
  hasMultipleImages,
  onPaginate
}: ImageCarouselProps) {
  const t = useT()
  const [isViewerOpen, setIsViewerOpen] = useState(false)
  // 동영상은 카드가 반 이상 보일 때만 붙여 재생 (화면 밖 피드 동영상은 받지도 재생하지도 않음)
  const { ref, inView } = useInView({ threshold: 0.5 })
  // 넘기려고 민 것은 탭이 아님 (뷰어를 열지 않음)
  const draggedRef = useRef(false)

  if (images.length === 0) return null

  return (
    <>
      <div 
        ref={ref}
        className="relative mb-3 group select-none h-[300px] cursor-pointer"
        onPointerDownCapture={() => { draggedRef.current = false }}
        onClick={() => { if (!draggedRef.current) setIsViewerOpen(true) }}
      >
        <div className="w-full h-full rounded-lg overflow-hidden bg-black/20 relative">
          <AnimatePresence initial={false} custom={direction}>
            <motion.div
              key={page}
              custom={direction}
              variants={variants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{
                x: { type: "spring", stiffness: 300, damping: 30 },
                opacity: { duration: 0.2 }
              }}
              className="absolute inset-0 w-full h-full"
              drag={hasMultipleImages ? "x" : false}
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={1}
              onDragStart={() => { draggedRef.current = true }}
              onDragEnd={(_, { offset, velocity }) => {
                const power = Math.abs(offset.x) * velocity.x
                if (power < -SWIPE_POWER) onPaginate(1)
                else if (power > SWIPE_POWER) onPaginate(-1)
              }}
            >
              {(() => {
                const url = images[currentImageIndex]
                const kind = postMediaKind(url)

                if (kind === 'video') {
                  return (
                    <div className="w-full h-full flex items-center justify-center bg-black">
                      {inView && (
                        <video
                          src={url}
                          className="w-full h-full object-cover"
                          controls={false}
                          autoPlay
                          muted
                          loop
                          playsInline
                        />
                      )}
                    </div>
                  )
                }
                if (kind === 'image') {
                  return (
                    <img
                      src={url}
                      alt={t.feed.photoAlt(currentImageIndex + 1, images.length)}
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  )
                }
                // 이 앱 저장소 주소가 아니면 띄우지 않음 (보는 사람 IP가 외부로 새지 않게)
                return <div className="w-full h-full flex items-center justify-center text-xs text-white/60">{t.feed.unsupportedMedia}</div>
              })()}
            </motion.div>
          </AnimatePresence>
          
          {/* 크게 보기: 마우스·손가락은 아래 사진을 눌러 열고(pointer-events-none이라 밀어 넘기기를 막지 않음), 키보드는 이 버튼으로 (A11Y-02) */}
          <button
            type="button"
            aria-label={t.feed.viewLarger}
            onClick={(e) => { e.stopPropagation(); setIsViewerOpen(true) }}
            className="absolute inset-0 w-full bg-black/0 group-hover:bg-black/10 focus-visible:bg-black/10 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-400 rounded-lg z-20 pointer-events-none"
          >
            <Maximize2 className="w-8 h-8 text-white/50 drop-shadow-lg scale-90 group-hover:scale-100 transition-transform" />
          </button>
        </div>

        {/* Navigation Buttons (마우스가 있는 기기에서만 올렸을 때 보임, 터치 기기·키보드 포커스 때는 늘 보임, UX-04) */}
        {hasMultipleImages && (
          <>
            <button
              aria-label={t.feed.prevImage}
              onClick={(e) => { e.stopPropagation(); onPaginate(-1); }}
              className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/50 text-white/90 hover:bg-black/70 transition-opacity z-30 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              aria-label={t.feed.nextImage}
              onClick={(e) => { e.stopPropagation(); onPaginate(1); }}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/50 text-white/90 hover:bg-black/70 transition-opacity z-30 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            {/* Pagination Dots */}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5 z-30 pointer-events-none">
              {images.map((_, idx) => (
                <div
                  key={idx}
                  className={`w-1.5 h-1.5 rounded-full transition-all box-shadow-sm ${
                    currentImageIndex === idx ? "bg-white scale-125" : "bg-white/40"
                  }`}
                />
              ))}
            </div>

            {/* Image Counter Badge */}
            <div className="absolute top-3 right-3 px-2 py-1 rounded-full bg-black/60 text-white text-xs font-medium flex items-center gap-1 backdrop-blur-sm z-30 pointer-events-none">
              <Layers className="w-3 h-3" />
              {currentImageIndex + 1}/{images.length}
            </div>
          </>
        )}
      </div>

      <ImageViewer
        images={images}
        initialIndex={currentImageIndex}
        isOpen={isViewerOpen}
        onClose={() => setIsViewerOpen(false)}
      />
    </>
  )
}
