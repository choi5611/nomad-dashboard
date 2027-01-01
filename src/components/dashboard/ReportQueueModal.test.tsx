import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { toast } from 'sonner'
import type { OpenReport } from '@/hooks/useModeration'
import ReportQueueModal from './ReportQueueModal'

const h = vi.hoisted(() => ({
  reports: [] as unknown[],
  suspensions: [] as unknown[],
  isError: false,
  handle: vi.fn(async (_: unknown) => {}),
  lift: vi.fn(async (_: unknown) => {}),
}))
vi.mock('@/hooks/useModeration', () => ({
  useReportQueue: () => ({
    data: h.isError ? undefined : { reports: h.reports, suspensions: h.suspensions },
    isLoading: false,
    isError: h.isError,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useModerationActions: () => ({
    handle: { mutateAsync: h.handle, isPending: false, variables: undefined },
    lift: { mutateAsync: h.lift, isPending: false },
  }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const STORAGE = 'https://proj.supabase.co/storage/v1/object/public'
const report = (over: Partial<OpenReport>): OpenReport => ({
  target_type: 'post',
  target_id: 'p1',
  target_user_id: 'bad',
  target_username: 'bad_user',
  report_count: 3,
  reasons: ['sexual', 'spam'],
  details: ['음란 사진이에요'],
  snapshot: { content: '문제의 글', image_urls: [`${STORAGE}/post-images/bad/a.webp`, 'https://evil.example/x.webp'] },
  first_at: '2026-12-30T00:00:00Z',
  last_at: '2026-12-30T01:00:00Z',
  target_suspended: false,
  ...over,
})
const card = (text: string) => screen.getByText(text).closest('li') as HTMLElement

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co')
  h.reports = []
  h.suspensions = []
  h.isError = false
  h.handle.mockClear()
  h.lift.mockClear()
  vi.mocked(toast.success).mockClear()
  vi.mocked(toast.error).mockClear()
})

describe('ReportQueueModal', () => {
  it('되어야 함: 대상별 카드에 종류·건수·작성자·사유(화면 언어)·사본 글·신고 내용, 사진은 이 프로젝트 주소만', () => {
    h.reports = [report({})]
    render(<ReportQueueModal onClose={() => {}} />)
    const c = card('문제의 글')
    expect(c).toHaveTextContent('게시글 신고')
    expect(c).toHaveTextContent('3건')
    expect(c).toHaveTextContent('bad_user')
    expect(c).toHaveTextContent('음란물, 스팸·광고')
    expect(c).toHaveTextContent('“음란 사진이에요”')
    const imgs = c.querySelectorAll('img')
    expect([...imgs].map((i) => i.getAttribute('src'))).toEqual([`${STORAGE}/post-images/bad/a.webp`])
  })

  it('되어야 함: 기각은 확인 없이 바로, 성공 안내', async () => {
    const r = report({})
    h.reports = [r]
    render(<ReportQueueModal onClose={() => {}} />)
    await userEvent.click(within(card('문제의 글')).getByRole('button', { name: '기각' }))
    expect(h.handle).toHaveBeenCalledWith({ report: r, action: 'dismiss' })
    expect(toast.success).toHaveBeenCalledWith('처리했어요')
  })

  it('되어야 함: 지우기·정지는 확인 창을 거쳐서 (영구 정지는 기간 없이)', async () => {
    const r = report({})
    h.reports = [r]
    render(<ReportQueueModal onClose={() => {}} />)
    await userEvent.click(within(card('문제의 글')).getByRole('button', { name: '영구 정지' }))
    expect(h.handle).not.toHaveBeenCalled()
    const dialog = screen.getByRole('dialog', { name: '영구 정지할까요?' })
    expect(dialog).toHaveTextContent('정지하면 이 내용도 지워져요.')
    await userEvent.click(within(dialog).getByRole('button', { name: '영구 정지' }))
    expect(h.handle).toHaveBeenCalledWith(expect.objectContaining({ report: r, action: 'suspend', days: undefined }))

    await userEvent.click(within(card('문제의 글')).getByRole('button', { name: '7일 정지' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: '7일 정지할까요?' })).getByRole('button', { name: '7일 정지' }))
    expect(h.handle).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'suspend', days: 7 }))
  })

  it('되어야 함: 사용자 신고 지우기는 사진·소개 / 닉네임 중 고른 것만 (안 고르면 못 누름)', async () => {
    const r = report({ target_type: 'user', target_id: 'u9', snapshot: { username: 'troll', bio: '나쁜 소개' } })
    h.reports = [r]
    render(<ReportQueueModal onClose={() => {}} />)
    const open = async () => {
      await userEvent.click(within(card('troll — 나쁜 소개')).getByRole('button', { name: '지우기' }))
      return screen.getByRole('dialog', { name: '지우기할까요?' })
    }
    const pick = async (dialog: HTMLElement, ...names: string[]) => {
      for (const name of names) await userEvent.click(within(dialog).getByRole('checkbox', { name }))
      await userEvent.click(within(dialog).getByRole('button', { name: '지우기' }))
    }
    const PHOTO = '프로필 사진·소개 지우기'
    const NAME = '닉네임을 기본 이름으로 바꾸기'

    let dialog = await open()
    expect(dialog).toHaveTextContent('고른 것만 지워지고 글은 그대로예요. 닉네임은 기본 이름(nomad_…)으로 바뀌고 본인이 바로 새로 고를 수 있어요.')
    expect(within(dialog).getByRole('checkbox', { name: PHOTO })).not.toBeChecked()
    expect(within(dialog).getByRole('checkbox', { name: NAME })).not.toBeChecked()
    expect(within(dialog).getByRole('button', { name: '지우기' })).toBeDisabled()
    await pick(dialog, NAME)
    expect(h.handle).toHaveBeenLastCalledWith(expect.objectContaining({ report: r, action: 'remove_name' }))

    dialog = await open() // 다시 열면 지난번 고른 것이 남지 않음
    expect(within(dialog).getByRole('checkbox', { name: NAME })).not.toBeChecked()
    await pick(dialog, PHOTO)
    expect(h.handle).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'remove' }))

    await pick(await open(), PHOTO, NAME)
    expect(h.handle).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'remove_all' }))

    dialog = await open() // 골랐다가 다시 끄면 못 누름
    await userEvent.click(within(dialog).getByRole('checkbox', { name: NAME }))
    await userEvent.click(within(dialog).getByRole('checkbox', { name: NAME }))
    expect(within(dialog).getByRole('button', { name: '지우기' })).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(h.handle).toHaveBeenCalledTimes(3)

  })

  it('되어야 함: 사용자 정지는 안 골라도 되고, 고르면 사진·소개 / 닉네임도 한 번에', async () => {
    const r = report({ target_type: 'user', target_id: 'u9', snapshot: { username: 'troll', bio: '나쁜 소개' } })
    h.reports = [r]
    render(<ReportQueueModal onClose={() => {}} />)
    const suspend = async (...names: string[]) => {
      await userEvent.click(within(card('troll — 나쁜 소개')).getByRole('button', { name: '30일 정지' }))
      const dialog = screen.getByRole('dialog', { name: '30일 정지할까요?' })
      expect(dialog).toHaveTextContent('프로필은 아래에서 고른 것만 지워지고, 글은 그대로예요.')
      expect(dialog).not.toHaveTextContent('정지하면 이 내용도 지워져요.')
      for (const box of within(dialog).getAllByRole('checkbox')) expect(box).not.toBeChecked() // 지난번 고른 것이 남지 않음
      for (const name of names) await userEvent.click(within(dialog).getByRole('checkbox', { name }))
      await userEvent.click(within(dialog).getByRole('button', { name: '30일 정지' }))
      return (h.handle.mock.lastCall![0] as { action: string; days: number })
    }
    const PHOTO = '프로필 사진·소개 지우기'
    const NAME = '닉네임을 기본 이름으로 바꾸기'
    expect(await suspend(PHOTO)).toMatchObject({ report: r, action: 'suspend_remove', days: 30 })
    expect(await suspend(NAME)).toMatchObject({ action: 'suspend_remove_name', days: 30 })
    expect(await suspend(PHOTO, NAME)).toMatchObject({ action: 'suspend_remove_all', days: 30 })
    expect(await suspend()).toMatchObject({ action: 'suspend', days: 30 })
  })

  it('되면 안 됨: 글 신고 지우기에는 고르기 칸이 없고 그대로 remove', async () => {
    const r = report({})
    h.reports = [r]
    render(<ReportQueueModal onClose={() => {}} />)
    await userEvent.click(within(card('문제의 글')).getByRole('button', { name: '지우기' }))
    const dialog = screen.getByRole('dialog', { name: '지우기할까요?' })
    expect(within(dialog).queryByRole('checkbox')).toBeNull()
    expect(dialog).not.toHaveTextContent('고른 것만')
    await userEvent.click(within(dialog).getByRole('button', { name: '지우기' }))
    expect(h.handle).toHaveBeenCalledWith(expect.objectContaining({ report: r, action: 'remove' }))
  })

  it('되면 안 됨: 작성자를 모르면(탈퇴) 정지 단추가 없다 (사용자 신고에도 지우기는 있음)', () => {
    h.reports = [
      report({ target_type: 'user', target_id: 'u9', snapshot: { username: 'troll', bio: '나쁜 소개' } }),
      report({ target_type: 'comment', target_id: 'c1', target_user_id: null as unknown as string, target_username: null as unknown as string, snapshot: { content: '주인 없는 댓글' } }),
    ]
    render(<ReportQueueModal onClose={() => {}} />)
    const user = card('troll — 나쁜 소개')
    expect(within(user).getByRole('button', { name: '지우기' })).toBeInTheDocument()
    expect(within(user).getByRole('button', { name: '30일 정지' })).toBeInTheDocument()
    const orphan = card('주인 없는 댓글')
    expect(orphan).toHaveTextContent('탈퇴한 사용자')
    expect(within(orphan).getByRole('button', { name: '지우기' })).toBeInTheDocument()
    expect(within(orphan).queryByRole('button', { name: /정지/ })).toBeNull()
  })

  it('되어야 함: 서버가 거절하면(이미 처리됨) 그 이유를 안내', async () => {
    h.reports = [report({})]
    h.handle.mockRejectedValueOnce({ code: 'P0002', message: 'no_open_reports' })
    render(<ReportQueueModal onClose={() => {}} />)
    await userEvent.click(within(card('문제의 글')).getByRole('button', { name: '기각' }))
    expect(toast.error).toHaveBeenCalledWith('처리하지 못했어요: 이미 처리된 신고예요')
  })

  it('되어야 함: 정지 중인 사용자 목록에서 풀기, 열린 신고가 없으면 빈 안내', async () => {
    h.suspensions = [{ user_id: 'u5', username: 'spammer', reason: 'spam', ends_at: null, created_at: '2026-12-30T00:00:00Z' }]
    render(<ReportQueueModal onClose={() => {}} />)
    expect(screen.getByText('열린 신고가 없어요')).toBeInTheDocument()
    const row = screen.getByText('spammer').closest('li') as HTMLElement
    expect(row).toHaveTextContent('스팸·광고 · 영구')
    await userEvent.click(within(row).getByRole('button', { name: '풀기' }))
    expect(h.lift).toHaveBeenCalledWith('u5')
    expect(toast.success).toHaveBeenCalledWith('정지를 풀었어요')
  })

  it('엣지: 목록을 못 읽으면 다시 시도 단추', () => {
    h.isError = true
    render(<ReportQueueModal onClose={() => {}} />)
    expect(screen.getByText('신고 목록을 불러오지 못했어요')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument()
  })
})
