import { useQuery } from "@tanstack/react-query"

export const BASE_CURRENCY = "USD"

// frankfurter(ECB)가 주는 통화 (https://api.frankfurter.dev/v1/currencies, 2026-12 확인 — BGN은 유로 전환으로 빠짐)
const SUPPORTED_CURRENCIES = [
  "AUD", "BRL", "CAD", "CHF", "CNY", "CZK", "DKK", "EUR", "GBP", "HKD",
  "HUF", "IDR", "ILS", "INR", "ISK", "JPY", "KRW", "MXN", "MYR", "NOK",
  "NZD", "PHP", "PLN", "RON", "SEK", "SGD", "THB", "TRY", "ZAR",
]

// ECB 환율은 영업일 하루 한 번 바뀐다(응답의 date). 도시를 오가도 이 시간 안에는 다시 받지 않는다
export const EXCHANGE_RATE_STALE_MS = 6 * 60 * 60 * 1000
export const EXCHANGE_RATE_RETRY_MS = 60 * 1000

/** 1 USD가 몇 targetCurrency인지. USD는 요청 없이 1, 지원하지 않는 통화·실패는 unavailable */
export function useExchangeRate(targetCurrency: string) {
  const isBase = targetCurrency === BASE_CURRENCY
  const supported = SUPPORTED_CURRENCIES.includes(targetCurrency)
  // 통화별 캐시: 빨리 다른 도시로 옮겨도 늦게 온 이전 통화 응답은 그 통화 캐시에만 들어간다
  const query = useQuery({
    queryKey: ["exchange-rate", targetCurrency],
    queryFn: async () => {
      const res = await fetch(`https://api.frankfurter.dev/v1/latest?from=${BASE_CURRENCY}&to=${targetCurrency}`)
      if (!res.ok) throw new Error(`exchange rate ${res.status}`)
      const data = await res.json()
      const rate = data?.rates?.[targetCurrency]
      if (typeof rate !== "number") throw new Error(`exchange rate missing ${targetCurrency}`)
      return { rate, date: typeof data.date === "string" ? (data.date as string) : null }
    },
    enabled: supported,
    staleTime: EXCHANGE_RATE_STALE_MS,
    gcTime: EXCHANGE_RATE_STALE_MS,
    retry: 1,
    // 못 받았으면 1분마다 다시: 원 환율은 모든 도시가 같이 써서, 도시를 바꿔도 다시 받을 계기가 없음
    refetchInterval: (q) => (q.state.status === "error" ? EXCHANGE_RATE_RETRY_MS : false),
  })

  if (isBase) return { rate: 1, date: null, loading: false, unavailable: false }
  const rate = query.data?.rate ?? null
  return {
    rate,
    date: query.data?.date ?? null,
    loading: supported && query.isPending,
    // 실패를 "1 USD = 0.00"처럼 보이지 않게 「Not Available」로. 받아 둔 값이 있으면 다시 받기가 실패해도 그 값을 보여 준다
    unavailable: !supported || (rate === null && query.isError),
  }
}
