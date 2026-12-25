import { render, renderHook, screen, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { useAuth } from '@/store/useAuth'
import { useReport, type ReportTargetType } from '@/hooks/useReport'
import ReportDialog, { ReportButton } from './ReportDialog'
import { useLocale } from '@/store/useLocale'

// from(table)의 호출 체인을 기록하고(.select를 부르면 남음), 응답은 h.respond()가 정한다
type Call = [string, unknown[]]
type Res = { data: null; error: unknown }
const h = vi.hoisted(() => ({
  log: [] as { table: string; calls: Call[] }[],
  respond: (): Promise<Res> => Promise.resolve({ data: null, error: null }),
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const entry = { table, calls: [] as Call[] }
      h.log.push(entry)
      const b: Record<string, unknown> = {}
      for (const m of ['insert', 'select', 'single', 'maybeSingle']) {
        b[m] = (...args: unknown[]) => {
          entry.calls.push([m, args])
          return b
        }
      }
      b.then = (ok: (v: Res) => unknown, fail: (e: unknown) => unknown) => h.respond().then(ok, fail)
      return b
    },
  },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const ME = { id: 'me' } as User

function renderDialog(targetType: ReportTargetType = 'post', targetId = 'p1') {
  const onClose = vi.fn()
  render(<ReportDialog targetType={targetType} targetId={targetId} onClose={onClose} />)
  return { onClose, dialog: screen.getByRole('dialog') }
}
const submit = () => screen.getByRole('button', { name: '신고하기' })
const detailBox = () => screen.getByRole('textbox', { name: '자세한 내용 (선택)' })
const inserted = () => h.log.map((e) => e.calls)

beforeEach(() => {
  vi.clearAllMocks()
  h.log = []
  h.respond = () => Promise.resolve({ data: null, error: null })
  useAuth.setState({ user: ME })
})

describe('ReportDialog 보내기 (D-46)', () => {
  it('되어야 함: 사유만 고르면 reports에 target_type·target_id·reason만 insert하고 .select는 부르지 않는다, 접수 토스트 후 닫힘', async () => {
    const { onClose, dialog } = renderDialog('city_message', 'm1')
    expect(dialog).toHaveAccessibleName('메시지 신고')
    expect(dialog).toHaveAccessibleDescription('상대에게는 알리지 않아요')
    await userEvent.click(screen.getByRole('radio', { name: '스팸·광고' }))
    await userEvent.click(submit())

    expect(h.log.map((e) => e.table)).toEqual(['reports'])
    expect(inserted()).toStrictEqual([[['insert', [{ target_type: 'city_message', target_id: 'm1', reason: 'spam' }]]]])
    expect(toast.success).toHaveBeenCalledWith('신고가 접수됐어요. 운영자가 확인할게요')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['스팸·광고', 'spam'],
    ['욕설·괴롭힘', 'abuse'],
    ['혐오 표현', 'hate'],
    ['음란물', 'sexual'],
    ['사칭', 'impersonation'],
    ['기타', 'other'],
  ])('사유 이름 → 서버 값: %s → %s', async (label, value) => {
    renderDialog('user', 'u1')
    await userEvent.click(screen.getByRole('radio', { name: label }))
    await userEvent.click(submit())
    expect(inserted()).toStrictEqual([[['insert', [{ target_type: 'user', target_id: 'u1', reason: value }]]]])
  })

  it('되어야 함: 자세한 내용은 앞뒤 공백을 빼고 detail로 보낸다', async () => {
    renderDialog('comment', 'c1')
    await userEvent.click(screen.getByRole('radio', { name: '기타' }))
    await userEvent.type(detailBox(), '  같은 광고를 계속 올려요  ')
    await userEvent.click(submit())
    expect(inserted()).toStrictEqual([[['insert', [{ target_type: 'comment', target_id: 'c1', reason: 'other', detail: '같은 광고를 계속 올려요' }]]]])
  })

  it('엣지: 자세한 내용이 비었거나 공백뿐이면 detail 칸 자체를 보내지 않는다', async () => {
    renderDialog('direct_message', 'd1')
    await userEvent.click(screen.getByRole('radio', { name: '사칭' }))
    await userEvent.type(detailBox(), '   ')
    await userEvent.click(submit())
    const payload = h.log[0].calls[0][1][0] as Record<string, unknown>
    expect(Object.keys(payload).sort()).toEqual(['reason', 'target_id', 'target_type'])
  })

  it('막혀야 함: 사유를 고르기 전에는 보낼 수 없다 (버튼 잠김, 폼 제출도 무시)', async () => {
    const { dialog } = renderDialog()
    expect(submit()).toBeDisabled()
    await userEvent.type(detailBox(), '사유 없이 내용만')
    fireEvent.submit(dialog.querySelector('form')!)
    expect(h.log).toEqual([])
    await userEvent.click(screen.getByRole('radio', { name: '음란물' }))
    expect(submit()).toBeEnabled()
  })

  it('막혀야 함: 자세한 내용은 500자를 넘게 넣을 수 없다 (붙여넣기 포함), 카운터 표시', async () => {
    renderDialog()
    expect(screen.getByText('0/500')).toBeInTheDocument()
    expect(detailBox()).toHaveAttribute('maxLength', '500')
    fireEvent.change(detailBox(), { target: { value: '가'.repeat(501) } }) // maxLength를 건너뛰는 붙여넣기처럼 한 번에
    expect(detailBox()).toHaveValue('가'.repeat(500))
    expect(screen.getByText('500/500')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('radio', { name: '기타' }))
    await userEvent.click(submit())
    expect((h.log[0].calls[0][1][0] as { detail: string }).detail).toHaveLength(500)
  })

  it('엣지: 보내는 중에는 버튼·입력이 잠기고 Esc로도 닫히지 않으며 두 번 보내지 않는다', async () => {
    let finish!: (v: Res) => void
    h.respond = () => new Promise((r) => { finish = r })
    const { onClose } = renderDialog()
    await userEvent.click(screen.getByRole('radio', { name: '스팸·광고' }))
    await userEvent.click(submit())

    expect(submit()).toBeDisabled()
    expect(screen.getByRole('button', { name: '취소' })).toBeDisabled()
    expect(screen.getByRole('radio', { name: '욕설·괴롭힘' })).toBeDisabled()
    expect(detailBox()).toBeDisabled()
    await userEvent.click(submit())
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    expect(h.log).toHaveLength(1)

    await act(async () => finish({ data: null, error: null }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('되어야 함: 취소하면 보내지 않고 닫는다', async () => {
    const { onClose } = renderDialog()
    await userEvent.click(screen.getByRole('radio', { name: '스팸·광고' }))
    await userEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(h.log).toEqual([])
  })
})

describe('ReportDialog 서버 오류 문구', () => {
  it.each([
    [{ code: 'P0001', message: 'rate_limited:reports' }, '신고는 하루 20번까지 할 수 있어요'],
    [{ code: 'P0001', message: 'rate_limited:new_account_reports' }, '새 계정은 가입 후 3일(이메일 가입은 7일) 동안 신고를 하루 5번까지 할 수 있어요'],
    [{ code: 'P0001', message: 'report_self' }, '자기 자신이나 내 글은 신고할 수 없어요'],
    // 서버가 report_self를 42501로 올려도 문구가 먼저
    [{ code: '42501', message: 'report_self' }, '자기 자신이나 내 글은 신고할 수 없어요'],
    [{ code: '42501', message: 'new row violates row-level security policy for table "reports"' }, '신고할 수 없는 대상이에요'],
    [{ message: 'Failed to fetch' }, '인터넷 연결을 확인해 주세요'],
  ])('막혀야 함: %o → 안내, 창은 그대로 두고 다시 보낼 수 있다', async (error, expected) => {
    h.respond = () => Promise.resolve({ data: null, error })
    const { onClose } = renderDialog()
    await userEvent.click(screen.getByRole('radio', { name: '스팸·광고' }))
    await userEvent.click(submit())

    expect(toast.error).toHaveBeenCalledWith(expected)
    expect(toast.success).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(submit()).toBeEnabled()
  })
})

describe('ReportDialog 이미 신고한 대상', () => {
  it('막혀야 함: 23505면 "이미 신고한 대상이에요"를 알리고 창을 닫는다 (더 보낼 게 없음)', async () => {
    h.respond = () => Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "reports_reporter_id_target_type_target_id_key"' } })
    const { onClose } = renderDialog()
    await userEvent.click(screen.getByRole('radio', { name: '스팸·광고' }))
    await userEvent.click(submit())

    expect(toast.error).toHaveBeenCalledWith('이미 신고한 대상이에요')
    expect(toast.success).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('ReportButton 로그인', () => {
  it('막혀야 함: 비로그인에게는 버튼이 없다', () => {
    useAuth.setState({ user: null })
    render(<ReportButton targetType="user" targetId="u1">신고하기</ReportButton>)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('엣지: 창이 열린 채 로그아웃되면 닫고 보내지 않으며, 다시 로그인해도 저절로 열리지 않는다', async () => {
    render(<ReportButton targetType="user" targetId="u1">신고하기</ReportButton>)
    await userEvent.click(screen.getByRole('button', { name: '신고하기' }))
    expect(screen.getByRole('dialog', { name: '사용자 신고' })).toBeInTheDocument()

    act(() => useAuth.setState({ user: null }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(toast.info).toHaveBeenCalledWith('로그아웃되어 창을 닫았어요')

    act(() => useAuth.setState({ user: ME }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(h.log).toEqual([])
  })

  it('막혀야 함: useReport는 로그인하지 않았으면 서버에 보내지 않는다', async () => {
    useAuth.setState({ user: null })
    const { result } = renderHook(() => useReport())
    await expect(result.current.report('post', 'p1', 'spam', '')).rejects.toThrow()
    expect(h.log).toEqual([])
  })
})

describe('ReportDialog 화면 언어 (D-56)', () => {
  afterEach(async () => {
    await act(() => useLocale.getState().setLocale('ko'))
  })

  it('되어야 함: 영어로 바꾸면 제목·사유 라벨이 영어, 보내는 값은 그대로', async () => {
    await act(() => useLocale.getState().setLocale('en'))
    const { dialog } = renderDialog('user', 'u2')
    expect(dialog).toHaveAccessibleName('Report user')
    await userEvent.click(screen.getByRole('radio', { name: 'Spam or ads' }))
    await userEvent.click(screen.getByRole('button', { name: 'Report' }))
    expect(inserted()[0]).toContainEqual(['insert', [{ target_type: 'user', target_id: 'u2', reason: 'spam' }]])
    expect(toast.success).toHaveBeenCalledWith("Report received. We'll review it")
  })
})
