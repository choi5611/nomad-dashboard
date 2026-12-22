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
    expect(authErrorMessage({ message: 'Invalid login credentials' })).toBe('이메일 또는 비밀번호가 잘못되었습니다.')
    expect(authErrorMessage({ message: 'User already registered' })).toBe('이미 가입된 이메일 주소입니다.')
  })

  it('재설정 세션이 없으면(링크 만료·로그아웃) 비밀번호 찾기를 다시 하라고 한다', () => {
    expect(authErrorMessage({ name: 'AuthSessionMissingError', message: 'Auth session missing!', status: 400 }))
      .toContain('비밀번호 찾기를 다시')
  })

  it('네트워크 실패는 연결 확인 안내', () => {
    expect(authErrorMessage(new TypeError('Failed to fetch'))).toBe('인터넷 연결을 확인해 주세요.')
  })

  it('엣지: 모르는 코드는 상태 코드로, 아무 정보가 없으면 기본 문구 (객체가 아니어도 죽지 않음)', () => {
    expect(authErrorMessage({ code: 'something_new', status: 500 })).toContain('(500)')
    expect(authErrorMessage(null)).toBe('알 수 없는 오류가 발생했습니다.')
    expect(authErrorMessage('boom')).toBe('알 수 없는 오류가 발생했습니다.')
  })
})
