import { useRef, useState } from "react"
import { Loader2, Award } from "lucide-react"
import { AnimatePresence, motion } from "framer-motion"
import CountryFlag from "@/components/common/CountryFlag"
import { useVisits, type Visit } from "@/hooks/useVisits"
import { useStore, type City } from "@/store/useStore"
import { useT } from "@/store/useLocale"
import { cityLabel, countryLabel } from "@/utils/cityNames"
import { formatDate } from "@/utils/formatDate"

interface Medal {
  visit: Visit
  city?: City
}

export default function MedalCollection({ userId }: { userId: string }) {
  const t = useT()
  const { data: visits = [], isPending, isError } = useVisits(userId)
  const cities = useStore((s) => s.cities)
  const [openCode, setOpenCode] = useState<string | null>(null) // 펼친 나라 (한 번에 하나)

  if (!!userId && isPending) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="w-5 h-5 text-cyan-500 animate-spin" />
      </div>
    )
  }

  if (isError) return <p className="py-8 text-center text-xs text-white/60">{t.dashboard.medalsLoadFailed}</p>

  if (visits.length === 0) {
    return (
      <div className="py-8 text-center border border-dashed border-white/5 rounded-2xl bg-white/5">
        <p className="text-xs text-white/50 uppercase tracking-widest font-bold mb-1">{t.dashboard.noMedals}</p>
        <p className="text-[11px] text-white/50">{t.dashboard.noMedalsHint}</p>
      </div>
    )
  }

  // 나라별로 묶음: 최근에 간 나라가 위 (visits가 최근 순). 도시 목록에 없는 도시는 나라를 몰라 빈 코드로
  const countries = new Map<string, Medal[]>()
  for (const visit of visits) {
    const city = cities.find((c) => c.name.toLowerCase() === visit.city_id)
    const code = city?.countryCode ?? ""
    countries.set(code, [...(countries.get(code) ?? []), { visit, city }])
  }

  return (
    <ul className="grid grid-cols-4 gap-x-2 gap-y-4">
      {[...countries].map(([code, medals]) => {
        const open = openCode === code
        return (
          <li key={code} className="relative min-w-0">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpenCode(open ? null : code)}
              className="group w-full flex flex-col items-center gap-1 rounded-xl py-1"
            >
              <span className={`relative w-14 h-14 rounded-full border flex items-center justify-center bg-gradient-to-br from-slate-700 to-slate-950 shadow-lg transition-all group-hover:border-cyan-400 ${open ? "border-cyan-400 shadow-cyan-500/40" : "border-white/20"}`}>
                <motion.span aria-hidden="true" className="text-2xl leading-none" animate={open ? { rotate: [0, -12, 10, 0], scale: [1, 1.25, 1] } : { rotate: 0, scale: 1 }} transition={{ duration: 0.45 }}>
                  {code ? <CountryFlag code={code} /> : "🌐"}
                </motion.span>
              </span>
              <span className="w-full truncate text-center text-xs font-bold text-white/80 group-hover:text-white">{code ? countryLabel(code) : t.dashboard.medalOtherCountry}</span>
              <span className="text-[11px] leading-none text-white/60">{t.dashboard.medalCount(medals.length)}</span>
            </button>
            {/* 도시는 나라 아래로 내려오며 아랫줄 나라를 덮음 (자리를 밀지 않게 띄움) */}
            <AnimatePresence>
              {open && <CityPanel medals={medals} />}
            </AnimatePresence>
          </li>
        )
      })}
    </ul>
  )
}

function CityPanel({ medals }: { medals: Medal[] }) {
  const ref = useRef<HTMLDivElement>(null)
  return (
    <motion.div
      ref={ref}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.25 }}
      // 창 맨 아랫줄 나라는 도시가 화면 밖에 펼쳐져 안 열린 것처럼 보임 → 다 펼쳐지면 보이는 데까지 스크롤 (닫힐 때는 안 함)
      onAnimationComplete={(to) => {
        if (typeof to === "object" && "height" in to && to.height === "auto") ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })
      }}
      className="absolute z-20 top-full -inset-x-1 mt-1 overflow-hidden rounded-2xl border border-cyan-500/40 bg-slate-900 shadow-2xl"
    >
      <ul className="max-h-72 overflow-y-auto no-scrollbar py-2 space-y-1">
        {medals.map((m, n) => (
          <motion.li key={m.visit.id} initial={{ y: -16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: "spring", damping: 13, stiffness: 220, delay: Math.min(n, 8) * 0.05 }}>
            <CityMedal {...m} />
          </motion.li>
        ))}
      </ul>
    </motion.div>
  )
}

// 누르면 동전처럼 뒤집혀 뒷면에 방문한 날짜
function CityMedal({ visit, city }: Medal) {
  const t = useT()
  const [flipped, setFlipped] = useState(false)
  const name = city ? cityLabel(city) : visit.city_id
  const date = formatDate(visit.created_at) || t.dashboard.unknownDate
  const face = "absolute inset-0 rounded-full border flex items-center justify-center [backface-visibility:hidden]"

  return (
    <button type="button" aria-pressed={flipped} onClick={() => setFlipped((f) => !f)} className="group w-full flex flex-col items-center gap-1.5 rounded-xl py-1">
      <span className="block w-14 h-14 [perspective:600px]">
        <motion.span className="block relative w-full h-full [transform-style:preserve-3d]" animate={{ rotateY: flipped ? 180 : 0 }} whileTap={{ scale: 0.9 }} transition={{ type: "spring", damping: 14, stiffness: 120 }}>
          <span aria-hidden="true" className={`${face} border-amber-200/60 bg-gradient-to-br from-amber-300 via-amber-500 to-amber-700 shadow-lg shadow-amber-500/20 group-hover:shadow-amber-400/50 transition-shadow`}>
            <Award className="w-7 h-7 text-amber-950" />
          </span>
          <span aria-hidden={!flipped} className={`${face} border-cyan-300/60 bg-slate-900 [transform:rotateY(180deg)] px-1 text-center text-balance text-[11px] leading-tight font-bold text-cyan-200`}>
            {date}
          </span>
        </motion.span>
      </span>
      <span className="w-full px-1 line-clamp-2 break-words text-center text-xs font-bold text-white/80 group-hover:text-white">{name}</span>
    </button>
  )
}
