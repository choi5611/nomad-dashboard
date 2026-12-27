import { describe, it, expect, vi, afterEach } from "vitest"
import { render } from "@testing-library/react"
import CountryFlag from "./CountryFlag"

// Windows에서만 국기를 그림으로 (BUG-42): 다른 OS는 이모지, 모르는 코드·잘못된 값은 그대로
const asWindows = () => vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0")

afterEach(() => vi.restoreAllMocks())

describe("CountryFlag", () => {
  it("Windows가 아니면 국기 이모지", () => {
    const { container } = render(<CountryFlag code="kr" />)
    expect(container.textContent).toBe("🇰🇷")
    expect(container.querySelector("img")).toBeNull()
  })

  it("Windows면 그 나라 그림 (대문자 코드도)", () => {
    asWindows()
    const { container } = render(<CountryFlag code="KR" />)
    const img = container.querySelector("img")
    expect(img?.getAttribute("src")).toMatch(/kr.*\.svg/)
    expect(img?.getAttribute("alt")).toBe("")
    expect(container.textContent).toBe("")
  })

  it("Windows여도 그림이 없는 코드는 이모지(글자)로", () => {
    asWindows()
    const { container } = render(<CountryFlag code="QQ" />)
    expect(container.querySelector("img")).toBeNull()
    expect(container.textContent).toBe("🇶🇶")
  })

  it("두 글자 코드가 아니면 아무것도 안 그림", () => {
    asWindows()
    for (const code of ["", "HANS", "419"]) {
      const { container } = render(<CountryFlag code={code} />)
      expect(container.innerHTML).toBe("")
    }
  })
})
