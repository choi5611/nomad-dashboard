import { useState } from "react"
import { toast } from "sonner"
import { ExternalLink, Loader2, MapPinPlus, X } from "lucide-react"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { useHandleSuggestion, useSuggestionQueue, type CitySuggestion } from "@/hooks/useCitySuggestions"
import { useT } from "@/store/useLocale"
import { countryLabel, textRecord } from "@/utils/cityNames"
import { userErrorMessage } from "@/utils/errorMessage"

const button = "px-3 py-1.5 rounded-lg text-xs font-bold transition-colors disabled:opacity-50"

/** 운영자만: 사용자가 건의한 장소를 보고 핀을 만들거나 거절. 권한은 서버 함수가 다시 확인 */
export default function CitySuggestionsModal({ onClose }: { onClose: () => void }) {
  const t = useT()
  const { data, isLoading, isFetching, refetch } = useSuggestionQueue()
  return (
    <Dialog
      onClose={onClose}
      overlayClassName="backdrop-blur-sm"
      className="max-w-lg bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
    >
      <div className="p-5 flex items-center justify-between border-b border-white/5">
        <div className="flex items-center gap-2">
          <MapPinPlus className="w-5 h-5 text-cyan-400" aria-hidden="true" />
          <DialogTitle className="text-lg font-bold text-white">{t.settings.cityQueue}</DialogTitle>
        </div>
        <button type="button" aria-label={t.common.close} onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors">
          <X className="w-5 h-5 text-gray-400" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        {isLoading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-cyan-500" aria-hidden="true" />
          </div>
        ) : !data ? ( // 받아 둔 목록이 있으면 뒤에서 다시 받기가 실패해도 그대로 (고치던 이름이 지워지지 않게)
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="text-sm text-white/60">{t.settings.cityQueueLoadFailed}</p>
            <button type="button" onClick={() => refetch()} disabled={isFetching} className={`${button} bg-white/10 hover:bg-white/20 text-white`}>
              {t.common.retry}
            </button>
          </div>
        ) : data.length === 0 ? (
          <p className="py-8 text-center text-sm text-white/50">{t.settings.cityQueueEmpty}</p>
        ) : (
          <ul className="space-y-3">
            {data.map((s) => <Suggestion key={s.id} s={s} />)}
          </ul>
        )}
      </div>
    </Dialog>
  )
}

function Suggestion({ s }: { s: CitySuggestion }) {
  const t = useT()
  const { mutateAsync, isPending } = useHandleSuggestion()
  const suggested = textRecord(s.names)
  const [en, setEn] = useState(suggested.en ?? s.display_name.replace(/ \(.*$/, "")) // "Nara (Nara, Japan)" → Nara
  const [ko, setKo] = useState(suggested.ko ?? "")
  const [link, setLink] = useState(s.display_name)

  const run = async (names?: { en: string; ko: string; link: string }) => {
    try {
      await mutateAsync({ id: s.id, names })
      toast.success(names ? t.settings.cityPinned(names.ko) : t.settings.cityRejected)
    } catch (error) {
      toast.error(t.settings.reportActionFailed(userErrorMessage(error)))
    }
  }

  return (
    <li className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words text-sm font-bold text-white">{s.display_name}</p>
        <span className="shrink-0 text-xs text-white/60">{t.settings.citySuggestCount(s.suggest_count)}</span>
      </div>
      <p className="flex flex-wrap gap-x-3 text-xs text-white/60">
        <span>{countryLabel(s.country_code)}</span>
        <span>{s.timezone}</span>
        <span>{s.currency_code}</span>
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${s.lat}%2C${s.lng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
        >
          {s.lat.toFixed(4)}, {s.lng.toFixed(4)}
          <ExternalLink className="w-3 h-3" aria-hidden="true" />
        </a>
      </p>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          run({ en: en.trim(), ko: ko.trim(), link: link.trim() })
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          {([[t.settings.cityNameKo, ko, setKo], [t.settings.cityNameEn, en, setEn], [t.settings.cityLinkName, link, setLink]] as const).map(([label, value, set]) => (
            <label key={label} className="text-xs text-white/50 last:col-span-2">
              {label}
              <input
                value={value}
                onChange={(e) => set(e.target.value)}
                maxLength={60}
                className="mt-1 w-full rounded-lg bg-white/5 border border-white/10 px-2.5 py-1.5 text-sm text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40"
              />
            </label>
          ))}
        </div>
        <div className="flex gap-1.5">
          <button type="submit" disabled={isPending || !en.trim() || !ko.trim() || !link.trim()} className={`${button} bg-cyan-600 hover:bg-cyan-500 text-white`}>
            {t.settings.cityApprove}
          </button>
          <button type="button" onClick={() => run()} disabled={isPending} className={`${button} bg-white/10 hover:bg-white/20 text-white`}>
            {t.settings.cityReject}
          </button>
        </div>
      </form>
    </li>
  )
}
