import { useState } from "react"
import CharCount from "@/components/ui/CharCount"
import { TEXT_LIMITS } from "@/constants/limits"
import { X, Send, Loader2, ImagePlus } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { useStore } from "@/store/useStore"
import { toast } from "sonner"
import { useMediaQuery } from "@/hooks/useMediaQuery"
import { useOnlineStatus } from "@/hooks/useOnlineStatus"
import { usePostMedia, removeUploads, type Upload } from "@/hooks/usePostMedia"

import { userErrorMessage } from "@/utils/errorMessage"
import { useT } from "@/store/useLocale"
import { POST_CATEGORY_IDS, postCategory } from "@/constants/categories"
import { cityLabel } from "@/utils/cityNames"

interface WritePostFormProps {
  onClose: () => void;
  onPostCreate: () => void;
}

export default function WritePostForm({ onClose, onPostCreate }: WritePostFormProps) {
  const t = useT()
  const [categoryId, setCategoryId] = useState("experience")
  const [content, setContent] = useState("")
  const [loading, setLoading] = useState(false)
  const isOnline = useOnlineStatus()
  const isMobile = useMediaQuery("(max-width: 767px)")
  
  const user = useAuth((state) => state.user)
  const selectedCity = useStore((state) => state.selectedCity)
  const discoveredCity = useStore((state) => state.discoveredCity)
  const registerCity = useStore((state) => state.registerCity)
  const { images, previews, fileInputRef, checkingVideo, handleImageChange, removeImage, uploadImages } = usePostMedia()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) {
      toast.error(t.feed.loginRequired)
      return
    }
    if (!content.trim()) return

    setLoading(true)
    let uploads: Upload[] = []
    try {
      // 1. 이미지 업로드
      const uploaded = await uploadImages(user.id)
      if (!uploaded) return // 저장 공간 한도 (안내는 uploadImages가 함, 쓴 글은 창에 그대로)
      uploads = uploaded
      const imageUrls = uploads.map(u => supabase.storage.from(u.bucket).getPublicUrl(u.path).data.publicUrl)

      // 2. 게시글 저장 전: 임시 탐사 상태인지 체크하여 공식 등록
      let finalCityId = selectedCity?.name?.toLowerCase() || "unknown"
      
      if (discoveredCity && selectedCity?.name === discoveredCity.name) {
        // 등록이 안 됐는데 그 이름으로 저장하면 지구본에 없는 도시의 글이 된다 (N21) → 올린 파일을 지우고 멈춤
        const registered = await registerCity(discoveredCity)
        if (registered !== 'ok') {
          await removeUploads(uploads)
          toast.error(registered === 'daily_limit' ? t.feed.cityDailyLimit : t.feed.cityRegisterFailed)
          return
        }
        toast.success(t.feed.firstDiscoverer(cityLabel(discoveredCity)))
        finalCityId = discoveredCity.name.toLowerCase()
      }

      // 3. 게시글 저장 (image_urls 배열 저장)
      const { error } = await supabase.from("posts").insert({
        author_id: user.id,
        city_id: finalCityId,
        category: categoryId,
        content: content.trim(),
        image_urls: imageUrls, // 배열로 저장
      })

      if (error) throw error
      
      // XP 보상(+10)은 posts INSERT 트리거(award_xp_on_post)가 서버에서 지급
      useAuth.getState().fetchProfile(user.id)

      toast.success(t.feed.published) // XP는 하루 한도가 있어 늘 오르지는 않음 (헤더 XP가 바뀌어 보임)
      onPostCreate() // 목록 새로고침
      onClose()
    } catch (error) {
      await removeUploads(uploads)
      // 서버 원문(rate_limited:posts, 제약 이름 등) 대신 한국어 이유
      toast.error(t.feed.publishFailed(userErrorMessage(error)))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={`absolute inset-0 bg-slate-900/98 backdrop-blur-xl z-50 p-6 flex flex-col ${isMobile ? 'pb-[88px]' : ''}`}>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <h3 className="text-xl font-bold text-white">{t.feed.newPost}</h3>
        <button
          aria-label={t.common.close}
          onClick={onClose} 
          className="p-2 text-white/50 hover:text-white transition-colors"
          disabled={loading}
        >
          <X className="w-6 h-6" />
        </button>
      </div>

      <form className="space-y-6 flex-1 flex flex-col" onSubmit={handleSubmit}>
        {/* 카테고리 선택 */}
        <div>
          <label className="block text-sm font-medium text-white/50 mb-3">{t.feed.categoryLabel}</label>
          <div className="flex flex-wrap gap-2">
            {/* 예전엔 피드 탭 목록을 그대로 써서 '노마드'(사용자 검색 탭)를 고를 수 있었고 '카페'는 없었음 (BUG-02) */}
            {POST_CATEGORY_IDS.map(id => (
              <button
                key={id}
                type="button"
                onClick={() => setCategoryId(id)}
                aria-pressed={categoryId === id}
                className={`px-4 py-2 rounded-xl border text-sm transition-all ${
                  categoryId === id 
                    ? "bg-cyan-500 border-cyan-500 text-white shadow-lg shadow-cyan-900/20" 
                    : "bg-white/5 border-white/10 text-white/60 hover:bg-white/10"
                }`}
              >
                {postCategory(id).label}
              </button>
            ))}
          </div>
        </div>

        {/* 내용 입력 */}
        <div className="flex-1 flex flex-col min-h-[150px]">
          <div className="flex items-baseline justify-between mb-3">
            <label className="block text-sm font-medium text-white/50">{t.feed.contentLabel}</label>
            <CharCount value={content} max={TEXT_LIMITS.post} />
          </div>
          <textarea 
            placeholder={t.feed.contentPlaceholder(selectedCity ? cityLabel(selectedCity) : "")}
            maxLength={TEXT_LIMITS.post}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            disabled={loading}
            className="w-full h-full bg-white/5 border border-white/10 rounded-2xl p-4 text-white placeholder:text-white/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus:border-cyan-500/50 resize-none transition-all leading-relaxed"
          />
        </div>

        {/* 이미지 업로드 */}
        <div>
          <label className="block text-sm font-medium text-white/50 mb-3">
            {t.feed.mediaLabel(images.length)}
          </label>
          
          <div className="grid grid-cols-4 gap-2">
            {/* 추가 버튼 */}
            {images.length < 12 && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={checkingVideo}
                className="aspect-square bg-white/5 hover:bg-white/10 border border-white/10 border-dashed rounded-xl flex flex-col items-center justify-center text-white/50 hover:text-cyan-400 transition-all"
              >
                <ImagePlus className="w-6 h-6 mb-1" />
                <span className="text-xs">{t.feed.addMedia}</span>
              </button>
            )}

            {/* 미리보기 목록 */}
            {previews.map((preview, index) => {
              const isVideo = images[index]?.type.startsWith('video/')
              return (
                <div key={index} className="relative aspect-square rounded-xl overflow-hidden group border border-white/10">
                  {isVideo ? (
                    <video src={preview} className="w-full h-full object-cover" muted />
                  ) : (
                    <img src={preview} alt={t.feed.previewAlt(index + 1)} className="w-full h-full object-cover" />
                  )}
                  {/* 마우스가 있는 기기에서만 올렸을 때 보임 (터치 기기·키보드 포커스 때는 늘 보임, UX-04) */}
                  <button
                    aria-label={t.feed.removeMedia}
                    type="button"
                    onClick={() => removeImage(index)}
                    className="absolute top-1 right-1 p-1 bg-black/50 rounded-full text-white transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )
            })}
          </div>
          <input 
            ref={fileInputRef}
            type="file" 
            accept="image/*,video/*" 
            multiple 
            className="hidden" 
            onChange={handleImageChange}
          />
        </div>

        <button 
          type="submit"
          disabled={loading || checkingVideo || !content.trim() || !isOnline}
          title={isOnline ? undefined : t.feed.offlinePost}
          className="w-full py-4 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-2xl transition-all shadow-lg shadow-cyan-900/20 flex items-center justify-center gap-2"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <>
              <Send className="w-5 h-5" />
              {t.feed.publish}
            </>
          )}
        </button>
      </form>
    </div>
  )
}