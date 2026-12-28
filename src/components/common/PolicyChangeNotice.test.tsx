import { afterEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import PolicyChangeNotice, { POLICY_CHANGE_AT } from "./PolicyChangeNotice"

describe("PolicyChangeNotice (처리방침 개정 예고, 시행 7일 전부터 서비스 안에서 알림)", () => {
  afterEach(() => vi.useRealTimers())

  it("시행 시각은 2027-01-05 0시(한국) — DB private.vpn_check_starts_at()과 같음", () => {
    expect(POLICY_CHANGE_AT).toBe(Date.parse("2027-01-04T15:00:00Z"))
  })

  it("시행 1분 전에는 개정 예고를 보여 준다", () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(POLICY_CHANGE_AT - 60_000)
    render(<PolicyChangeNotice />)
    expect(screen.getByText(/2027년 1월 5일부터 신고된 계정/)).toBeInTheDocument()
  })

  it("경계: 시행 시각부터는 아무것도 그리지 않는다 (본문에 합쳐짐)", () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(POLICY_CHANGE_AT)
    const { container } = render(<PolicyChangeNotice />)
    expect(container).toBeEmptyDOMElement()
  })
})
