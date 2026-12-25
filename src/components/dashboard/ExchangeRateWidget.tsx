import { GlassCard, CardHeader, CardTitle, CardContent } from "@/components/dashboard/GlassCard"
import { DollarSign, Loader2, AlertCircle } from "lucide-react"
import AnimatedNumber from "@/components/ui/AnimatedNumber"
import { useExchangeRate, BASE_CURRENCY } from "@/hooks/useExchangeRate"
import { useT } from "@/store/useLocale"

interface ExchangeRateWidgetProps {
  targetCurrency: string
}

export default function ExchangeRateWidget({ targetCurrency }: ExchangeRateWidgetProps) {
  const { rate, date, loading, unavailable } = useExchangeRate(targetCurrency)
  const t = useT()

  return (
    <GlassCard className="min-w-0 md:w-64 transition-all hover:bg-white/5">
      <CardHeader className="p-4 pb-2">
        <CardTitle className="text-sm font-medium text-blue-200 flex items-center gap-2">
          <DollarSign className="w-4 h-4" /> <span>{t.dashboard.exchangeRate}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-4 pt-2">
        {loading ? (
             <div className="flex items-center gap-2 text-white/50">
               <Loader2 className="w-4 h-4 animate-spin" /> <span>{t.common.loading}</span>
             </div>
        ) : unavailable ? (
          <div>
            <div className="text-lg font-bold text-white/50">
               <span>{targetCurrency}</span>
            </div>
            <div className="text-xs text-yellow-400 mt-1 flex items-center gap-1">
              <AlertCircle className="w-3 h-3" /> <span>{t.dashboard.notAvailable}</span>
            </div>
          </div>
        ) : (
          <div>
            <div className="text-lg font-bold">
               <span>1 {BASE_CURRENCY} = </span>
               <AnimatedNumber value={rate ?? 0} precision={2} suffix={` ${targetCurrency}`} />
            </div>
            {/* 실시간이 아니라 ECB가 하루 한 번 내는 기준 환율 (UX-03) */}
            {date && <div className="text-xs text-white/50 mt-1"><span>{t.dashboard.ecbRate(date)}</span></div>}
            {targetCurrency === BASE_CURRENCY && (
                 <div className="text-xs text-white/50 mt-1"><span>{t.dashboard.baseCurrency}</span></div>
            )}
          </div>
        )}
      </CardContent>
    </GlassCard>
  )
}
