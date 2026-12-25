import { Camera } from "lucide-react"
import NomadRankBadge from "./NomadRankBadge"
import MedalCollection from "./MedalCollection"
import { Award } from "lucide-react"
import { avatarSrc } from "@/utils/media"
import { useT } from "@/store/useLocale"

interface ProfileImageSectionProps {
  email: string | undefined
  avatarUrl: string
  userId: string
  xp: number
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void
  uploading: boolean
}

export default function ProfileImageSection({
  email,
  avatarUrl,
  userId,
  xp,
  onFileChange,
  uploading
}: ProfileImageSectionProps) {
  const t = useT()
  return (
    <div className="flex flex-col items-center">
      <div className="relative group">
        <div className="w-24 h-24 rounded-full border-4 border-cyan-500/20 shadow-xl overflow-hidden relative">
          <img
            src={avatarSrc(avatarUrl, userId)}
            alt={t.settings.profilePhoto}
            className="w-full h-full object-cover"
          />
          {/* 마우스가 있는 기기만 올렸을 때 보이고, 터치 기기·키보드 포커스에서는 항상 보인다 (UX-04) */}
          <label
            className="absolute inset-0 bg-black/40 flex items-center justify-center transition-opacity cursor-pointer [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 group-focus-within:opacity-100"
            htmlFor="avatar-upload"
          >
            <Camera className="w-6 h-6 text-white" />
          </label>
        </div>
        <input
          id="avatar-upload"
          type="file"
          accept="image/*"
          aria-label={t.settings.changePhoto}
          className="sr-only"
          onChange={onFileChange}
          disabled={uploading}
        />
      </div>
      <p className="mt-4 text-sm text-white/60">{email}</p>

      {/* Nomad Rank Badge */}
      <NomadRankBadge xp={xp} />

      {/* Visit Medals Collection */}
      <div className="mt-8 space-y-4">
        <div className="flex items-center gap-2 px-1">
          <Award className="w-4 h-4 text-cyan-400" />
          <h3 className="text-[11px] font-bold text-white uppercase tracking-[0.2em] opacity-60">{t.settings.visitMedals}</h3>
        </div>
        <MedalCollection userId={userId} />
      </div>
    </div>
  )
}
