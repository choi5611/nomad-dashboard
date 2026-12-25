import { useEffect, useRef, useState } from "react"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import { getCroppedImg } from "@/utils/cropImage"
import { extensionOf } from "@/utils/media"
import { useQueryClient } from "@tanstack/react-query"
import type { User } from "@supabase/supabase-js"
import type { Area } from "react-easy-crop"
import { getT } from "@/store/useLocale"

export function useAvatarCrop(user: User | null, fetchProfile: (userId: string) => Promise<void>) {
  const [imageSrc, setImageSrc] = useState<string | null>(null)
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null)
  const [uploading, setUploading] = useState(false)
  const sourceType = useRef("") // 고른 파일 형식 (사파리 PNG 대신 JPEG로 저장할지)
  const queryClient = useQueryClient()

  // 크롭할 사진 주소는 바뀌거나(취소·적용·다시 고름) 화면이 닫히면 해제
  useEffect(() => () => {
    if (imageSrc) URL.revokeObjectURL(imageSrc)
  }, [imageSrc])

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = "" // 크롭을 취소하고 같은 사진을 다시 골라도 onChange가 오게
    if (!file) return
    if (!file.type.startsWith("image/")) {
      toast.error(getT().settings.imagesOnly)
      return
    }
    sourceType.current = file.type
    setImageSrc(URL.createObjectURL(file))
  }

  const onCropComplete = (_croppedArea: Area, croppedAreaPixels: Area) => {
    setCroppedAreaPixels(croppedAreaPixels)
  }

  const handleAvatarUpload = async () => {
    if (!imageSrc || !croppedAreaPixels || !user) return

    setUploading(true)
    let orphanPath: string | null = null // 올렸지만 아직 프로필이 가리키지 않는 파일
    try {
      const croppedImageBlob = await getCroppedImg(imageSrc, croppedAreaPixels, sourceType.current)
      if (!croppedImageBlob) throw new Error(getT().settings.cropFailed)

      // 확장자·형식은 실제 blob 기준 (webp를 못 만드는 브라우저는 PNG를 줌)
      const path = `${user.id}/${crypto.randomUUID()}.${extensionOf(croppedImageBlob.type)}`

      // Storage 업로드
      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(path, croppedImageBlob, {
          contentType: croppedImageBlob.type,
          upsert: true,
        })

      if (uploadError) throw uploadError
      orphanPath = path

      // Public URL 가져오기
      const { data: { publicUrl } } = supabase.storage
        .from("avatars")
        .getPublicUrl(path)

      // Profiles 테이블 업데이트
      const { error: updateError } = await supabase
        .from("profiles")
        .update({ avatar_url: publicUrl })
        .eq("id", user.id)

      if (updateError) throw updateError
      orphanPath = null

      await fetchProfile(user.id)

      // 캐시 무효화
      queryClient.invalidateQueries({ queryKey: ["posts"] })
      queryClient.invalidateQueries({ queryKey: ["comments"] })

      toast.success(getT().settings.photoChanged)
      setImageSrc(null) // 크롭 모달 닫기
    } catch (error) {
      console.error(error)
      // 프로필에 연결하지 못한 새 파일은 지움 (정리 실패는 원래 오류를 가리지 않게 기록만)
      if (orphanPath) {
        const { error: removeError } = await supabase.storage.from("avatars").remove([orphanPath])
        if (removeError) console.error("아바타 파일 정리 실패:", removeError)
      }
      toast.error(getT().settings.photoUploadFailed(error instanceof Error ? error.message : String(error)))
    } finally {
      setUploading(false)
    }
  }

  return {
    imageSrc,
    setImageSrc,
    crop,
    setCrop,
    zoom,
    setZoom,
    uploading,
    handleFileChange,
    onCropComplete,
    handleAvatarUpload
  }
}
