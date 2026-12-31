import { getT } from "@/store/useLocale"

// Supabase Auth 오류를 지금 화면 언어의 안내로 (로그인·가입·비밀번호 찾기·새 비밀번호가 같이 씀)
// code는 auth-js ErrorCode(@supabase/auth-js lib/error-codes), 옛 서버는 code 없이 message만 줘서 둘 다 본다
export function authErrorMessage(error: unknown): string {
  const { message, status, code, name } = (typeof error === "object" && error !== null ? error : {}) as {
    message?: unknown
    status?: unknown
    code?: unknown
    name?: unknown
  }
  const msg = typeof message === "string" ? message : ""
  const e = getT().auth.errors
  const BY_CODE: Record<string, string> = {
    invalid_credentials: e.invalidCredentials,
    email_not_confirmed: e.emailNotConfirmed,
    user_already_exists: e.userAlreadyExists,
    email_address_invalid: e.emailAddressInvalid,
    weak_password: e.weakPassword,
    same_password: e.samePassword,
    over_email_send_rate_limit: e.emailRateLimit,
    over_request_rate_limit: e.requestRateLimit,
    captcha_failed: e.captchaFailed,
  }

  if (typeof code === "string" && BY_CODE[code]) return BY_CODE[code]
  // 재설정 링크로 들어온 세션이 만료·로그아웃된 뒤 새 비밀번호를 저장하려 할 때
  if (name === "AuthSessionMissingError") return e.sessionMissing
  if (msg.includes("Invalid login credentials")) return e.invalidCredentials
  if (msg.includes("Email not confirmed")) return e.emailNotConfirmed
  if (msg.includes("User already registered") || msg.includes("Email already in use")) return e.userAlreadyExists
  if (msg.includes("Password should be at least 6 characters")) return e.passwordTooShort
  if (msg.includes("Too many requests")) return e.requestRateLimit
  if (msg.startsWith("captcha protection")) return e.captchaFailed
  // 가입 트리거가 막음(정지 중 탈퇴한 이메일 20261230120000, 일회용 이메일 20270101040000) — Auth는 DB 오류를 이 문구 하나로만 돌려줘 다른 DB 오류와 구분 못 함
  if (msg.includes("Database error saving new user")) return e.signupFailed
  // 브라우저별 fetch 실패 문구 (Chrome · Firefox · Safari)
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return e.network

  // HTTP 상태 코드별 기본 메시지
  switch (status) {
    case 400: return e.badRequest
    case 401: return e.unauthorized
    case 404: return e.notFound
    case 422: return e.invalidData
    case 429: return e.requestRateLimit
    case 500: return e.server
    default: return msg || e.unknown
  }
}
