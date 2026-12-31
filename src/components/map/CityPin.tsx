import type { Ref } from 'react'
import { MapPin } from 'lucide-react'

interface CityPinProps {
  label: string
  // 작은 도시(priority 3): 이름표·아이콘을 작게 (UX-21)
  small?: boolean
  onSelect: () => void
  // 이름표 상자(글자 부분). WorldMap이 이름표끼리 겹치는지 보는 데 씀
  pillRef?: Ref<HTMLSpanElement>
}

// 지도 위 도시 핀 (지도 Marker의 요소 안에 그림). 아이콘 끝이 도시 좌표에 오도록 Marker는 anchor 'bottom'
export default function CityPin({ label, small = false, onSelect, pillRef }: CityPinProps) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation() // 지도 클릭(바탕 지명 누르기)으로 번지지 않게
        onSelect()
      }}
      className="flex flex-col items-center select-none cursor-pointer focus-visible:outline-none group"
    >
      {/* backdrop-blur 금지: 지도가 움직일 때마다 블러를 다시 계산해 프레임이 떨어짐 */}
      <span
        ref={pillRef}
        data-label={label}
        className={`${small ? 'px-1.5 text-[11px]' : 'px-2 text-xs'} py-0.5 rounded-full border shadow-lg font-bold text-white whitespace-nowrap flex items-center gap-1 transition-opacity duration-300 group-focus-visible:ring-2 group-focus-visible:ring-cyan-400 bg-slate-900/80 border-white/10`}
      >
        {label}
      </span>
      <span className="mt-0.5 flex items-center justify-center" aria-hidden="true">
        <MapPin className={`${small ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'} text-red-500 fill-red-500`} />
      </span>
    </button>
  )
}
