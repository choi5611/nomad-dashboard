/**
 * 글·아바타 사진/동영상: 압축, 고를 때 검사, 화면에 띄워도 되는 주소인지
 */
import { getT } from '@/store/useLocale';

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
  if (VIDEO_TYPES.includes(file.type)) return file.size > 50 * MB ? getT().system.media.videoTooBig(file.name) : null;
  // GIF는 움직임이 사라지지 않게 변환하지 않고 그대로 올림
  if (file.type === 'image/gif') return file.size > 10 * MB ? getT().system.media.gifTooBig(file.name) : null;
  // 1200px로 줄여 올리지만 너무 큰 원본은 휴대폰에서 디코딩이 실패할 수 있음
  if (PHOTO_TYPES.includes(file.type)) return file.size > 20 * MB ? getT().system.media.photoTooBig(file.name) : null;
  return getT().system.media.unsupported(file.name);
}

/** 1분 넘는 동영상이면 안내 (아니면 null). 길이를 읽어야 해서 비동기라 mediaFileError를 통과한 동영상에만 */
export async function videoLengthError(file: File): Promise<string | null> {
  const seconds = await videoDuration(file);
  // shortcut: 길이를 못 읽는 영상은 통과, 서버 길이 검사가 생기면 막기
  if (seconds === null) return null;
  // 비용 때문에 1분까지. 딱 1분으로 찍어도 60.0x초로 나올 수 있어 1초 여유
  return seconds > 61 ? getT().system.media.videoTooLong(file.name) : null;
}

/** 동영상 길이(초), 모르면 null. 브라우저가 못 여는 코덱(HEVC를 HEVC 디코더 없는 크롬 등)이면 MP4·MOV 머리글에서 */
async function videoDuration(file: File): Promise<number | null> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  let timer = 0;
  const seconds = await new Promise<number>((resolve) => {
    video.onloadedmetadata = () => resolve(video.duration); // 녹화한(MediaRecorder) WebM은 Infinity
    video.onerror = () => resolve(NaN);
    timer = window.setTimeout(() => resolve(NaN), 5000); // 끝내 메타데이터를 안 주는 브라우저가 있어도 올리기가 잠긴 채 남지 않게
    video.preload = 'metadata';
    video.src = url;
  });
  clearTimeout(timer);
  URL.revokeObjectURL(url);
  if (Number.isFinite(seconds)) return seconds;
  if (file.type === 'video/webm') return null;
  return mp4Duration(file).catch(() => null); // 읽기 실패도 길이 모름
}

/** MP4·MOV의 moov/mvhd 상자에 적힌 길이(초), 없으면 null. 코덱과 상관없고, 상자 머리만 따라가 파일 전체를 읽지 않음 */
export async function mp4Duration(file: Blob): Promise<number | null> {
  const read = async (at: number, length: number) => new DataView(await file.slice(at, at + length).arrayBuffer());
  // [start, end)에서 type 상자를 찾아 내용의 [시작, 끝)
  const find = async (type: string, start: number, end: number): Promise<[number, number] | null> => {
    for (let at = start; at + 8 <= end; ) {
      const head = await read(at, 16);
      let size = head.getUint32(0);
      let headerSize = 8;
      if (size === 1 && head.byteLength === 16) [size, headerSize] = [Number(head.getBigUint64(8)), 16]; // 4GB 넘는 상자
      else if (size === 0) size = end - at; // 파일 끝까지
      if (size < headerSize) return null; // 깨진 파일
      if (String.fromCharCode(...new Uint8Array(head.buffer, 4, 4)) === type) return [at + headerSize, Math.min(at + size, end)];
      at += size;
    }
    return null;
  };
  const moov = await find('moov', 0, file.size);
  const mvhd = moov && (await find('mvhd', moov[0], moov[1]));
  if (!mvhd) return null;
  const body = await read(mvhd[0], 32);
  const v1 = body.byteLength > 0 && body.getUint8(0) === 1; // 버전 1은 시각·길이가 8바이트
  if (body.byteLength < (v1 ? 32 : 20)) return null;
  const timescale = body.getUint32(v1 ? 20 : 12);
  const duration = v1 ? Number(body.getBigUint64(24)) : body.getUint32(16);
  // 0(조각난 MP4)·전부 1(모름)은 길이를 모르는 것
  return timescale && duration && duration !== 0xffffffff ? duration / timescale : null;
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

/** 지워도 되는 내 파일: 이 프로젝트 Storage의 buckets 중 하나, 첫 폴더가 내 id, 올릴 때 만드는 이름 모양(DB 제약과 같음). 아니면 null */
export function myStorageFile(url: unknown, userId: string, buckets: readonly string[]): { bucket: string; path: string } | null {
  const m = /^([^/]+)\/([^/]+)\/([A-Za-z0-9_-]+\.[A-Za-z0-9]+)$/.exec(ownStoragePath(url) ?? '');
  return m && buckets.includes(m[1]) && m[2] === userId ? { bucket: m[1], path: `${m[2]}/${m[3]}` } : null;
}

/** 글 사진·동영상 주소 종류. 이 프로젝트 Storage의 post-images·post-videos가 아니면 null (띄우지 않음) */
export function postMediaKind(url: unknown): 'image' | 'video' | null {
  const path = ownStoragePath(url);
  if (path?.startsWith('post-images/')) return 'image';
  if (path?.startsWith('post-videos/')) return 'video';
  return null;
}

/** 띄워도 되는 아바타: 이 프로젝트 Storage avatars, Google·GitHub 프로필 사진. DB 제약은 예전 가입 기본값(DiceBear)도 받지만
 *  띄우면 보는 사람마다 그 사람 id가 DiceBear로 가서 없는 것으로 봄 (SEC-09) */
export function isAllowedAvatarUrl(url: unknown): url is string {
  if (ownStoragePath(url)?.startsWith('avatars/')) return true;
  if (typeof url !== 'string') return false;
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' &&
      (hostname === 'avatars.githubusercontent.com' || /^lh\d+\.googleusercontent\.com$/.test(hostname));
  } catch {
    return false;
  }
}

/** 아바타 src: 허용된 주소가 아니면(없으면) seed로 만든 기본 그림 */
export function avatarSrc(url: string | null | undefined, seed: string | null | undefined): string {
  return isAllowedAvatarUrl(url) ? url : defaultAvatar(seed ?? '');
}

const AVATAR_COLORS = ['#22d3ee', '#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#f472b6'];

/** 기본 아바타: seed(사용자 id)마다 정해지는 5×5 좌우 대칭 점무늬 SVG. 브라우저에서 만들어 바깥 서비스에 id를 보내지 않음 */
export function defaultAvatar(seed: string): string {
  let h = 2166136261; // FNV-1a
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  // 마지막 섞기(murmur3): FNV는 아래 비트가 고르지 않음
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  const color = AVATAR_COLORS[(h >>> 15) % AVATAR_COLORS.length];
  let dots = '';
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 5; x++) {
      const on = (h >>> (y * 3 + Math.min(x, 4 - x))) & 1; // 왼쪽 3칸을 오른쪽에 비춤
      dots += `<circle cx="${x * 2 + 3}" cy="${y * 2 + 3}" r=".8" ${on ? `fill="${color}"` : 'fill="#fff" fill-opacity=".1"'}/>`;
    }
  }
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14"><rect width="14" height="14" fill="#1e293b"/>${dots}</svg>`)}`;
}
