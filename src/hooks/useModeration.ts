import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { User } from "@supabase/supabase-js"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import type { Database } from "@/types/database"
import { myStorageFile } from "@/utils/media"
import { removeUploads } from "./usePostMedia"
import { listMyFiles } from "./myFiles"

export type OpenReport = Database["public"]["Functions"]["admin_open_reports"]["Returns"][number]
// remove_name·remove_all은 사용자 신고만: 닉네임만 / 사진·소개 + 닉네임 (20261230140000)
// suspend_…는 정지하면서 그것도 지움 (20270101170000)
export type ReportAction = "dismiss" | "remove" | "remove_name" | "remove_all" | "suspend" | "suspend_remove" | "suspend_remove_name" | "suspend_remove_all"

// 운영자 = app_metadata.admin (사용자가 바꿀 수 없는 칸, SQL 편집기에서 넣음). 화면만 가르고 권한은 서버 함수가 다시 확인
export const isAdmin = (user: User | null | undefined) => user?.app_metadata?.admin === true

/** 내 이용 정지 (없으면 null). 정지 중엔 서버가 쓰기를 'suspended'로 막음 (20261230000000_account_suspension.sql) */
export function useMySuspension() {
  const uid = useAuth((s) => s.user?.id)
  return useQuery({
    queryKey: ["my-suspension", uid],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_suspension")
      if (error) throw error
      return data[0] ?? null
    },
    enabled: !!uid,
    staleTime: 1000 * 60 * 5,
  })
}

const reportQueue = queryOptions({
  queryKey: ["admin-reports"],
  queryFn: async () => {
    const [reports, suspensions] = await Promise.all([supabase.rpc("admin_open_reports"), supabase.rpc("admin_suspensions")])
    if (reports.error) throw reports.error
    if (suspensions.error) throw suspensions.error
    return { reports: reports.data, suspensions: suspensions.data }
  },
})

/** 운영자: 열린 신고(대상별) + 정지 중인 사용자. 창을 열었을 때만 */
export function useReportQueue(enabled: boolean) {
  return useQuery({ ...reportQueue, enabled })
}

/** 운영자: 열린 신고 수(대상별, 배지). 신고 알림이 없어서(웹훅 안 씀) 화면을 보는 동안 5분마다·창으로 돌아올 때 다시 읽음 */
export function useOpenReportCount() {
  const admin = useAuth((s) => isAdmin(s.user))
  const { data } = useQuery({
    ...reportQueue,
    enabled: admin,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
    select: (d) => d.reports.length,
  })
  return admin ? (data ?? 0) : 0
}

export function useModerationActions() {
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin-reports"] })

  const handle = useMutation({
    mutationFn: async ({ report, action, days }: { report: OpenReport; action: ReportAction; days?: number }) => {
      const { error } = await supabase.rpc("admin_handle_report", {
        p_target_type: report.target_type,
        p_target_id: report.target_id,
        p_action: action,
        ...(days ? { p_days: days } : {}), // 없으면 영구 정지
      })
      if (error) throw error
      // 지운 내용의 파일도 지운다 (운영자 DELETE 정책: 글 사진·영상·프로필 사진 통). 실패해도 내용은 이미 지워졌으니 기록만
      if (report.target_type === "post" && action !== "dismiss") {
        const urls = (report.snapshot as { image_urls?: unknown } | null)?.image_urls
        await removeUploads(
          (Array.isArray(urls) ? urls : []).flatMap((url) => myStorageFile(url, report.target_user_id, ["post-images", "post-videos"]) ?? []),
        )
      }
      // 프로필 지우기(정지만 하면 안 지움): 사진 칸을 비운 뒤라 그 사람의 프로필 사진 폴더는 어디서도 안 씀 → 통째로 (신고 뒤 바꾼 사진까지)
      if (report.target_type === "user" && /^(suspend_)?remove(_all)?$/.test(action)) {
        const uid = report.target_id
        await listMyFiles("avatars", uid).then(
          (files) => removeUploads(files.map((f) => ({ bucket: "avatars", path: f.path }))),
          (e: unknown) => console.error("업로드 파일 정리 실패:", e),
        )
      }
    },
    onSettled: refresh, // 실패해도 (이미 처리됨 등) 목록을 새로
  })

  const lift = useMutation({
    mutationFn: async (userId: string) => {
      const { error } = await supabase.rpc("admin_lift_suspension", { p_user_id: userId })
      if (error) throw error
    },
    onSettled: refresh,
  })

  return { handle, lift }
}
