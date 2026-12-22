export const createImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image()
    image.addEventListener('load', () => resolve(image))
    image.addEventListener('error', (error) => reject(error))
    image.setAttribute('crossOrigin', 'anonymous') // cross-origin 이슈 방지
    image.src = url
  })

// 아바타는 화면에서 최대 80px(w-20)이라 3배 밀도 화면까지 256px이면 충분하다
export const AVATAR_MAX_SIZE = 256

/** 비율을 유지한 채 긴 변이 max를 넘지 않게 줄인 크기 (작으면 그대로) */
export function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/**
 * 원본 사진에서 자른 영역을 AVATAR_MAX_SIZE 이하로 줄여 webp로.
 * sourceType: 고른 파일 형식 — webp를 못 만드는 브라우저(사파리)에서 JPEG 원본은 JPEG로 (compressImage와 같은 규칙)
 */
export async function getCroppedImg(
  imageSrc: string,
  pixelCrop: { x: number, y: number, width: number, height: number },
  sourceType = '',
): Promise<Blob | null> {
  const image = await createImage(imageSrc)
  // 자른 영역을 결과 크기 canvas에 바로 그린다 — 원본 크기 canvas는 요즘 휴대폰 사진(2,400만 px)이면 iOS 한도(약 1,670만 px)를 넘어 실패
  const out = fitWithin(pixelCrop.width, pixelCrop.height, AVATAR_MAX_SIZE)
  const canvas = document.createElement('canvas')
  canvas.width = out.width
  canvas.height = out.height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    return null
  }
  ctx.drawImage(image, pixelCrop.x, pixelCrop.y, pixelCrop.width, pixelCrop.height, 0, 0, out.width, out.height)

  const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.8))
  const blob = await encode('image/webp')
  // PNG로 나오면 10배쯤 커진다. 투명도가 있을 수 있는 PNG 원본만 그대로 둠
  if (blob && blob.type !== 'image/webp' && sourceType === 'image/jpeg') return encode('image/jpeg')
  return blob
}
