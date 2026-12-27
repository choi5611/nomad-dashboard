import { useState } from "react"
import { toast } from "sonner"
import { supabase } from "@/lib/supabase"
import { getT } from "@/store/useLocale"
import { userErrorMessage } from "@/utils/errorMessage"

// 내 데이터를 JSON 파일로 받기 (D-57, 서버 export_my_data가 내 것만 모아 줌)
export function useExportMyData() {
  const [exporting, setExporting] = useState(false)

  const exportMyData = async (): Promise<void> => {
    setExporting(true)
    const { data, error } = await supabase.rpc("export_my_data")
    setExporting(false)
    if (error) {
      toast.error(getT().settings.exportDataFailed(userErrorMessage(error)))
      return
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }))
    const a = document.createElement("a")
    a.href = url
    a.download = `nomad-dashboard-my-data-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    // 바로 해제하면 Safari에서 받기가 끊길 수 있음
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return { exportMyData, exporting }
}
