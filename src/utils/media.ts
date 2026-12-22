/**
 * 글·아바타 사진/동영상: 압축, 고를 때 검사, 화면에 띄워도 되는 주소인지
 */

interface CompressOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  type?: string;
}

export async function compressImage(file: File, options: CompressOptions = {}): Promise<File> {
  const {
    maxWidth = 1920,
    maxHeight = 1080,
    quality = 0.8,
    type = 'image/webp' // 용량 대비 화질이 뛰어난 webp 권장
  } = options;

  const src = URL.createObjectURL(file);
  const img = new Image();
  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = src;
    });
  } finally {
    URL.revokeObjectURL(src);
  }

  const canvas = document.createElement('canvas');
  let width = img.width;
  let height = img.height;

  // 비율 유지하며 최대 크기 제한
  if (width > height) {
    if (width > maxWidth) {
      height = Math.round((height * maxWidth) / width);
      width = maxWidth;
    }
  } else {
    if (height > maxHeight) {
      width = Math.round((width * maxHeight) / height);
      height = maxHeight;
    }
  }

  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context not found');
  ctx.drawImage(img, 0, 0, width, height);

  const encode = (t: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, t, quality));
  let blob = await encode(type);
  // webp 인코딩을 못 하는 브라우저(사파리 등)는 PNG를 주어 사진이 몇 MB가 된다 → 투명도가 없는 JPEG 원본은 JPEG로
  if (blob && blob.type !== type && file.type === 'image/jpeg') blob = await encode('image/jpeg');
  if (!blob) throw new Error('Canvas to Blob failed');

  // 이름·형식은 실제로 받은 blob 기준 (요청한 형식과 다를 수 있음)
  return new File([blob], `${file.name.replace(/\.[^/.]+$/, '')}.${extensionOf(blob.type)}`, {
    type: blob.type,
    lastModified: Date.now(),
  });
}

/** image/webp → webp, video/quicktime → mov */
export function extensionOf(mimeType: string): string {
  const sub = mimeType.split('/')[1] ?? '';
  return { jpeg: 'jpg', quicktime: 'mov' }[sub] ?? sub;
}

const MB = 1024 * 1024;
// 버킷 형식·한도(post-videos 50MB, post-images 10MB)와 같게. 다시 인코딩하는 사진만 원본이 더 커도 됨
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** 글 첨부로 고른 파일의 문제 (없으면 null). 올리기 전에 걸러 큰 파일을 끝까지 올린 뒤에야 실패하지 않게 */
export function mediaFileError(file: File): string | null {
  if (VIDEO_TYPES.includes(file.type)) return file.size > 50 * MB ? `${file.name}: 동영상은 50MB까지 올릴 수 있습니다.` : null;
  // GIF는 움직임이 사라지지 않게 변환하지 않고 그대로 올림
  if (file.type === 'image/gif') return file.size > 10 * MB ? `${file.name}: GIF는 10MB까지 올릴 수 있습니다.` : null;
  // 1200px로 줄여 올리지만 너무 큰 원본은 휴대폰에서 디코딩이 실패할 수 있음
  if (PHOTO_TYPES.includes(file.type)) return file.size > 20 * MB ? `${file.name}: 사진은 20MB까지 올릴 수 있습니다.` : null;
  return `${file.name}: 지원하지 않는 형식입니다 (사진 JPG·PNG·WebP·GIF, 동영상 MP4·WebM·MOV).`;
}

/** 이 프로젝트 Storage 공개 주소면 버킷부터의 경로 ("post-images/<uid>/<파일>"), 아니면 null */
function ownStoragePath(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url); // ../ 를 풀어 경로를 비교
    const prefix = '/storage/v1/object/public/';
    return u.origin === new URL(import.meta.env.VITE_SUPABASE_URL).origin && u.pathname.startsWith(prefix)
      ? u.pathname.slice(prefix.length)
      : null;
  } catch {
    return null;
  }
}

/** 글 사진·동영상 주소 종류. 이 프로젝트 Storage의 post-images·post-videos가 아니면 null (띄우지 않음) */
export function postMediaKind(url: unknown): 'image' | 'video' | null {
  const path = ownStoragePath(url);
  if (path?.startsWith('post-images/')) return 'image';
  if (path?.startsWith('post-videos/')) return 'video';
  return null;
}

/** 띄워도 되는 아바타: 이 프로젝트 Storage avatars, 가입 때 넣는 기본 그림(dicebear)·Google·GitHub 프로필 사진 (DB 제약과 같은 범위) */
export function isAllowedAvatarUrl(url: unknown): url is string {
  if (ownStoragePath(url)?.startsWith('avatars/')) return true;
  if (typeof url !== 'string') return false;
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' &&
      (hostname === 'api.dicebear.com' || hostname === 'avatars.githubusercontent.com' || /^lh\d+\.googleusercontent\.com$/.test(hostname));
  } catch {
    return false;
  }
}

/** 아바타 src: 허용된 주소가 아니면(없으면) seed로 만든 기본 그림 */
export function avatarSrc(url: string | null | undefined, seed: string | null | undefined): string {
  return isAllowedAvatarUrl(url) ? url : `https://api.dicebear.com/7.x/avataaars/svg?seed=${seed ?? ''}`;
}
