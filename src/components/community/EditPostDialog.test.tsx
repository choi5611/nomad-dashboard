import { render, screen, fireEvent, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useAuth } from '@/store/useAuth'
import type { FeedPost } from '@/hooks/useInfinitePosts'
import EditPostDialog from './EditPostDialog'

const h = vi.hoisted(() => ({ result: { data: null as unknown, error: null as unknown }, update: vi.fn(), eq: vi.fn() }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      update: (values: unknown) => {
        h.update(table, values)
        const q = { eq: (...a: unknown[]) => { h.eq(...a); return q }, select: () => q, maybeSingle: async () => h.result }
        return q
      },
    }),
  },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const POST = { id: 'p1', content: '오타 있는 글', category: 'tip' }
const FEED = ['posts', 'all', 'seoul']
let client: QueryClient
const onClose = vi.fn()
const open = (post = POST) => render(<QueryClientProvider client={client}><EditPostDialog post={post} onClose={onClose} /></QueryClientProvider>)
const input = () => screen.getByLabelText('내용')
const save = () => screen.getByRole('button', { name: '저장' })
const submit = () => act(async () => { fireEvent.click(save()) })
const cached = () => client.getQueryData<InfiniteData<FeedPost[]>>(FEED)!.pages.flat()

beforeEach(() => {
  vi.clearAllMocks()
  h.result = { data: { content: '고친 글', category: 'cafe', edited_at: '2026-12-31T12:00:00Z' }, error: null }
  useAuth.setState({ user: { id: 'me' } as User })
  client = new QueryClient()
  client.setQueryData(FEED, { pages: [[{ ...POST, likes_count: 3 }, { id: 'p2', content: '다른 글' }]], pageParams: [null] })
})

describe('EditPostDialog', () => {
  it('되어야 함: 앞뒤 빈칸을 떼고 내용·카테고리만 저장, 목록에서는 그 글만 바뀌고 수정됨 시각이 붙는다', async () => {
    open()
    expect(input()).toHaveValue(POST.content)
    expect(screen.getByRole('button', { name: '팁' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.change(input(), { target: { value: '  고친 글 ' } })
    fireEvent.click(screen.getByRole('button', { name: '카페' }))
    await submit()
    expect(h.update).toHaveBeenCalledExactlyOnceWith('posts', { content: '고친 글', category: 'cafe' })
    expect(h.eq).toHaveBeenCalledWith('id', 'p1')
    expect(cached()).toEqual([{ id: 'p1', content: '고친 글', category: 'cafe', edited_at: '2026-12-31T12:00:00Z', likes_count: 3 }, { id: 'p2', content: '다른 글' }])
    expect(toast.success).toHaveBeenCalledWith('게시글을 수정했어요.')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 바뀐 것이 없거나 빈 글이면 저장할 수 없다', () => {
    open()
    expect(save()).toBeDisabled()
    fireEvent.change(input(), { target: { value: `${POST.content} ` } })
    expect(save()).toBeDisabled()
    fireEvent.change(input(), { target: { value: ' \n' } })
    expect(save()).toBeDisabled()
  })

  it('막혀야 함: 실패하면 고친 글을 창에 그대로 두고 이유를 알린다, 목록은 그대로', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.result = { data: null, error: { code: 'P0001', message: 'suspended' } }
    open()
    fireEvent.change(input(), { target: { value: '고친 글' } })
    await submit()
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^수정하지 못했어요\. .*정지/))
    expect(input()).toHaveValue('고친 글')
    expect(save()).toBeEnabled()
    expect(onClose).not.toHaveBeenCalled()
    expect(cached()[0].content).toBe(POST.content)
  })

  it('엣지: 다른 기기에서 이미 지운 글이면 알리고 닫는다', async () => {
    h.result = { data: null, error: null }
    open()
    fireEvent.change(input(), { target: { value: '고친 글' } })
    await submit()
    expect(toast.error).toHaveBeenCalledWith('이미 삭제됐거나 수정할 수 없는 게시글이에요.')
    expect(toast.success).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Esc: 고친 것이 없으면 닫히고, 있으면 쓴 글을 잃지 않게 닫히지 않는다 (취소로 닫음)', () => {
    open()
    fireEvent.change(input(), { target: { value: '고친 글' } })
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.change(input(), { target: { value: POST.content } })
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('엣지: 지금은 없는 옛 카테고리의 글은 DB가 받는 첫 카테고리로 저장', async () => {
    open({ ...POST, category: 'nomad' })
    expect(screen.getByRole('button', { name: '경험담' })).toHaveAttribute('aria-pressed', 'true')
    await submit()
    expect(h.update).toHaveBeenCalledWith('posts', { content: POST.content, category: 'experience' })
  })
})
