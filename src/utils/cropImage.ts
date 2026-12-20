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

export function getRadianAngle(degreeValue: number) {
  return (degreeValue * Math.PI) / 180
}

/**
 * Returns the rotated canvas size and context.
 */
export function rotateSize(width: number, height: number, rotation: number) {
  const rotRad = getRadianAngle(rotation)

  return {
    width:
      Math.abs(Math.cos(rotRad) * width) + Math.abs(Math.sin(rotRad) * height),
    height:
      Math.abs(Math.sin(rotRad) * width) + Math.abs(Math.cos(rotRad) * height),
  }
}

/**
 * This function was adapted from the one in the react-easy-crop helper lib.
 * crop: { x: number, y: number }
 * pixelCrop: { x: number, y: number, width: number, height: number }
 * rotation: number
 */
export async function getCroppedImg(
  imageSrc: string,
  pixelCrop: { x: number, y: number, width: number, height: number },
  rotation = 0,
  flip = { horizontal: false, vertical: false },
  maxSize = AVATAR_MAX_SIZE
): Promise<Blob | null> {
  const image = await createImage(imageSrc)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')

  if (!ctx) {
    return null
  }

  const rotRad = getRadianAngle(rotation)

  // calculate bounding box of the rotated image
  const { width: bBoxWidth, height: bBoxHeight } = rotateSize(
    image.width,
    image.height,
    rotation
  )

  // set canvas size to match the bounding box
  canvas.width = bBoxWidth
  canvas.height = bBoxHeight

  // translate canvas context to a central point to allow rotating and flipping around the center
  ctx.translate(bBoxWidth / 2, bBoxHeight / 2)
  ctx.rotate(rotRad)
  ctx.scale(flip.horizontal ? -1 : 1, flip.vertical ? -1 : 1)
  ctx.translate(-image.width / 2, -image.height / 2)

  // draw rotated image
  ctx.drawImage(image, 0, 0)

  // croppedAreaPixels values are bounding box relative
  // extract the cropped image using these values
  const data = ctx.getImageData(
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height
  )

  // set canvas width to final desired crop size - this will clear existing context
  canvas.width = pixelCrop.width
  canvas.height = pixelCrop.height

  // paste generated rotate image at the top left corner
  ctx.putImageData(data, 0, 0)

  // 자른 영역 그대로(수천 px) 저장하면 수백 KB라 표시 크기에 맞춰 줄인다
  const out = fitWithin(pixelCrop.width, pixelCrop.height, maxSize)
  const target = document.createElement('canvas')
  target.width = out.width
  target.height = out.height
  const targetCtx = target.getContext('2d')
  if (!targetCtx) {
    return null
  }
  targetCtx.drawImage(canvas, 0, 0, out.width, out.height)

  // As a blob
  return new Promise((resolve) => {
    target.toBlob((file) => {
      resolve(file)
    }, 'image/webp', 0.8)
  })
}
