import { useState, useRef, useEffect } from "react"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import { compressImage, extensionOf, mediaFileError, videoLengthError } from "@/utils/media"
import { getT } from "@/store/useLocale"

export type Upload = { bucket: 'post-images' | 'post-videos'; path: string }

// 글 저장이 실패하면 이미 올린 파일을 지운다. 정리 실패는 원래 오류를 가리지 않게 기록만
export async function removeUploads(uploads: Upload[]) {
  for (const bucket of new Set(uploads.map(u => u.bucket))) {
    const { error } = await supabase.storage.from(bucket).remove(uploads.filter(u => u.bucket === bucket).map(u => u.path))
    if (error) console.error("업로드 파일 정리 실패:", error)
  }
}

// 글에 붙일 사진·동영상: 고르기(형식·1분 길이 검사, 12개까지)·미리보기·지우기·올리기
export function usePostMedia() {
  const [images, setImages] = useState<File[]>([])
  const [previews, setPreviews] = useState<string[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  // 만든 미리보기 주소 전부. 창이 닫히면(글을 올려도) 한 번에 해제
  const createdUrlsRef = useRef<string[]>([])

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
      toast.error(getT().feed.mediaLimit)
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

  return { images, previews, fileInputRef, checkingVideo, handleImageChange, removeImage, uploadImages }
}
