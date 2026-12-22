// Supabase Auth 오류를 한국어 안내로 (로그인·가입·비밀번호 찾기·새 비밀번호가 같이 씀)
// code는 auth-js ErrorCode(@supabase/auth-js lib/error-codes), 옛 서버는 code 없이 message만 줘서 둘 다 본다
const BY_CODE: Record<string, string> = {
  invalid_credentials: "이메일 또는 비밀번호가 잘못되었습니다.",
  email_not_confirmed: "이메일 인증이 완료되지 않았습니다. 메일함을 확인해주세요.",
  user_already_exists: "이미 가입된 이메일 주소입니다.",
  email_address_invalid: "이메일 주소 형식을 확인해 주세요.",
  weak_password: "비밀번호가 너무 약해요. 6자 이상으로 더 길게 만들어 주세요.",
  same_password: "지금 쓰는 비밀번호와 다른 비밀번호를 입력해 주세요.",
  over_email_send_rate_limit: "메일을 너무 자주 요청했어요. 잠시 후 다시 시도해 주세요.",
  over_request_rate_limit: "요청이 너무 많습니다. 잠시 후 다시 시도해주세요.",
}

export function authErrorMessage(error: unknown): string {
  const { message, status, code, name } = (typeof error === "object" && error !== null ? error : {}) as {
    message?: unknown
    status?: unknown
    code?: unknown
    name?: unknown
  }
  const msg = typeof message === "string" ? message : ""

  if (typeof code === "string" && BY_CODE[code]) return BY_CODE[code]
  // 재설정 링크로 들어온 세션이 만료·로그아웃된 뒤 새 비밀번호를 저장하려 할 때
  if (name === "AuthSessionMissingError") return "재설정 링크가 만료됐어요. 비밀번호 찾기를 다시 해 주세요."
  if (msg.includes("Invalid login credentials")) return BY_CODE.invalid_credentials
  if (msg.includes("Email not confirmed")) return BY_CODE.email_not_confirmed
  if (msg.includes("User already registered") || msg.includes("Email already in use")) return BY_CODE.user_already_exists
  if (msg.includes("Password should be at least 6 characters")) return "비밀번호는 최소 6자 이상이어야 합니다."
  if (msg.includes("Too many requests")) return BY_CODE.over_request_rate_limit
  // 브라우저별 fetch 실패 문구 (Chrome · Firefox · Safari)
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return "인터넷 연결을 확인해 주세요."

  // HTTP 상태 코드별 기본 메시지
  switch (status) {
    case 400: return "잘못된 요청입니다. 입력값을 확인해주세요. (400)"
    case 401: return "인증에 실패했습니다. (401)"
    case 404: return "사용자를 찾을 수 없습니다. (404)"
    case 422: return "유효하지 않은 데이터입니다. (422)"
    case 429: return BY_CODE.over_request_rate_limit
    case 500: return "서버 오류가 발생했습니다. 잠시 후 다시 시도해주세요. (500)"
    default: return msg || "알 수 없는 오류가 발생했습니다."
  }
}
