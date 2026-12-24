import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

// 없으면 main.tsx가 앱 대신 설정 안내 화면을 띄운다
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

// createClient는 URL·키가 비면 모듈을 읽는 중에 throw해 흰 화면이 되므로, 설정이 없을 땐 어디에도 닿지 않는 주소(.invalid)로 만든다
export const supabase = createClient<Database>(supabaseUrl || 'https://supabase-env-missing.invalid', supabaseAnonKey || 'missing', {
  realtime: {
    // 백그라운드 탭은 브라우저가 타이머를 늦춰 하트비트가 밀리고 연결이 조용히 끊김 → 하트비트를 Web Worker에서 (Worker가 없는 환경은 기존대로)
    worker: typeof Worker !== 'undefined',
    // 끊긴 걸 하트비트가 알면 재시도 간격(최대 10초)을 기다리지 않고 바로 다시 연결 (Supabase 권장 설정)
    heartbeatCallback: (status) => {
      if (status === 'disconnected') supabase.realtime.connect()
    },
  },
})
