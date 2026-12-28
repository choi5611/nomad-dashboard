// 로컬 Supabase(e2e/supabase) 주소와 키. 키는 Supabase CLI가 모든 로컬 스택에 똑같이 쓰는 공개 데모 값이다 (`supabase status`)
export const LOCAL = {
  url: 'http://127.0.0.1:54321',
  anonKey:
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0',
  serviceKey:
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU',
}

export const PASSWORD = 'e2e-password-123'
export const USERS = {
  a: { email: 'e2e-a@example.test', username: 'e2e_alpha' },
  b: { email: 'e2e-b@example.test', username: 'e2e_bravo' },
}
