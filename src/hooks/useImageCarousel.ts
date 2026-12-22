import { useState } from "react"

export function useImageCarousel(imageCount: number) {
  const [[page, direction], setPage] = useState([0, 0])

  // 첫 장에서 이전으로 가면 마지막 장 (음수 page도 0..imageCount-1로)
  const currentImageIndex = ((page % imageCount) + imageCount) % imageCount
  const hasMultipleImages = imageCount > 1

  const paginate = (newDirection: number) => {
    setPage([page + newDirection, newDirection])
  }

  return {
    page,
    direction,
    currentImageIndex,
    hasMultipleImages,
    paginate
  }
}
