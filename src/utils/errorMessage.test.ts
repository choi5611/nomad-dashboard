import { describe, it, expect, afterEach } from 'vitest'
import { userErrorMessage, reportErrorMessage } from './errorMessage'
import { useLocale } from '@/store/useLocale'

// supabase-js가 돌려주는 오류 모양 { code, message } — 문구는 supabase/migrations의 실제 raise·제약 이름
const pg = (code: string, message: string) => ({ code, message, details: null, hint: null })

describe('userErrorMessage', () => {
  it.each([
    [pg('P0001', 'rate_limited:messages'), '메시지를 너무 빨리 보내고 있어요. 잠시 후 다시 보내 주세요'],
    [pg('P0001', 'rate_limited:direct_messages'), '메시지를 너무 빨리 보내고 있어요. 잠시 후 다시 보내 주세요'],
    [pg('P0001', 'rate_limited:lounges'), '라운지는 하루에 5개까지 만들 수 있어요. 내일 다시 만들어 주세요'],
    [pg('P0001', 'rate_limited:group_rooms'), '그룹은 하루에 20개까지 만들 수 있어요. 내일 다시 만들어 주세요'],
    [pg('P0001', 'rate_limited:new_account_posts'), '새 계정은 가입 후 3일(이메일 가입은 7일) 동안 글을 하루 5개까지 쓸 수 있어요'],
    [pg('P0001', 'rate_limited:new_account_direct_messages'), '새 계정은 가입 후 3일(이메일 가입은 7일) 동안 메시지를 1분에 10개까지 보낼 수 있어요'],
    [pg('P0001', 'rate_limited:new_account_lounges'), '새 계정은 가입 후 3일(이메일 가입은 7일) 동안 라운지를 하루 1개까지 만들 수 있어요'],
    [pg('P0001', 'rate_limited:new_account_group_rooms'), '새 계정은 가입 후 3일(이메일 가입은 7일) 동안 그룹을 하루 5개까지 만들 수 있어요'],
    [pg('P0001', 'rate_limited:posts'), '글은 1시간에 10개까지 쓸 수 있어요. 잠시 후 다시 써 주세요'],
    [pg('P0001', 'rate_limited:friendships'), '친구 요청은 1시간에 30개까지 보낼 수 있어요. 잠시 후 다시 보내 주세요'],
    [pg('P0001', 'rate_limited:comments'), '댓글을 너무 빨리 쓰고 있어요. 잠시 후 다시 써 주세요'],
    [pg('P0001', 'rate_limited:edits'), '글이나 댓글 하나는 하루에 10번까지 고칠 수 있어요. 내일 다시 고쳐 주세요'],
    [pg('P0001', 'rate_limited:reports'), '신고는 하루 20번까지 할 수 있어요'],
    [pg('P0001', 'rate_limited:new_account_reports'), '새 계정은 가입 후 3일(이메일 가입은 7일) 동안 신고를 하루 5번까지 할 수 있어요'],
  ])('속도 제한: %o', (err, expected) => {
    expect(userErrorMessage(err)).toBe(expected)
  })

  it.each([
    ['messages', 'messages_len', '메시지는 1000자까지 보낼 수 있어요'],
    ['direct_messages', 'dm_len', '메시지는 2000자까지 보낼 수 있어요'],
    ['comments', 'comments_len', '댓글은 1000자까지 쓸 수 있어요'],
    ['chat_rooms', 'rooms_len', '방 이름은 50자, 설명은 300자까지 쓸 수 있어요'],
    ['chat_rooms', 'chat_rooms_listed_only_anonymous', '실명 그룹은 라운지 목록에 올릴 수 없어요'],
    ['profiles', 'profiles_username_format', '닉네임은 2~15자의 글자(어느 나라 글자든), 숫자, _ 만 쓸 수 있어요'],
  ])('길이 등 CHECK 제약: %s.%s', (table, check, expected) => {
    expect(userErrorMessage(pg('23514', `new row for relation "${table}" violates check constraint "${check}"`))).toBe(expected)
  })

  it.each([
    [pg('P0001', 'delete_window_expired'), '보낸 지 5분이 지난 메시지는 삭제할 수 없어요'],
    [pg('P0001', 'already_deleted'), '이미 삭제된 메시지예요'],
    [pg('42501', 'not_your_message'), '내가 보낸 메시지만 삭제할 수 있어요'],
    [pg('P0001', 'reserved prefix'), '사용할 수 없는 메시지 형식이에요'],
    [pg('42501', 'only the room owner can delete the room'), '방장만 방을 삭제할 수 있어요'],
    [pg('42501', 'only the room owner can transfer ownership'), '방장만 방장을 넘길 수 있어요'],
    [pg('P0001', 'new owner must be another member of the room'), '방에 있는 다른 멤버에게만 넘길 수 있어요'],
    [pg('P0001', 'username can be changed once every 30 days'), '닉네임은 30일에 한 번만 바꿀 수 있어요'],
    [pg('P0001', 'visit_country_mismatch'), '지금 접속한 나라의 도시만 방문 인증할 수 있어요'],
    [pg('P0001', 'report_self'), '자기 자신이나 내 글은 신고할 수 없어요'],
    [pg('P0001', 'slow_mode'), '지금 방이 붐벼서 10초에 한 번만 보낼 수 있어요'],
    [pg('P0001', 'suspended'), '계정이 이용 정지돼 지금은 할 수 없어요. 기간은 내 정보에서 볼 수 있어요'],
    [pg('P0002', 'no_open_reports'), '이미 처리된 신고예요'],
    [pg('42501', 'new row violates row-level security policy for table "room_members"'), '이 작업을 할 권한이 없어요'],
    [pg('42501', 'permission denied for table chat_rooms'), '이 작업을 할 권한이 없어요'],
    [pg('23505', 'duplicate key value violates unique constraint "room_members_room_id_user_id_key"'), '이미 처리된 요청이에요'],
    [pg('23503', 'insert or update on table "direct_messages" violates foreign key constraint'), '대상을 찾을 수 없어요. 그 사이 삭제됐을 수 있어요'],
    [pg('PGRST303', 'JWT expired'), '로그인이 만료됐어요. 다시 로그인해 주세요'],
    [{ code: '', message: 'TypeError: Failed to fetch' }, '인터넷 연결을 확인해 주세요'],
    [{ code: '', message: 'TypeError: NetworkError when attempting to fetch resource.' }, '인터넷 연결을 확인해 주세요'],
    [{ code: '', message: 'TypeError: Load failed' }, '인터넷 연결을 확인해 주세요'],
  ])('서버 오류 → 안내: %o', (err, expected) => {
    expect(userErrorMessage(err)).toBe(expected)
  })

  it('모르는 오류는 영어 원문·테이블 이름 대신 일반 문구', () => {
    const raw = 'column "foo" of relation "chat_rooms" does not exist'
    const msg = userErrorMessage(pg('42703', raw))
    expect(msg).toBe('잠시 후 다시 시도해 주세요')
    expect(msg).not.toContain('chat_rooms')
  })

  it('엣지: 모르는 테이블의 속도 제한·모르는 CHECK 제약은 각각의 일반 문구', () => {
    expect(userErrorMessage(pg('P0001', 'rate_limited:visits'))).toBe('너무 자주 시도하고 있어요. 잠시 후 다시 해 주세요')
    expect(userErrorMessage(pg('23514', 'new row for relation "x" violates check constraint "x_chk"'))).toBe('입력한 내용이 너무 길거나 형식에 맞지 않아요')
    expect(userErrorMessage(pg('P0001', 'rate_limited:new_account_comments'))).toBe('너무 자주 시도하고 있어요. 잠시 후 다시 해 주세요')
  })

  it('엣지: 객체가 아니거나 문구가 없는 값, 객체 기본 속성 이름도 일반 문구', () => {
    for (const err of [null, undefined, 'boom', 42, {}, new Error(), { message: 123 }, pg('P0001', 'constructor'), pg('P0001', 'rate_limited:constructor')]) {
      expect(typeof userErrorMessage(err)).toBe('string')
    }
    expect(userErrorMessage(null)).toBe('잠시 후 다시 시도해 주세요')
    expect(userErrorMessage(pg('P0001', 'constructor'))).toBe('잠시 후 다시 시도해 주세요')
    expect(userErrorMessage(pg('P0001', 'rate_limited:toString'))).toBe('너무 자주 시도하고 있어요. 잠시 후 다시 해 주세요')
  })
})

