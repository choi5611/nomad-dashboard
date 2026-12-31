import { Loader2 } from "lucide-react"
import AnimatedNumber from "@/components/ui/AnimatedNumber"
import { useExchangeRate, BASE_CURRENCY } from "@/hooks/useExchangeRate"
import { useT } from "@/store/useLocale"

interface ExchangeRateWidgetProps {
  targetCurrency: string
}

export default function ExchangeRateWidget({ targetCurrency }: ExchangeRateWidgetProps) {
  const { rate, date, loading, unavailable } = useExchangeRate(targetCurrency)
  const t = useT()

  if (targetCurrency === BASE_CURRENCY) return null // "1 USD = 1.00 USD"는 알려 주는 것이 없음

  // 실시간이 아니라 ECB가 하루 한 번 내는 기준 환율 (UX-03)
  const source = date ? t.dashboard.ecbRate(date) : undefined
  return (
    <span className="flex items-center gap-1" title={source}>
      <span className="sr-only">{t.dashboard.exchangeRate}</span>
      {loading ? (
        <><Loader2 className="w-3.5 h-3.5 animate-spin text-white/50" aria-hidden="true" /> <span className="sr-only">{t.common.loading}</span></>
      ) : unavailable ? (
        <><span className="text-white/50">{targetCurrency}</span> <span className="text-white/50">{t.dashboard.notAvailable}</span></>
      ) : (
        <>
          <span>1 {BASE_CURRENCY} =</span> <AnimatedNumber value={rate ?? 0} precision={2} suffix={` ${targetCurrency}`} />
          {source && <span className="sr-only">{source}</span>}
        </>
      )}
    </span>
  )
}
