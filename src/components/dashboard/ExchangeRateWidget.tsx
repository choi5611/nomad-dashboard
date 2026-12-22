import { useState, useEffect } from "react"
import { GlassCard, CardHeader, CardTitle, CardContent } from "@/components/dashboard/GlassCard"
import { DollarSign, Loader2, TrendingUp, AlertCircle } from "lucide-react"
import AnimatedNumber from "@/components/ui/AnimatedNumber"

interface ExchangeRateWidgetProps {
  targetCurrency: string
}

const SUPPORTED_CURRENCIES = [
  "AUD", "BGN", "BRL", "CAD", "CHF", "CNY", "CZK", "DKK", "EUR", "GBP",
  "HKD", "HUF", "IDR", "ILS", "INR", "ISK", "JPY", "KRW", "MXN", "MYR",
  "NOK", "NZD", "PHP", "PLN", "RON", "SEK", "SGD", "THB", "TRY", "USD", "ZAR"
]

export default function ExchangeRateWidget({ targetCurrency }: ExchangeRateWidgetProps) {
  const [rate, setRate] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [unsupported, setUnsupported] = useState(false)
  const baseCurrency = "USD"

  useEffect(() => {
    if (targetCurrency === baseCurrency) {
      setRate(1)
      setUnsupported(false)
      setLoading(false) // 이전 통화 요청이 진행 중이었으면 그 응답은 버려지므로 여기서 끈다
      return
    }

    // 지원하지 않는 통화 체크
    if (!SUPPORTED_CURRENCIES.includes(targetCurrency)) {
      setRate(null)
      setUnsupported(true)
      setLoading(false)
      return
    }

    // 도시를 빨리 바꾸면 이전 통화 응답이 나중에 올 수 있어 버린다
    let stale = false
    async function fetchRate() {
      setLoading(true)
      setUnsupported(false)
      try {
        const res = await fetch(
          `https://api.frankfurter.dev/v1/latest?from=${baseCurrency}&to=${targetCurrency}`
        )
        if (!res.ok) throw new Error(`exchange rate ${res.status}`)
        const data = await res.json()
        const value = data?.rates?.[targetCurrency]
        if (typeof value !== "number") throw new Error(`exchange rate missing ${targetCurrency}`)
        if (!stale) setRate(value)
      } catch (error) {
        if (stale) return
        console.error("Failed to fetch exchange rate", error)
        setRate(null)
        setUnsupported(true) // 실패를 "1 USD = 0.00"처럼 보이지 않게 「Not Available」로
      } finally {
        if (!stale) setLoading(false)
      }
    }

    fetchRate()
    return () => {
      stale = true
    }
  }, [targetCurrency])

  return (
    <GlassCard className="w-64 transition-all hover:bg-white/5">
      <CardHeader className="p-4 pb-2">
        <CardTitle className="text-sm font-medium text-blue-200 flex items-center gap-2">
          <DollarSign className="w-4 h-4" /> <span>Exchange Rate</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-4 pt-2">
        {loading ? (
             <div className="flex items-center gap-2 text-white/50">
               <Loader2 className="w-4 h-4 animate-spin" /> <span>Loading...</span>
             </div>
        ) : unsupported ? (
          <div>
            <div className="text-lg font-bold text-white/50">
               <span>{targetCurrency}</span>
            </div>
            <div className="text-xs text-yellow-400 mt-1 flex items-center gap-1">
              <AlertCircle className="w-3 h-3" /> <span>Not Available</span>
            </div>
          </div>
        ) : (
          <div>
            <div className="text-lg font-bold">
               <span>1 {baseCurrency} = </span>
               <AnimatedNumber value={rate || 0} precision={2} suffix={` ${targetCurrency}`} />
            </div>
            {rate && targetCurrency !== "USD" && (
                <div className="text-xs text-green-400 mt-1 flex items-center gap-1">
                  <TrendingUp className="w-3 h-3" /> <span>Live Rate</span>
                </div>
            )}
            {targetCurrency === "USD" && (
                 <div className="text-xs text-white/50 mt-1"><span>Base Currency</span></div>
            )}
          </div>
        )}
      </CardContent>
    </GlassCard>
  )
}