describe('reportErrorMessage (신고 창, D-46)', () => {
  it.each([
    [pg('23505', 'duplicate key value violates unique constraint "reports_once"'), '이미 신고한 대상이에요'],
    [pg('42501', 'new row violates row-level security policy for table "reports"'), '신고할 수 없는 대상이에요'],
    [pg('P0001', 'rate_limited:reports'), '신고는 하루 20번까지 할 수 있어요'],
    [pg('42501', 'report_self'), '자기 자신이나 내 글은 신고할 수 없어요'], // 서버 문구가 코드보다 먼저
    [pg('23514', 'new row for relation "reports" violates check constraint "reports_detail_len"'), '입력한 내용이 너무 길거나 형식에 맞지 않아요'],
    [{ code: '', message: 'TypeError: Failed to fetch' }, '인터넷 연결을 확인해 주세요'],
  ])('%o → 안내', (err, expected) => {
    expect(reportErrorMessage(err)).toBe(expected)
  })

  it('회귀: 다른 화면의 23505·42501 문구는 그대로', () => {
    expect(userErrorMessage(pg('23505', 'duplicate key'))).toBe('이미 처리된 요청이에요')
    expect(userErrorMessage(pg('42501', 'permission denied'))).toBe('이 작업을 할 권한이 없어요')
  })
})

describe('화면 언어 (D-56): 부르는 때의 언어로 안내', () => {
  afterEach(async () => {
    await useLocale.getState().setLocale('ko')
  })

  it('되어야 함: 영어 화면이면 속도 제한·권한·모르는 오류·신고 안내가 영어', async () => {
    await useLocale.getState().setLocale('en')
    expect(userErrorMessage(pg('P0001', 'rate_limited:messages'))).toBe("You're sending messages too fast. Please wait a moment and try again")
    expect(userErrorMessage(pg('P0001', 'slow_mode'))).toBe('This room is busy — you can send one message every 10 seconds')
    expect(userErrorMessage(pg('P0001', 'suspended'))).toBe("Your account is suspended, so you can't do this now. See Me for how long")
    expect(userErrorMessage(pg('42501', 'permission denied'))).toBe("You don't have permission to do this")
    expect(userErrorMessage(pg('42703', 'column "foo" does not exist'))).toBe('Please try again in a moment')
    expect(userErrorMessage(pg('23514', 'violates check constraint "dm_len"'))).toBe('Messages can be up to 2,000 characters')
    expect(reportErrorMessage(pg('23505', 'duplicate key'))).toBe("You've already reported this")
  })

  it('회귀: 영어였다가 한국어로 되돌리면 한국어 (언어를 모듈을 불러올 때 고정하지 않음)', async () => {
    await useLocale.getState().setLocale('en')
    await useLocale.getState().setLocale('ko')
    expect(userErrorMessage(null)).toBe('잠시 후 다시 시도해 주세요')
    expect(reportErrorMessage(pg('42501', 'rls'))).toBe('신고할 수 없는 대상이에요')
  })
})
