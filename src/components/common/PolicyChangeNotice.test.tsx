import { afterEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import PolicyChangeNotice, { POLICY_CHANGE_AT, SIGNUP_BLOCK_AT } from "./PolicyChangeNotice"

describe("PolicyChangeNotice (처리방침 개정 예고, 시행 7일 전부터 서비스 안에서 알림)", () => {
  afterEach(() => vi.useRealTimers())
  const at = (t: number) => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(t)
    return render(<PolicyChangeNotice />)
  }

  it("시행 시각: 2027-01-05 0시·2027-01-06 0시(한국) — DB private.vpn_check_starts_at()·signup_block_starts_at()과 같음", () => {
    expect(POLICY_CHANGE_AT).toBe(Date.parse("2027-01-04T15:00:00Z"))
    expect(SIGNUP_BLOCK_AT).toBe(Date.parse("2027-01-05T15:00:00Z"))
  })

  it("첫 시행 1분 전에는 두 개정 예고를 모두 보여 준다", () => {
    at(POLICY_CHANGE_AT - 60_000)
    expect(screen.getByText(/2027년 1월 5일부터 신고된 계정/)).toBeInTheDocument()
    expect(screen.getByText(/2027년 1월 6일부터 이용 정지 중 탈퇴한 이메일/)).toBeInTheDocument()
  })

  it("경계: 첫 시행 시각부터는 두 번째 예고만", () => {
    at(POLICY_CHANGE_AT)
    expect(screen.queryByText(/1월 5일부터/)).toBeNull()
    expect(screen.getByText(/1월 6일부터/)).toBeInTheDocument()
  })

  it("경계: 두 번째 시행 시각부터는 아무것도 그리지 않는다 (본문에 합쳐짐)", () => {
    const { container } = at(SIGNUP_BLOCK_AT)
    expect(container).toBeEmptyDOMElement()
  })
})
