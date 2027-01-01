// 서버(Supabase·Postgres) 오류를 사용자가 이해하는 안내(화면 언어, 사전 system.errors)로 바꾼다. 모르는 오류는 영어 원문·테이블 이름 대신 일반 문구
// 문구·숫자는 supabase/migrations의 raise exception·CHECK 제약·속도 제한 트리거와 맞춘다 (한도를 바꾸면 i18n/*/system.ts도)
import { getT } from '@/store/useLocale'
import type { Dict } from '@/i18n/types'

type ErrorKey = keyof Dict['system']['errors']

// enforce_rate_limit: raise 'rate_limited:<테이블>' (20261215100100_rate_limit_and_length_limits.sql)
// DM·방 메시지와 방 만들기는 20261224110000_dm_room_rate_limits.sql, 새 계정(new_account_*)은 20261224120000_new_account_limits.sql
const RATE_LIMITED = new Map<string, ErrorKey>([
  ['messages', 'sendTooFast'],
  ['direct_messages', 'sendTooFast'],
  ['lounges', 'loungesPerDay'],
  ['group_rooms', 'groupsPerDay'],
  ['new_account_posts', 'newAccountPosts'],
  ['new_account_direct_messages', 'newAccountMessages'],
  ['new_account_lounges', 'newAccountLounges'],
  ['new_account_group_rooms', 'newAccountGroups'],
  ['posts', 'postsPerHour'],
  ['comments', 'commentTooFast'],
  ['friendships', 'friendRequestsPerHour'], // 20270101150000_friend_request_limit.sql
  ['edits', 'editsPerDay'], // 글·댓글 하나에 (20270101080000_edit_limit.sql)
  // 신고 (D-46 신고 마이그레이션)
  ['reports', 'reportsPerDay'],
  ['new_account_reports', 'newAccountReports'],
])

// CHECK 제약 이름 (23514, 오류 문구에 "제약 이름"으로 들어옴)
const CHECKS = new Map<string, ErrorKey>([
  ['messages_len', 'messageTooLong'],
  ['dm_len', 'dmTooLong'],
  ['posts_len', 'postTooLong'],
  ['comments_len', 'commentTooLong'],
  ['rooms_len', 'roomTooLong'],
  ['chat_rooms_listed_only_anonymous', 'listedOnlyAnonymous'],
  ['profiles_username_format', 'usernameFormat'], // 20261228200000_unicode_usernames.sql
])

// raise exception 문구 그대로
const RAISED = new Map<string, ErrorKey>([
  ['delete_window_expired', 'deleteWindowExpired'],
  ['already_deleted', 'alreadyDeleted'],
  ['not_your_message', 'notYourMessage'],
  ['reserved prefix', 'reservedPrefix'],
  ['anonymous messages are only allowed in open rooms', 'anonymousOnlyInLounges'],
  ['only the room owner can transfer ownership', 'ownerOnlyTransfer'],
  ['only the room owner can delete the room', 'ownerOnlyDelete'],
  ['new owner must be another member of the room', 'newOwnerMustBeMember'],
  ['lounge ownership goes to the longest-staying member', 'loungeOwnerAuto'],
  ['username can be changed once every 30 days', 'usernameCooldown'], // 20261101090005_xp_farming_guards.sql
  ['visit_country_mismatch', 'visitCountryMismatch'], // 20261223100000_server_country.sql
  ['report_self', 'reportSelf'], // D-46 신고 마이그레이션
  ['username_mismatch', 'usernameMismatch'], // 20261226100000_delete_account.sql
  ['files_remain', 'filesRemain'], // 20270101130000_delete_account_files_first.sql
  ['slow_mode', 'slowMode'], // 붐비는 도시 채팅 느린 모드 (20261228230000_city_chat_broadcast.sql)
  ['suspended', 'suspended'], // 이용 정지 중 쓰기 (20261230000000_account_suspension.sql)
  ['no_open_reports', 'reportAlreadyHandled'],
  // 핀 건의 (20270101010000_city_suggestions.sql)
  ['city_exists', 'cityExists'],
  ['city_name_taken', 'cityNameTaken'], // 20270101110000_same_name_city.sql
  ['city_limit', 'cityLimit'], // 20270101190000_register_city.sql
  ['already_suggested', 'alreadySuggested'],
  ['suggestion_limit', 'suggestionLimit'],
  ['already_handled', 'suggestionHandled'],
])

export function userErrorMessage(err: unknown, byCode?: Map<unknown, string>): string {
  const t = getT().system.errors // 부르는 때의 화면 언어
  const { code, message } = (typeof err === 'object' && err !== null ? err : {}) as { code?: unknown; message?: unknown }
  const msg = typeof message === 'string' ? message : ''

  if (msg.startsWith('rate_limited:')) {
    return t[RATE_LIMITED.get(msg.slice('rate_limited:'.length)) ?? 'tooOften']
  }
  const raised = RAISED.get(msg)
  if (raised) return t[raised]
  const special = byCode?.get(code)
  if (special) return special

  switch (code) {
    case '23514': {
      const check = [...CHECKS].find(([name]) => msg.includes(`"${name}"`))
      return t[check?.[1] ?? 'invalidInput']
    }
    case '42501':
      return t.forbidden
    case '23505':
      return t.alreadyDone
    case '23503':
      return t.notFound
  }
  if (/JWT expired/i.test(msg)) return t.sessionExpired
  // 브라우저별 fetch 실패 문구 (Chrome · Firefox · Safari)
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return t.offline
  return t.unknown
}

// 신고 창에서만: 같은 대상을 다시 신고(unique 위반)·볼 수 없는 대상(RLS). 서버 문구(속도 제한·report_self)가 이보다 먼저
export const reportErrorMessage = (err: unknown) => {
  const t = getT().system.errors
  return userErrorMessage(err, new Map([['23505', t.alreadyReported], ['42501', t.cannotReport]]))
}
