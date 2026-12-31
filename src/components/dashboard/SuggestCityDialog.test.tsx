import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { useAuth } from '@/store/useAuth'
import { useLocale } from '@/store/useLocale'
import { useStore, type City } from '@/store/useStore'
import SuggestCityDialog from './SuggestCityDialog'

const h = vi.hoisted(() => ({ rpc: vi.fn(), error: null as unknown }))
vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: (name: string, args: unknown) => (h.rpc(name, args), Promise.resolve({ data: null, error: h.error })) },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const NARA: City = {
  name: 'Nara (Nara, Japan)', names: { ko: '나라' }, lat: 34.68512, lng: 135.80485, timezone: 'Asia/Tokyo', countryCode: 'JP', currencyCode: 'JPY',
}
const onClose = vi.fn()
const show = (city = NARA) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SuggestCityDialog city={city} onClose={onClose} />
    </QueryClientProvider>,
  )

beforeEach(() => {
  vi.clearAllMocks()
  h.error = null
  act(() => {
    useLocale.setState({ locale: 'ko', explicit: true })
    useAuth.setState({ user: { id: 'u1' } as User })
    useStore.setState({ isLoginModalOpen: false })
  })
})

describe('SuggestCityDialog', () => {
  it('주소를 알면 보이고(같은 이름 구분), 모르면 줄이 없다', () => {
    const { unmount } = show({ ...NARA, address: '일본 > 나라현 > 나라시' })
    expect(screen.getByText('일본 > 나라현 > 나라시')).toBeInTheDocument()
    unmount()
    show()
    expect(screen.queryByText('주소')).toBeNull()
  })

  it('되어야 함: 지역·나라·좌표·시간대·통화가 채워져 있고, 누르면 그대로 보내고 닫힌다', async () => {
    show()
    for (const text of ['나라 · Nara (Nara, Japan)', '일본', '34.6851, 135.8048', 'Asia/Tokyo', 'JPY']) expect(screen.getByText(text)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '이 장소 건의하기' }))
    expect(h.rpc).toHaveBeenCalledExactlyOnceWith('suggest_city', {
      p_name: 'Nara (Nara, Japan)', p_lat: 34.68512, p_lng: 135.80485, p_country_code: 'JP', p_timezone: 'Asia/Tokyo', p_currency_code: 'JPY', p_names: { ko: '나라' },
    })
    expect(toast.success).toHaveBeenCalledWith('나라 핀을 건의했어요. 확인한 뒤 지도에 넣을게요!')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['suggestion_limit', '건의는 하루에 3곳까지 할 수 있어요. 내일 다시 건의해 주세요'],
    ['already_suggested', '이미 건의한 곳이에요. 운영자가 확인하고 있어요'],
    ['city_exists', '근처에 이미 지도에 있는 도시가 있어요'],
  ])('막혀야 함: 서버가 %s로 막으면 까닭을 알리고 창은 그대로', async (message, text) => {
    h.error = { code: 'P0001', message }
    show()
    await userEvent.click(screen.getByRole('button', { name: '이 장소 건의하기' }))
    expect(toast.error).toHaveBeenCalledWith(text)
    expect(toast.success).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('막혀야 함: 로그인 안 했으면 보내지 않고 로그인 창을 연다', async () => {
    act(() => useAuth.setState({ user: null }))
    show()
    await userEvent.click(screen.getByRole('button', { name: '로그인하고 건의하기' }))
    expect(h.rpc).not.toHaveBeenCalled()
    expect(useStore.getState().isLoginModalOpen).toBe(true)
  })

  it('엣지: 다른 언어 이름이 없으면 빈 값으로 보내고 이름을 두 번 쓰지 않는다', async () => {
    show({ ...NARA, names: undefined })
    expect(screen.getByText('Nara (Nara, Japan)')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '이 장소 건의하기' }))
    expect(h.rpc.mock.calls[0][1]).toMatchObject({ p_names: {} })
  })
})
