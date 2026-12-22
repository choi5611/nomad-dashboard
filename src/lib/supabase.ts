import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

// 없으면 main.tsx가 앱 대신 설정 안내 화면을 띄운다
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

// createClient는 URL·키가 비면 모듈을 읽는 중에 throw해 흰 화면이 되므로, 설정이 없을 땐 어디에도 닿지 않는 주소(.invalid)로 만든다
export const supabase = createClient(supabaseUrl || 'https://supabase-env-missing.invalid', supabaseAnonKey || 'missing')
