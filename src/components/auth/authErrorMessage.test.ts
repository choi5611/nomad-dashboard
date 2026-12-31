import { describe, it, expect } from 'vitest'
import { authErrorMessage } from './authErrorMessage'

describe('authErrorMessage', () => {
  it('auth-js 오류 코드로 고른다', () => {
    expect(authErrorMessage({ code: 'same_password', message: 'New password should be different from the old password.' }))
      .toContain('다른 비밀번호')
    expect(authErrorMessage({ code: 'over_email_send_rate_limit', status: 429 })).toContain('메일을 너무 자주')
    expect(authErrorMessage({ code: 'weak_password' })).toContain('너무 약해요')
  })

  it('코드가 없는 옛 서버 응답은 문구로 고른다', () => {
    expect(authErrorMessage({ message: 'Invalid login credentials' })).toBe('이메일 또는 비밀번호가 맞지 않아요.')
    expect(authErrorMessage({ message: 'User already registered' })).toBe('이미 가입된 이메일 주소예요.')
  })

  it('재설정 세션이 없으면(링크 만료·로그아웃) 비밀번호 찾기를 다시 하라고 한다', () => {
    expect(authErrorMessage({ name: 'AuthSessionMissingError', message: 'Auth session missing!', status: 400 }))
      .toContain('비밀번호 찾기를 다시')
  })

  // 회귀: CAPTCHA를 켠 뒤 토큰이 없거나 만료되면 서버가 400 captcha_failed를 주는데 '잘못된 요청이에요(400)'만 떴음
  it('CAPTCHA 실패는 보안 확인을 다시 하라고 한다 (코드·옛 문구 둘 다, 일반 400과 구분)', () => {
    expect(authErrorMessage({ code: 'captcha_failed', status: 400, message: 'captcha protection: request disallowed (no captcha response)' }))
      .toContain('보안 확인')
    expect(authErrorMessage({ status: 400, message: 'captcha protection: request disallowed (timeout-or-duplicate)' })).toContain('보안 확인')
    expect(authErrorMessage({ status: 400, message: 'something else' })).toContain('(400)')
  })

  // 가입 트리거가 막으면 Auth는 500 unexpected_failure "Database error saving new user"만 줌 (로컬 GoTrue로 확인한 모양)
  it('일회용 이메일·정지 중 탈퇴한 이메일로 가입하면 이유와 다시 가입할 수 있는 때를 알린다 (일반 500과 구분)', () => {
    expect(authErrorMessage({ status: 500, code: 'unexpected_failure', message: 'Database error saving new user' }))
      .toBe('가입하지 못했어요. 일회용 이메일은 쓸 수 없으니 평소 쓰는 이메일로 가입해 주세요. 이용 정지 중 탈퇴한 이메일이면 정지가 끝난 뒤 다시 가입할 수 있어요. 둘 다 아니라면 잠시 후 다시 시도해 주세요.')
    expect(authErrorMessage({ status: 500, code: 'unexpected_failure', message: 'Database error updating user' })).toContain('(500)')
  })

  it('네트워크 실패는 연결 확인 안내', () => {
    expect(authErrorMessage(new TypeError('Failed to fetch'))).toBe('인터넷 연결을 확인해 주세요.')
  })

  it('엣지: 모르는 코드는 상태 코드로, 아무 정보가 없으면 기본 문구 (객체가 아니어도 죽지 않음)', () => {
    expect(authErrorMessage({ code: 'something_new', status: 500 })).toContain('(500)')
    expect(authErrorMessage(null)).toBe('알 수 없는 오류가 났어요.')
    expect(authErrorMessage('boom')).toBe('알 수 없는 오류가 났어요.')
  })
})
