import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { useOpenSuggestionCount, type CitySuggestion } from '@/hooks/useCitySuggestions'
import { useAuth } from '@/store/useAuth'
import { useLocale } from '@/store/useLocale'
import { useStore } from '@/store/useStore'
import CitySuggestionsModal from './CitySuggestionsModal'

const h = vi.hoisted(() => ({ list: [] as unknown[], listError: null as unknown, handleError: null as unknown, handled: vi.fn(), lists: 0 }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: unknown) => {
      if (name === 'admin_city_suggestions') {
        h.lists++
        return Promise.resolve({ data: h.listError ? null : h.list, error: h.listError })
      }
      h.handled(args)
      return Promise.resolve({ data: null, error: h.handleError })
    },
  },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const nara: CitySuggestion = {
  id: 's1', display_name: 'Nara (Nara, Japan)', names: { ko: '나라' }, lat: 34.6851, lng: 135.8048, country_code: 'JP',
  timezone: 'Asia/Tokyo', currency_code: 'JPY', suggest_count: 2, first_at: '2027-01-01T00:00:00Z',
}
const fetchCities = vi.fn(async () => {})
const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>)
const show = () => wrap(<CitySuggestionsModal onClose={() => {}} />)
const card = async () => within((await screen.findByText('Nara (Nara, Japan)')).closest('li')!)

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(h, { list: [nara], listError: null, handleError: null, lists: 0 })
  act(() => {
    useLocale.setState({ locale: 'ko', explicit: true })
    useStore.setState({ fetchCities })
  })
})

describe('CitySuggestionsModal (운영자)', () => {
  it('되어야 함: 원래 이름·나라·좌표(지도 링크)·건의 수를 보이고, 이름은 채워져 있다', async () => {
    show()
    const c = await card()
    for (const text of ['2명 건의', '일본', 'Asia/Tokyo', 'JPY']) expect(c.getByText(text)).toBeInTheDocument()
    expect(c.getByRole('link')).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=34.6851%2C135.8048')
    expect(c.getByLabelText('한국어 이름')).toHaveValue('나라')
    expect(c.getByLabelText('영어 이름')).toHaveValue('Nara')
  })

  it('되어야 함: 이름을 고쳐 핀을 만들면 고친 이름으로 보내고, 지도와 목록을 새로 받는다', async () => {
    show()
    const c = await card()
    await userEvent.clear(c.getByLabelText('한국어 이름'))
    await userEvent.type(c.getByLabelText('한국어 이름'), ' 나라시 ')
    await userEvent.click(c.getByRole('button', { name: '핀 만들기' }))
    expect(h.handled).toHaveBeenCalledExactlyOnceWith({ p_id: 's1', p_approve: true, p_name_en: 'Nara', p_name_ko: '나라시', p_link_name: 'Nara (Nara, Japan)' })
    expect(fetchCities).toHaveBeenCalledTimes(1)
    expect(toast.success).toHaveBeenCalledWith('나라시 핀을 만들었어요')
    await waitFor(() => expect(h.lists).toBe(2))
  })

  it('막혀야 함: 뒤에서 다시 받기(5분마다·창으로 돌아올 때)가 실패해도 고치던 이름이 지워지지 않는다', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={client}><CitySuggestionsModal onClose={() => {}} /></QueryClientProvider>)
    await userEvent.type((await card()).getByLabelText('한국어 이름'), '시')
    h.listError = { message: 'boom' }
    await act(() => client.refetchQueries())
    expect(h.lists).toBe(2)
    expect((await card()).getByLabelText('한국어 이름')).toHaveValue('나라시')
  })

  it('같은 이름의 도시가 이미 있으면 까닭을 알리고, 구분할 이름을 고쳐 보낼 수 있다. 비우면 막힘 (R5)', async () => {
    h.handleError = { code: 'P0001', message: 'city_name_taken' }
    show()
    const c = await card()
    const link = c.getByLabelText(/^구분할 이름/)
    expect(link).toHaveValue('Nara (Nara, Japan)')
    await userEvent.click(c.getByRole('button', { name: '핀 만들기' }))
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('이 이름을 쓰는 도시가 이미 있어요'))
    await userEvent.clear(link)
    expect(c.getByRole('button', { name: '핀 만들기' })).toBeDisabled()
    await userEvent.type(link, ' Nara (JP) ')
    await userEvent.click(c.getByRole('button', { name: '핀 만들기' }))
    expect(h.handled).toHaveBeenLastCalledWith({ p_id: 's1', p_approve: true, p_name_en: 'Nara', p_name_ko: '나라', p_link_name: 'Nara (JP)' })
  })

  it('막혀야 함: 이름이 비면(빈칸만도) 핀을 만들 수 없다. 거절은 됨', async () => {
    h.list = [{ ...nara, names: {} }]
    show()
    const c = await card()
    expect(c.getByLabelText('한국어 이름')).toHaveValue('')
    await userEvent.type(c.getByLabelText('한국어 이름'), '  ')
    expect(c.getByRole('button', { name: '핀 만들기' })).toBeDisabled()
    await userEvent.click(c.getByRole('button', { name: '거절' }))
    expect(h.handled).toHaveBeenCalledExactlyOnceWith({ p_id: 's1', p_approve: false })
    expect(fetchCities).not.toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalledWith('건의를 거절했어요')
  })

  it('엣지: 다른 운영자가 먼저 처리했으면 까닭을 알리고 목록을 새로 받는다', async () => {
    h.handleError = { code: 'P0002', message: 'already_handled' }
    show()
    await userEvent.click((await card()).getByRole('button', { name: '핀 만들기' }))
    expect(toast.error).toHaveBeenCalledWith('처리하지 못했어요: 이미 처리된 건의예요')
    expect(fetchCities).not.toHaveBeenCalled()
    await waitFor(() => expect(h.lists).toBe(2))
  })

  it('엣지: 건의가 없을 때와 못 불러왔을 때를 구분하고, 다시 시도하면 나온다', async () => {
    h.list = []
    const { unmount } = show()
    expect(await screen.findByText('기다리는 건의가 없어요')).toBeInTheDocument()
    unmount()
    Object.assign(h, { list: [nara], listError: { code: '42501', message: 'not_admin' } })
    show()
    expect(await screen.findByText('건의 목록을 불러오지 못했어요')).toBeInTheDocument()
    h.listError = null
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    await card()
  })
})

describe('useOpenSuggestionCount', () => {
  const Count = () => <p>{`수 ${useOpenSuggestionCount()}`}</p>
  it('되어야 함: 운영자는 기다리는 건의 수', async () => {
    act(() => useAuth.setState({ user: { id: 'a', app_metadata: { admin: true } } as unknown as User }))
    wrap(<Count />)
    expect(await screen.findByText('수 1')).toBeInTheDocument()
  })
  it('막혀야 함: 일반 사용자는 서버에 묻지도 않는다', async () => {
    act(() => useAuth.setState({ user: { id: 'u', app_metadata: {} } as unknown as User }))
    wrap(<Count />)
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByText('수 0')).toBeInTheDocument()
    expect(h.lists).toBe(0)
  })
})
