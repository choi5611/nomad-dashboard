import { toast } from "sonner"
import { Loader2, MapPinPlus, X } from "lucide-react"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { useSuggestCity } from "@/hooks/useCitySuggestions"
import { useAuth } from "@/store/useAuth"
import { useStore, type City } from "@/store/useStore"
import { useT } from "@/store/useLocale"
import { cityLabel, countryLabel } from "@/utils/cityNames"
import { userErrorMessage } from "@/utils/errorMessage"

/** 지도에 핀이 없는 장소를 운영자에게 건의. 필요한 정보는 고른 장소에서 다 채워지므로 확인하고 누르기만 */
export default function SuggestCityDialog({ city, onClose }: { city: City; onClose: () => void }) {
  const t = useT()
  const user = useAuth((s) => s.user)
  const openLoginModal = useStore((s) => s.openLoginModal)
  const { mutateAsync, isPending } = useSuggestCity()

  const submit = async () => {
    if (!user) {
      onClose()
      openLoginModal()
      return
    }
    try {
      await mutateAsync(city)
      toast.success(t.dashboard.suggestDone(cityLabel(city)))
      onClose()
    } catch (error) {
      toast.error(userErrorMessage(error))
    }
  }

  const rows = [
    [t.dashboard.suggestName, cityLabel(city) === city.name ? city.name : `${cityLabel(city)} · ${city.name}`],
    [t.dashboard.suggestCountry, countryLabel(city.countryCode)],
    ...(city.address ? [[t.dashboard.suggestAddress, city.address]] : []),
    [t.dashboard.suggestCoords, `${city.lat.toFixed(4)}, ${city.lng.toFixed(4)}`],
    [t.dashboard.suggestTimezone, city.timezone],
    [t.dashboard.suggestCurrency, city.currencyCode],
  ]

  return (
    <Dialog onClose={onClose} overlayClassName="backdrop-blur-sm" className="max-w-md bg-slate-900 border border-white/10 rounded-2xl shadow-2xl p-5 max-h-[85vh] overflow-y-auto">
      <div className="flex items-center justify-between gap-3">
        <DialogTitle className="text-lg font-bold text-white">{t.dashboard.suggestTitle}</DialogTitle>
        <button type="button" aria-label={t.common.close} onClick={onClose} className="p-2 -mr-2 rounded-full hover:bg-white/10 transition-colors">
          <X className="w-5 h-5 text-white/60" />
        </button>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-white/70 break-keep">{t.dashboard.suggestHint}</p>
      <dl className="mt-4 rounded-xl border border-white/10 bg-white/5 divide-y divide-white/5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex gap-3 px-4 py-2.5">
            <dt className="w-16 shrink-0 text-white/50">{label}</dt>
            <dd className="min-w-0 break-words text-white">{value}</dd>
          </div>
        ))}
      </dl>
      <button
        type="button"
        onClick={submit}
        disabled={isPending}
        className="mt-5 w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold transition-colors flex items-center justify-center gap-2"
      >
        {isPending ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <MapPinPlus className="w-5 h-5" aria-hidden="true" />}
        {user ? t.dashboard.suggestSubmit : t.dashboard.suggestLogin}
      </button>
    </Dialog>
  )
}
