import { renderHook, act } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toast } from 'sonner'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useCommentDelete } from './useCommentDelete'
import { useCommentEdit } from './useCommentEdit'

const h = vi.hoisted(() => ({ result: { data: null as unknown, error: null as unknown }, calls: [] as unknown[] }))
vi.mock('@/lib/supabase', () => {
  const q: Record<string, unknown> = {
    eq: (...a: unknown[]) => { h.calls.push(['eq', ...a]); return q },
    select: () => q,
    maybeSingle: async () => h.result,
    then: (ok: (v: unknown) => void) => ok(h.result), // delete는 바로 기다림
  }
  const start = (op: string) => (values?: unknown) => { h.calls.push([op, values]); return q }
  return { supabase: { from: (table: string) => { h.calls.push(table); return { update: start('update'), delete: start('delete') } } } }
})
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const KEY = ['comments', 'p1']
const pages = (second: object) => ({ pages: [{ comments: [{ id: 'c1', content: '하나' }], totalCount: 2 }, { comments: [second], totalCount: 0 }], pageParams: [0, 1] })
const BEFORE = pages({ id: 'c2', content: '둘' })
let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)

beforeEach(() => {
  h.calls = []
  vi.clearAllMocks()
  client = new QueryClient()
  client.setQueryData(KEY, BEFORE)
})

describe('useCommentEdit', () => {
  const edit = () => renderHook(() => useCommentEdit('p1'), { wrapper }).result.current('c2', '고침')

  it('되어야 함: 내용만 보내고, 불러온 목록에서는 그 댓글만 바꾼다', async () => {
    h.result = { data: { content: '고침', edited_at: '2026-12-31T12:00:00Z' }, error: null }
    expect(await edit()).toBe(true)
    expect(h.calls).toEqual(['comments', ['update', { content: '고침' }], ['eq', 'id', 'c2']])
    expect(client.getQueryData(KEY)).toEqual(pages({ id: 'c2', content: '고침', edited_at: '2026-12-31T12:00:00Z' }))
  })

  it('막혀야 함: 이미 지워진 댓글이면 false, 서버가 막으면 throw. 목록은 그대로', async () => {
    h.result = { data: null, error: null }
    expect(await edit()).toBe(false)
    h.result = { data: null, error: { message: 'suspended' } }
    await expect(edit()).rejects.toEqual({ message: 'suspended' })
    expect(client.getQueryData(KEY)).toEqual(BEFORE)
  })
})

describe('useCommentDelete', () => {
  it('막혀야 함: 실패하면 이유까지 알린다 (전에는 "삭제하지 못했어요"만)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.result = { data: null, error: { message: 'TypeError: Failed to fetch' } }
    const { result } = renderHook(() => useCommentDelete('p1'), { wrapper })
    act(() => result.current.openDeleteModal('c2'))
    await act(() => result.current.handleDelete())
    expect(h.calls).toContainEqual(['eq', 'id', 'c2'])
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^삭제하지 못했어요\. .+/))
    expect(toast.success).not.toHaveBeenCalled()
  })
})
