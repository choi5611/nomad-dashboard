// 서버(Supabase·Postgres) 오류를 사용자가 이해하는 한국어 안내로 바꾼다. 모르는 오류는 영어 원문·테이블 이름 대신 일반 문구
// 문구·숫자는 supabase/migrations의 raise exception·CHECK 제약·속도 제한 트리거와 맞춘다 (한도를 바꾸면 여기도)

// enforce_rate_limit: raise 'rate_limited:<테이블>' (20261215100100_rate_limit_and_length_limits.sql)
// DM·방 메시지와 방 만들기는 20261224110000_dm_room_rate_limits.sql, 새 계정(new_account_*)은 20261224120000_new_account_limits.sql
const RATE_LIMITED = new Map([
  ['messages', '메시지를 너무 빨리 보내고 있어요. 잠시 후 다시 보내 주세요'],
  ['direct_messages', '메시지를 너무 빨리 보내고 있어요. 잠시 후 다시 보내 주세요'],
  ['lounges', '라운지는 하루에 5개까지 만들 수 있어요. 내일 다시 만들어 주세요'],
  ['group_rooms', '그룹은 하루에 20개까지 만들 수 있어요. 내일 다시 만들어 주세요'],
  ['new_account_posts', '새 계정은 가입 후 3일(이메일 가입은 7일) 동안 글을 하루 5개까지 쓸 수 있어요'],
  ['new_account_direct_messages', '새 계정은 가입 후 3일(이메일 가입은 7일) 동안 메시지를 1분에 10개까지 보낼 수 있어요'],
  ['new_account_lounges', '새 계정은 가입 후 3일(이메일 가입은 7일) 동안 라운지를 하루 1개까지 만들 수 있어요'],
  ['new_account_group_rooms', '새 계정은 가입 후 3일(이메일 가입은 7일) 동안 그룹을 하루 5개까지 만들 수 있어요'],
  ['posts', '글은 1시간에 10개까지 쓸 수 있어요. 잠시 후 다시 써 주세요'],
  ['comments', '댓글을 너무 빨리 쓰고 있어요. 잠시 후 다시 써 주세요'],
  // 신고 (D-46 신고 마이그레이션)
  ['reports', '신고는 하루 20번까지 할 수 있어요'],
  ['new_account_reports', '새 계정은 가입 후 3일(이메일 가입은 7일) 동안 신고를 하루 5번까지 할 수 있어요'],
])

// CHECK 제약 이름 (23514, 오류 문구에 "제약 이름"으로 들어옴)
const CHECKS = new Map([
  ['messages_len', '메시지는 1000자까지 보낼 수 있어요'],
  ['dm_len', '메시지는 2000자까지 보낼 수 있어요'],
  ['posts_len', '글은 5000자까지 쓸 수 있어요'],
  ['comments_len', '댓글은 1000자까지 쓸 수 있어요'],
  ['rooms_len', '방 이름은 50자, 설명은 300자까지 쓸 수 있어요'],
  ['chat_rooms_listed_only_anonymous', '실명 그룹은 라운지 목록에 올릴 수 없어요'],
  ['profiles_username_format', '닉네임은 2~15자의 한글, 영문, 숫자, _ 만 쓸 수 있어요'], // 20261222120000_db_hardening.sql
])

// raise exception 문구 그대로
const RAISED = new Map([
  ['delete_window_expired', '보낸 지 5분이 지난 메시지는 삭제할 수 없어요'],
  ['already_deleted', '이미 삭제된 메시지예요'],
  ['not_your_message', '내가 보낸 메시지만 삭제할 수 있어요'],
  ['reserved prefix', '사용할 수 없는 메시지 형식이에요'],
  ['anonymous messages are only allowed in open rooms', '익명 메시지는 라운지에서만 보낼 수 있어요'],
  ['only the room owner can transfer ownership', '방장만 방장을 넘길 수 있어요'],
  ['only the room owner can delete the room', '방장만 방을 삭제할 수 있어요'],
  ['new owner must be another member of the room', '방에 있는 다른 멤버에게만 넘길 수 있어요'],
  ['lounge ownership goes to the longest-staying member', '라운지 방장은 가장 오래 있던 참여자에게 넘어가요'],
  ['username can be changed once every 30 days', '닉네임은 30일에 한 번만 바꿀 수 있어요'], // 20261101090005_xp_farming_guards.sql
  ['visit_country_mismatch', '지금 접속한 나라의 도시만 방문 인증할 수 있어요'], // 20261223100000_server_country.sql
  ['report_self', '자기 자신이나 내 글은 신고할 수 없어요'], // D-46 신고 마이그레이션
])

// 신고 창에서만: 같은 대상을 다시 신고(unique 위반)·볼 수 없는 대상(RLS). 서버 문구(속도 제한·report_self)가 이보다 먼저
const REPORT_CODES = new Map([
  ['23505', '이미 신고한 대상이에요'],
  ['42501', '신고할 수 없는 대상이에요'],
])

export function userErrorMessage(err: unknown, byCode?: Map<unknown, string>): string {
  const { code, message } = (typeof err === 'object' && err !== null ? err : {}) as { code?: unknown; message?: unknown }
  const msg = typeof message === 'string' ? message : ''

  if (msg.startsWith('rate_limited:')) {
    return RATE_LIMITED.get(msg.slice('rate_limited:'.length)) ?? '너무 자주 시도하고 있어요. 잠시 후 다시 해 주세요'
  }
  const raised = RAISED.get(msg)
  if (raised) return raised
  const special = byCode?.get(code)
  if (special) return special

  switch (code) {
    case '23514': {
      const check = [...CHECKS].find(([name]) => msg.includes(`"${name}"`))
      return check?.[1] ?? '입력한 내용이 너무 길거나 형식에 맞지 않아요'
    }
    case '42501':
      return '이 작업을 할 권한이 없어요'
    case '23505':
      return '이미 처리된 요청이에요'
    case '23503':
      return '대상을 찾을 수 없어요. 그 사이 삭제됐을 수 있어요'
  }
  if (/JWT expired/i.test(msg)) return '로그인이 만료됐어요. 다시 로그인해 주세요'
  // 브라우저별 fetch 실패 문구 (Chrome · Firefox · Safari)
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return '인터넷 연결을 확인해 주세요'
  return '잠시 후 다시 시도해 주세요'
}

export const reportErrorMessage = (err: unknown) => userErrorMessage(err, REPORT_CODES)
