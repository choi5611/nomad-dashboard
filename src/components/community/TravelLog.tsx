import { motion } from "framer-motion"
import { MapPin, Calendar, Loader2, Award } from "lucide-react"
import { useVisits } from "@/hooks/useVisits"
import { useStore } from "@/store/useStore"

interface TravelLogProps {
  userId: string
  compact?: boolean
}

export default function TravelLog({ userId, compact = false }: TravelLogProps) {
  const { data, isPending, isError } = useVisits(userId)
  // 도시 정보는 앱이 처음에 받아 둔 스토어 목록에서 찾는다 (예전엔 열 때마다 도시 전체를 다시 받았음)
  const cities = useStore((s) => s.cities)
  // 방문 city_id는 "소문자 표시 이름"(예: "chiang mai")이라 표시 이름(name)으로 맞춘다
  const visits = (data ?? []).map((v) => ({ ...v, city: cities.find((c) => c.name.toLowerCase() === v.city_id) }))
  const loading = !!userId && isPending

  if (loading) {
    return (
      <div className="flex items-center justify-center py-10">
        <Loader2 className="w-5 h-5 text-cyan-500 animate-spin" />
      </div>
    )
  }

  if (isError) return <p className="py-10 text-center text-xs text-white/40">방문 기록을 불러오지 못했습니다.</p>

  return (
    <div className="w-full">
      {!compact && (
        <div className="flex items-center gap-2 mb-6 px-1">
          <Calendar className="w-4 h-4 text-cyan-400" />
          <h3 className="text-[11px] font-bold text-white uppercase tracking-[0.2em] opacity-60">Operations Log</h3>
        </div>
      )}
      
      <div className={`space-y-6 ${compact ? '' : 'max-h-[350px]'} overflow-y-auto pr-2 no-scrollbar`}>
        {visits.length > 0 ? (
          visits.map((visit, index) => (
            <motion.div 
              key={visit.id || index}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: index * 0.05 }}
              className="flex gap-4 relative group"
            >
              {/* Timeline Line */}
              {index !== visits.length - 1 && (
                <div className="absolute left-[13px] top-7 bottom-[-24px] w-[2px] bg-gradient-to-b from-cyan-500/20 to-transparent" />
              )}
              
              {/* Timeline Indicator */}
              <div className="w-7 h-7 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0 mt-1 transition-colors group-hover:border-cyan-500/30">
                <div className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-white group-hover:text-cyan-400 transition-colors truncate">
                    <span>{visit.city?.name || 'Unknown City'}</span>
                  </h4>
                  <span className="text-[10px] text-white/20 font-mono shrink-0">
                    {visit.created_at 
                      ? new Date(visit.created_at).toLocaleDateString('ko-KR', { year: '2-digit', month: '2-digit', day: '2-digit' }).replace(/\. /g, '.')
                      : 'Unknown Date'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 mt-1 text-[10px] text-white/40 uppercase font-bold tracking-tighter">
                  <MapPin className="w-2.5 h-2.5" />
                  <span>{visit.city?.countryCode || '??'} • CERTIFIED</span>
                </div>
              </div>
            </motion.div>
          ))
        ) : (
          <div className="py-12 text-center bg-white/5 rounded-2xl border border-dashed border-white/10 flex flex-col items-center gap-3">
            <Award className="w-6 h-6 text-white/10" />
            <p className="text-[10px] text-white/20 uppercase font-bold tracking-widest leading-relaxed">
              No certified visits<br/>detected on this signal.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
