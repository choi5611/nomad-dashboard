import { useState, useRef, useEffect } from "react"
import { X, Send, Loader2, ImagePlus } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { useStore } from "@/store/useStore"
import { toast } from "sonner"
import { useMediaQuery } from "@/hooks/useMediaQuery"
import { useOnlineStatus } from "@/hooks/useOnlineStatus"

import { compressImage, extensionOf, mediaFileError, videoLengthError } from "@/utils/media"
import { userErrorMessage } from "@/utils/errorMessage"

interface WritePostFormProps {
  onClose: () => void;
  onPostCreate: () => void;
  tabs: { id: string, label: string }[];
}

type Upload = { bucket: 'post-images' | 'post-videos'; path: string }

// 글 저장이 실패하면 이미 올린 파일을 지운다. 정리 실패는 원래 오류를 가리지 않게 기록만
async function removeUploads(uploads: Upload[]) {
  for (const bucket of new Set(uploads.map(u => u.bucket))) {
    const { error } = await supabase.storage.from(bucket).remove(uploads.filter(u => u.bucket === bucket).map(u => u.path))
    if (error) console.error("업로드 파일 정리 실패:", error)
  }
}

export default function WritePostForm({ onClose, onPostCreate, tabs }: WritePostFormProps) {
  const [categoryId, setCategoryId] = useState("experience")
  const [content, setContent] = useState("")
  const [loading, setLoading] = useState(false)
  const isOnline = useOnlineStatus()
  const [images, setImages] = useState<File[]>([])
  const [previews, setPreviews] = useState<string[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  // 만든 미리보기 주소 전부. 창이 닫히면(글을 올려도) 한 번에 해제
  const createdUrlsRef = useRef<string[]>([])
  const isMobile = useMediaQuery("(max-width: 767px)")
  
  const user = useAuth((state) => state.user)
  const selectedCity = useStore((state) => state.selectedCity)
  const discoveredCity = useStore((state) => state.discoveredCity)
  const registerCity = useStore((state) => state.registerCity)

  // 동영상 길이(1분)를 읽는 중. 그동안 추가·올리기를 잠가 동영상이 빠진 채 올라가거나 12개를 넘지 않게
  const [checkingVideo, setCheckingVideo] = useState(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    const urls = createdUrlsRef.current
    return () => {
      mountedRef.current = false
      urls.forEach(url => URL.revokeObjectURL(url))
    }
  }, [])

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || [])
    e.target.value = "" // 같은 파일을 다시 골라도 onChange가 오게

    let files: File[] = []
    for (const file of picked) {
      const error = mediaFileError(file)
      if (error) toast.error(error)
      else files.push(file)
    }
    // 사진·GIF만이면 기다리지 않음. 동영상이 섞이면 고른 순서대로 붙이려고 함께 기다림
    if (files.some(file => file.type.startsWith('video/'))) {
      setCheckingVideo(true)
      const errors = await Promise.all(files.map(file => file.type.startsWith('video/') ? videoLengthError(file) : null))
      if (!mountedRef.current) return // 창이 닫힌 뒤 끝난 검사
      setCheckingVideo(false)
      errors.forEach(error => error && toast.error(error))
      files = files.filter((_, i) => !errors[i])
    }
    if (files.length === 0) return

    if (files.length + images.length > 12) {
      toast.error("미디어는 최대 12개까지 업로드할 수 있습니다.")
      return
    }

    setImages(prev => [...prev, ...files])

    const newPreviews = files.map(file => URL.createObjectURL(file))
    createdUrlsRef.current.push(...newPreviews)
    setPreviews(prev => [...prev, ...newPreviews])
  }

  const removeImage = (index: number) => {
    // 메모리 누수 방지를 위해 URL 해제
    URL.revokeObjectURL(previews[index])
    setImages(prev => prev.filter((_, i) => i !== index))
    setPreviews(prev => prev.filter((_, i) => i !== index))
  }

  // 하나라도 실패하면 이미 올라간 것을 지우고 실패를 던진다
  const uploadImages = async (userId: string): Promise<Upload[]> => {
    const results = await Promise.allSettled(images.map(async (file): Promise<Upload> => {
      const isVideo = file.type.startsWith('video/')
      let finalFile = file

      // 사진만 줄여서 올림 (GIF는 움직임이 사라지지 않게 그대로)
      if (!isVideo && file.type !== 'image/gif') {
        try {
          finalFile = await compressImage(file, { maxWidth: 1200, quality: 0.7 })
        } catch (err) {
          console.error("Compression failed, using original file:", err)
        }
      }

      const upload: Upload = {
        bucket: isVideo ? 'post-videos' : 'post-images',
        path: `${userId}/${crypto.randomUUID()}.${extensionOf(finalFile.type)}`,
      }

      const { error: uploadError } = await supabase.storage
        .from(upload.bucket)
        .upload(upload.path, finalFile, { contentType: finalFile.type })

      if (uploadError) throw uploadError
      return upload
    }))

    const uploaded = results.flatMap(r => r.status === 'fulfilled' ? [r.value] : [])
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (failed) {
      await removeUploads(uploaded)
      throw failed.reason
    }
    return uploaded
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) {
      toast.error("로그인이 필요합니다.")
      return
    }
    if (!content.trim()) return

    setLoading(true)
    let uploads: Upload[] = []
    try {
      // 1. 이미지 업로드
      uploads = await uploadImages(user.id)
      const imageUrls = uploads.map(u => supabase.storage.from(u.bucket).getPublicUrl(u.path).data.publicUrl)

      // 2. 게시글 저장 전: 임시 탐사 상태인지 체크하여 공식 등록
      let finalCityId = selectedCity?.name?.toLowerCase() || "unknown"
      
      if (discoveredCity && selectedCity?.name === discoveredCity.name) {
        // 등록이 안 됐는데 그 이름으로 저장하면 지구본에 없는 도시의 글이 된다 (N21) → 올린 파일을 지우고 멈춤
        if (!(await registerCity(discoveredCity))) {
          await removeUploads(uploads)
          toast.error("새 도시를 등록하지 못해 글을 올리지 않았어요. 잠시 후 다시 시도해 주세요.")
          return
        }
        toast.success(`축하합니다! ${discoveredCity.name}의 최초 발견자가 되셨습니다! 🏆`)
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

      toast.success("게시글이 성공적으로 등록되었습니다! (+10 XP)")
      onPostCreate() // 목록 새로고침
      onClose()
    } catch (error) {
      await removeUploads(uploads)
      // 서버 원문(rate_limited:posts, 제약 이름 등) 대신 한국어 이유
      toast.error(`글을 올리지 못했어요. ${userErrorMessage(error)}`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={`absolute inset-0 bg-slate-900/98 backdrop-blur-xl z-50 p-6 flex flex-col ${isMobile ? 'pb-[88px]' : ''}`}>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <h3 className="text-xl font-bold text-white">새 게시글 작성</h3>
        <button
          aria-label="닫기"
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
          <label className="block text-sm font-medium text-white/50 mb-3">카테고리</label>
          <div className="flex flex-wrap gap-2">
            {tabs.filter(t => t.id !== 'all').map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryId(tab.id)}
                aria-pressed={categoryId === tab.id}
                className={`px-4 py-2 rounded-xl border text-sm transition-all ${
                  categoryId === tab.id 
                    ? "bg-cyan-500 border-cyan-500 text-white shadow-lg shadow-cyan-900/20" 
                    : "bg-white/5 border-white/10 text-white/60 hover:bg-white/10"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* 내용 입력 */}
        <div className="flex-1 flex flex-col min-h-[150px]">
          <label className="block text-sm font-medium text-white/50 mb-3">내용</label>
          <textarea 
            placeholder={`${selectedCity?.name}에서의 특별한 경험을 공유해 주세요!`}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            disabled={loading}
            className="w-full h-full bg-white/5 border border-white/10 rounded-2xl p-4 text-white placeholder:text-white/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus:border-cyan-500/50 resize-none transition-all leading-relaxed"
          />
        </div>

        {/* 이미지 업로드 */}
        <div>
          <label className="block text-sm font-medium text-white/50 mb-3">
            사진/동영상 ({images.length}/12)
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
                <span className="text-xs">추가</span>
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
                    <img src={preview} alt={`preview ${index}`} className="w-full h-full object-cover" />
                  )}
                  {/* 마우스가 있는 기기에서만 올렸을 때 보임 (터치 기기·키보드 포커스 때는 늘 보임, UX-04) */}
                  <button
                    aria-label="이미지 삭제"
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
          title={isOnline ? undefined : "오프라인이라 올릴 수 없어요"}
          className="w-full py-4 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-2xl transition-all shadow-lg shadow-cyan-900/20 flex items-center justify-center gap-2"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <>
              <Send className="w-5 h-5" />
              게시물 올리기
            </>
          )}
        </button>
      </form>
    </div>
  )
}