import { createClient } from '@supabase/supabase-js'
import { LOCAL, PASSWORD, USERS } from './env'

// 테스트마다(재시도 포함) 같은 출발점으로: 계정(과 그 글·대화)을 모두 지우고 테스트 계정·도시를 새로 만든다
// 새 계정 한도(라운지 하루 1개 등)와 이미 친구인 상태가 다음 테스트로 넘어가지 않게
export async function resetLocalDb() {
  if (!LOCAL.url.startsWith('http://127.0.0.1:')) throw new Error('로컬 Supabase에서만 실행')
  const admin = createClient(LOCAL.url, LOCAL.serviceKey, { auth: { persistSession: false } })

  // 테스트가 첫 글로 등록한 도시부터 지움 (등록한 계정을 먼저 지우면 외래 키에 걸림)
  const { error: de } = await admin.from('cities').delete().not('name', 'in', '(Seoul,Tokyo)')
  if (de) throw de

  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw error
  for (const u of data.users) {
    const { error: e } = await admin.auth.admin.deleteUser(u.id)
    if (e) throw e
  }
  for (const u of Object.values(USERS)) {
    // 닉네임은 가입 때 넘긴다: 가입 뒤 update로 바꾸면 '30일에 한 번' 기록이 남아 onboarding.e2e.ts의 닉네임 변경이 막힘
    const { data: created, error: e } = await admin.auth.admin.createUser({ email: u.email, password: PASSWORD, email_confirm: true, user_metadata: { username: u.username } })
    if (e) throw e
    // 온보딩(가입 뒤 닉네임·동의 창)을 마친 계정으로: 다른 흐름이 그 창에 막히지 않게. 온보딩 자체는 onboarding.e2e.ts가 다시 비움
    const { error: pe } = await admin.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('id', created.user.id)
    if (pe) throw pe
  }

  const { error: ce } = await admin.from('cities').upsert(
    [
      { name: 'Seoul', display_name: 'Seoul, South Korea', lat: 37.5665, lng: 126.978, timezone: 'Asia/Seoul', country_code: 'KR', currency_code: 'KRW', names: { ko: '서울', en: 'Seoul' } },
      { name: 'Tokyo', display_name: 'Tokyo, Japan', lat: 35.6762, lng: 139.6503, timezone: 'Asia/Tokyo', country_code: 'JP', currency_code: 'JPY', names: { ko: '도쿄', en: 'Tokyo' } },
    ],
    { onConflict: 'name' },
  )
  if (ce) throw ce
}
