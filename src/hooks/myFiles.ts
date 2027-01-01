import { supabase } from "@/lib/supabase"
import { getT } from "@/store/useLocale"

// 화면은 '<내 id>/파일' 한 단계로만 올림 (usePostMedia·useAvatarCrop). Storage 정책도 첫 폴더가 내 id여야 지울 수 있음
export const MY_BUCKETS = ["avatars", "post-images", "post-videos"] as const
export const PAGE = 100

// shortcut: 웹이 올리기 전에만 검사함 (API를 직접 부르면 넘길 수 있음), 사용량이 늘면 실제 Supabase Storage로 시험한 storage.objects 트리거로 서버에서 막기
export const STORAGE_LIMIT_MB = 300

/** 한 버킷의 내 파일 전부, path는 버킷 안 전체 경로. 폴더(id가 없는 항목) 안까지: API로 직접 올리면 생길 수 있고, 하나라도 남으면 서버가 탈퇴를 거절함 */
export async function listMyFiles(bucket: (typeof MY_BUCKETS)[number], folder: string) {
  const storage = supabase.storage.from(bucket)
  const files: { path: string; metadata: Record<string, unknown> | null }[] = []
  const folders: string[] = []
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await storage.list(folder, { limit: PAGE, offset })
    if (error) throw error
    for (const f of data) {
      const path = `${folder}/${f.name}`
      if (f.id) files.push({ path, metadata: f.metadata })
      else folders.push(path)
    }
    if (data.length < PAGE) break
  }
  for (const f of folders) files.push(...(await listMyFiles(bucket, f)))
  return files
}

/** 올리기 오류: 내 폴더 올리기가 RLS에 걸리면 정말 정지인지(20261230130000) 서버에 물어 'suspended'(userErrorMessage가 정지 문구로),
 *  아니면 원래 오류 — 로그인이 끊겨 요청이 비로그인으로 나가도 RLS에 걸림 (그때 정지 문구를 보이지 않게) */
export async function uploadFailure(error: { message: string }): Promise<unknown> {
  if (!/row-level security/i.test(error.message)) return error
  const { data } = await supabase.rpc("my_suspension") // 비로그인이면 권한 오류 → data 없음
  return data?.length ? new Error("suspended") : error
}

/** 새로 올릴 크기(bytes)를 더하면 사용자별 한도를 넘는지: 넘으면 안내 문구, 아니면 null. 목록을 못 읽으면 던짐 (올릴 때만 부름) */
export async function storageFullError(userId: string, newBytes: number): Promise<string | null> {
  const lists = await Promise.all(MY_BUCKETS.map((bucket) => listMyFiles(bucket, userId)))
  const used = lists.flat().reduce((sum, f) => sum + (Number(f.metadata?.size) || 0), newBytes)
  return used > STORAGE_LIMIT_MB * 1024 * 1024 ? getT().system.media.storageFull(STORAGE_LIMIT_MB) : null
}
