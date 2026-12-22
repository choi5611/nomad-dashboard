import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { fetchWeather, readCachedWeather, getWeatherIcon, getWeatherLabel } from "./useWeather"

const SEOUL = { lat: 37.5665, lng: 126.978 }
const okResponse = (temperature: number) =>
  ({ ok: true, json: async () => ({ current_weather: { temperature, weathercode: 0 } }) }) as Response

describe("fetchWeather", () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.unstubAllGlobals())

  it("같은 좌표를 동시에 요청하면 네트워크 요청은 한 번", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse(3))
    vi.stubGlobal("fetch", fetchMock)

    const [a, b] = await Promise.all([fetchWeather(SEOUL.lat, SEOUL.lng), fetchWeather(SEOUL.lat, SEOUL.lng)])

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(a).toEqual({ temperature: 3, weathercode: 0 })
    expect(b).toBe(a)
  })

  it("받은 날씨를 저장해 같은 좌표에서만 다시 꺼낸다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okResponse(-1)))
    await fetchWeather(SEOUL.lat, SEOUL.lng)

    expect(readCachedWeather(SEOUL.lat, SEOUL.lng)).toEqual({ temperature: -1, weathercode: 0 })
    expect(readCachedWeather(35.6762, 139.6503)).toBeNull()
  })

  it("3시간이 지난 캐시는 쓰지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okResponse(5)))
    await fetchWeather(SEOUL.lat, SEOUL.lng)
    const now = Date.now()
    vi.spyOn(Date, "now").mockReturnValue(now + 3 * 60 * 60 * 1000 + 1)

    expect(readCachedWeather(SEOUL.lat, SEOUL.lng)).toBeNull()
    vi.restoreAllMocks()
  })

  it("실패한 요청은 남기지 않아 다음 호출에서 다시 요청한다", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 500 } as Response)
      .mockResolvedValueOnce(okResponse(7))
    vi.stubGlobal("fetch", fetchMock)

    await expect(fetchWeather(SEOUL.lat, SEOUL.lng)).rejects.toThrow("weather 500")
    await expect(fetchWeather(SEOUL.lat, SEOUL.lng)).resolves.toEqual({ temperature: 7, weathercode: 0 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("깨진 캐시는 무시한다", () => {
    localStorage.setItem("nomad_weather", "{not json")
    expect(readCachedWeather(SEOUL.lat, SEOUL.lng)).toBeNull()
  })
})

// open-meteo 문서의 WMO 코드 표 (https://open-meteo.com/en/docs)
describe("getWeatherIcon / getWeatherLabel", () => {
  it.each([
    [0, "☀️", "Clear Sky"],
    [2, "⛅", "Partly Cloudy"],
    [3, "☁️", "Overcast"],
    [48, "🌫️", "Foggy"],
    [57, "🌧️", "Rainy"],
    [67, "🌧️", "Rainy"],
    [77, "❄️", "Snowy"],
    [80, "🌦️", "Rain Showers"],
    [82, "🌦️", "Rain Showers"],
    [85, "🌨️", "Snow Showers"],
    [86, "🌨️", "Snow Showers"],
    [97, "⛈️", "Thunderstorm"],
    [99, "⛈️", "Thunderstorm"],
  ])("코드 %i → %s %s", (code, icon, label) => {
    expect(getWeatherIcon(code)).toBe(icon)
    expect(getWeatherLabel(code)).toBe(label)
  })

  it.each([4, 79, 83, 84, 87, 100, -1, NaN])("표에 없는 코드 %d는 ❓ Unknown", (code) => {
    expect(getWeatherIcon(code)).toBe("❓")
    expect(getWeatherLabel(code)).toBe("Unknown")
  })
})
