import { Loader2 } from "lucide-react"
import AnimatedNumber from "@/components/ui/AnimatedNumber"
import { useExchangeRate, BASE_CURRENCY } from "@/hooks/useExchangeRate"
import { useLocale, useT } from "@/store/useLocale"

interface ExchangeRateWidgetProps {
  targetCurrency: string
  home?: string
}

// "100 JPY = 820 KRW"처럼 읽기 쉬운 단위 (원은 숫자가 커서 1바트는 1, 1엔은 100, 1루피아는 1000)
const unitFor = (rate: number) => (rate >= 10 ? 1 : rate >= 1 ? 100 : 1000)

// 한국어 화면은 그 도시 돈이 몇 원인지, 그 밖과 원화 도시는 1달러가 그 도시 돈으로 얼마인지
export default function ExchangeRateWidget({ targetCurrency, home: homeProp }: ExchangeRateWidgetProps) {
  const locale = useLocale((s) => s.locale)
  const home = homeProp ?? (locale === "ko" ? "KRW" : BASE_CURRENCY)
  const inHome = home !== BASE_CURRENCY && home !== targetCurrency
  const city = useExchangeRate(targetCurrency)
  const mine = useExchangeRate(inHome ? home : BASE_CURRENCY)
  const { date } = inHome && targetCurrency === BASE_CURRENCY ? mine : city
  const loading = city.loading || mine.loading
  const unavailable = city.unavailable || mine.unavailable
  const perCity = (mine.rate ?? 0) / (city.rate || 1) // 그 도시 돈 1이 내 돈으로
  const unit = inHome ? unitFor(perCity) : 1
  const value = inHome ? perCity * unit : (city.rate ?? 0)
  const t = useT()

  if (targetCurrency === BASE_CURRENCY && !inHome) return null // "1 USD = 1.00 USD"는 알려 주는 것이 없음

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
          <span>{unit} {inHome ? targetCurrency : BASE_CURRENCY} =</span> <AnimatedNumber value={value} precision={inHome ? 0 : 2} suffix={` ${inHome ? home : targetCurrency}`} />
          {source && <span className="sr-only">{source}</span>}
        </>
      )}
    </span>
  )
}
