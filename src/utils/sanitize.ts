/**
 * 검색어·해시태그 입력 정리 유틸리티
 * (화면 출력은 React가 이스케이프하므로 HTML 제거 함수는 두지 않는다 — dangerouslySetInnerHTML 금지)
 */

/**
 * 검색어 정리: 앞뒤 공백 제거 + 최대 100자
 * 값은 supabase-js가 URL 파라미터로 보내고 화면 출력은 React가 이스케이프하므로
 * 단어를 지우지 않는다 (예전처럼 "script"를 지우면 "TypeScript" → "Type"이 됐음)
 */
export function sanitizeSearchQuery(query: string): string {
  if (!query) return ''
  return query.trim().substring(0, 100)
}

/**
 * 보낼 채팅 메시지: 앞뒤 공백을 빼고 빈 줄은 한 줄까지만 (줄바꿈만 잔뜩 넣어 화면을 밀어내지 않게, todo2 D-05)
 */
export function tidyMessage(text: string): string {
  return text.trim().replace(/\n\s*\n(\s*\n)+/g, '\n\n')
}

/**
 * 해시태그를 안전하게 처리
 */
export function sanitizeHashtag(hashtag: string): string {
  if (!hashtag) return ''

  // 해시태그는 영문, 숫자, 한글, 언더스코어만 허용
  return hashtag
    .replace(/[^a-zA-Z0-9가-힣ㄱ-ㅎㅏ-ㅣ_]/g, '')
    .substring(0, 50) // 최대 50자
}

/**
 * LIKE·ILIKE 패턴 안에 넣는 값: %, _, \ 를 와일드카드가 아닌 글자 그대로 찾게 이스케이프
 * shortcut: PostgREST가 *를 %로 바꿔서 *는 한 글자 와일드카드(_)로 바꿈(그 자리에 아무 글자나 맞음), *까지 정확히 찾아야 하면 RPC로
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&').replace(/\*/g, '_')
}
