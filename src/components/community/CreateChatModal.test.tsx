import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import type { ChatRoom } from '@/types/friend'
import { toast } from 'sonner'
import { useAuth } from '@/store/useAuth'
import CreateChatModal from './CreateChatModal'

// supabase.from() 호출마다 체인(메서드, 인자)을 기록한다
type Op = [string, ...unknown[]]
const h = vi.hoisted(() => ({
  queries: [] as { table: string; ops: [string, ...unknown[]][] }[],
  // 방 만들기(rpc create_chat_room)가 실패할 때의 오류 (없으면 성공)
  insertError: null as null | { code: string; message: string },
  rpcs: [] as [string, unknown][],
  // 있으면 서버 응답(만들기·수정)이 이 약속이 풀릴 때까지 늦게 온다 (요청 중 로그아웃 재현)
  gate: null as null | Promise<void>,
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const q = { table, ops: [] as Op[] }
      h.queries.push(q)
      const builder: Record<string, unknown> = {}
      for (const m of ['insert', 'update', 'select', 'eq']) {
        builder[m] = (...args: unknown[]) => {
          q.ops.push([m, ...args])
          return builder
        }
      }
      // insert(...).select().single() → 만든 행
      builder.single = async () =>
        h.insertError ? { data: null, error: h.insertError } : { data: { id: 'new-room', ...(q.ops[0][1] as object) }, error: null }
      // update(...).eq().select() → 바뀐 행 1개
      builder.then = (resolve: (v: unknown) => void) =>
        (h.gate ?? Promise.resolve()).then(() => resolve(h.insertError ? { data: null, error: h.insertError } : { data: [{ id: 'row' }], error: null }))
      return builder
    },
    rpc: async (fn: string, args: unknown) => {
      h.rpcs.push([fn, args])
      if (h.gate) await h.gate
      return h.insertError ? { data: null, error: h.insertError } : { data: 'new-room', error: null }
    },
  },
}))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const me = { id: 'me' } as User
const firstOp = (table: string, op: string) => h.queries.find((q) => q.table === table && q.ops[0][0] === op)

beforeEach(() => {
  useAuth.setState({ user: me })
})

function renderModal(initialData?: ChatRoom) {
  const onSuccess = vi.fn()
  const onClose = vi.fn()
  render(<CreateChatModal isOpen onClose={onClose} onSuccess={onSuccess} initialData={initialData} />)
  return { onSuccess, onClose, user: userEvent.setup() }
}

describe('CreateChatModal 만들기: 방과 내 멤버 행을 서버 함수 한 번으로 (익명 여부는 만들 때 고정)', () => {
  beforeEach(() => {
    h.queries = []
    h.rpcs = []
  })

  it('라운지(기본): create_chat_room 한 번, 방·멤버를 직접 insert하지 않는다 (끊겨도 멤버 0명 방이 안 남음)', async () => {
    const { user, onSuccess } = renderModal()
    await user.type(screen.getByPlaceholderText(/서울노마드/), 'Lounge')
    await user.click(screen.getByRole('button', { name: '만들기' }))

    expect(h.rpcs).toEqual([['create_chat_room', { p_name: 'Lounge', p_description: null, p_tags: [], p_is_lounge: true }]])
    expect(h.queries).toEqual([])
    expect(onSuccess).toHaveBeenCalledWith('new-room', 'Lounge', true)
  })

  it('비공개 그룹(토글 끔): p_is_lounge=false (실명 그룹)', async () => {
    const { user, onSuccess } = renderModal()
    await user.type(screen.getByPlaceholderText(/서울노마드/), 'Crew')
    await user.click(screen.getByRole('switch', { name: '공개 라운지' }))
    await user.click(screen.getByRole('button', { name: '만들기' }))

    expect(h.rpcs).toEqual([['create_chat_room', expect.objectContaining({ p_name: 'Crew', p_is_lounge: false })]])
    expect(onSuccess).toHaveBeenCalledWith('new-room', 'Crew', false)
  })

  it('엣지: 이름·설명 앞뒤 공백은 빼고, 태그는 쉼표·공백으로 나누고 # 제거', async () => {
    const { user } = renderModal()
    await user.type(screen.getByPlaceholderText(/서울노마드/), '  Lounge  ')
    await user.type(screen.getByPlaceholderText(/어떤 이야기/), '  Desc  ')
    await user.type(screen.getByPlaceholderText(/공백이나 쉼표/), '#dev, travel  #서울')
    await user.click(screen.getByRole('button', { name: '만들기' }))

    expect(h.rpcs[0][1]).toEqual({ p_name: 'Lounge', p_description: 'Desc', p_tags: ['dev', 'travel', '서울'], p_is_lounge: true })
  })
})

describe('CreateChatModal 만들기 실패 문구', () => {
  beforeEach(() => {
    h.queries = []
    vi.mocked(toast.error).mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    h.insertError = null
    vi.mocked(console.error).mockRestore()
  })

  it.each([
    [{ code: 'P0001', message: 'rate_limited:lounges' }, '생성 실패: 라운지는 하루에 5개까지 만들 수 있어요. 내일 다시 만들어 주세요'],
    [{ code: 'P0001', message: 'rate_limited:group_rooms' }, '생성 실패: 그룹은 하루에 20개까지 만들 수 있어요. 내일 다시 만들어 주세요'],
    [{ code: 'P0001', message: 'rate_limited:new_account_lounges' }, '생성 실패: 새 계정은 가입 후 3일(이메일 가입은 7일) 동안 라운지를 하루 1개까지 만들 수 있어요'],
    [{ code: '23514', message: 'new row for relation "chat_rooms" violates check constraint "rooms_len"' }, '생성 실패: 방 이름은 50자, 설명은 300자까지 쓸 수 있어요'],
  ])('원문(rate_limited:lounges 등) 대신 안내, 따로 멤버를 넣지 않는다: %o', async (err, expected) => {
    h.insertError = err
    const { user, onSuccess } = renderModal()
    await user.type(screen.getByPlaceholderText(/서울노마드/), 'Lounge')
    await user.click(screen.getByRole('button', { name: '만들기' }))

    expect(toast.error).toHaveBeenCalledWith(expected)
    expect(h.queries).toEqual([])
    expect(onSuccess).not.toHaveBeenCalled()
  })
})

describe('CreateChatModal 편집: 익명 여부는 못 바꾸고 라운지만 목록 노출을 바꾼다', () => {
  beforeEach(() => {
    h.queries = []
  })

  const group: ChatRoom = { id: 'g1', name: 'Crew', created_by: 'me', is_open: false, is_anonymous: false, tags: [] }
  const lounge: ChatRoom = { id: 'l1', name: 'Lounge', created_by: 'me', is_open: true, is_anonymous: true, tags: [] }

  async function editFields(user: ReturnType<typeof userEvent.setup>) {
    const name = screen.getByPlaceholderText(/서울노마드/)
    await user.clear(name)
    await user.type(name, 'New Name')
    await user.type(screen.getByPlaceholderText(/어떤 이야기/), 'Desc')
    await user.type(screen.getByPlaceholderText(/공백이나 쉼표/), '#dev, travel')
  }

  it('실명 그룹에는 공개/비공개 토글이 없다', () => {
    renderModal(group)
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })

  it('실명 그룹 저장: UPDATE에 is_open이 없고 name·description·tags만', async () => {
    const { user } = renderModal(group)
    await editFields(user)
    await user.click(screen.getByRole('button', { name: /저장/ }))

    const update = firstOp('chat_rooms', 'update')
    expect(update?.ops[0][1]).toEqual({ name: 'New Name', description: 'Desc', tags: ['dev', 'travel'] })
    expect(update?.ops).toContainEqual(['eq', 'id', 'g1'])
  })

  it('라운지: "목록에 보이기" 토글을 끄면 숨긴 라운지로, UPDATE에 is_open=false와 name·description·tags (익명 여부는 안 보냄)', async () => {
    const { user } = renderModal(lounge)
    const toggle = screen.getByRole('switch', { name: '라운지 목록에 보이기' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')

    await editFields(user)
    await user.click(toggle)
    expect(screen.getByText('숨긴 라운지')).toBeInTheDocument()
    expect(screen.queryByText('비공개 그룹')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /저장/ }))

    expect(firstOp('chat_rooms', 'update')?.ops[0][1]).toEqual({
      name: 'New Name',
      description: 'Desc',
      tags: ['dev', 'travel'],
      is_open: false,
    })
  })

  it('엣지: 숨긴 라운지(is_open=false)는 토글이 꺼진 채로 열리고, 켜면 is_open=true', async () => {
    const { user } = renderModal({ ...lounge, is_open: false })
    const toggle = screen.getByRole('switch', { name: '라운지 목록에 보이기' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')

    await user.click(toggle)
    await user.click(screen.getByRole('button', { name: /저장/ }))
    expect(firstOp('chat_rooms', 'update')?.ops[0][1]).toEqual({ name: 'Lounge', description: null, tags: [], is_open: true })
  })
})

describe('CreateChatModal 편집: 방장의 나에게만 보이는 이름(custom_name)은 건드리지 않는다', () => {
  beforeEach(() => {
    h.queries = []
  })

  const group: ChatRoom = { id: 'g1', name: 'Crew', created_by: 'me', is_open: false, is_anonymous: false, tags: [], custom_name: '우리 팀' }

  it('저장하면 chat_rooms만 UPDATE하고 room_members는 UPDATE하지 않는다', async () => {
    const { user, onSuccess } = renderModal(group)
    const name = screen.getByPlaceholderText(/서울노마드/)
    await user.clear(name)
    await user.type(name, 'New Name')
    await user.click(screen.getByRole('button', { name: /저장/ }))

    expect(firstOp('chat_rooms', 'update')?.ops[0][1]).toEqual({ name: 'New Name', description: null, tags: [] })
    expect(h.queries.filter((q) => q.table === 'room_members')).toEqual([])
    expect(onSuccess).toHaveBeenCalledWith('g1', 'New Name', false)
  })

  it('엣지: 이름을 안 바꾸고 저장해도 room_members는 건드리지 않는다', async () => {
    const { user } = renderModal({ ...group, custom_name: null })
    await user.click(screen.getByRole('button', { name: /저장/ }))
    expect(firstOp('chat_rooms', 'update')).toBeDefined()
    expect(h.queries.filter((q) => q.table === 'room_members')).toEqual([])
  })

  it('만들기 경로는 서버 함수만: room_members를 직접 건드리지 않고 custom_name도 보내지 않는다', async () => {
    h.rpcs = []
    const { user } = renderModal()
    await user.type(screen.getByPlaceholderText(/서울노마드/), 'Lounge')
    await user.click(screen.getByRole('button', { name: '만들기' }))
    expect(h.queries.filter((q) => q.table === 'room_members')).toEqual([])
    expect(h.rpcs[0][1]).not.toHaveProperty('custom_name')
  })
})

describe('CreateChatModal dialog (A11Y-01)', () => {
  it('만들기 창은 이름 칸에 바로 포커스, 수정 창은 창에 포커스 (각각 이름이 붙은 dialog)', () => {
    const { unmount } = render(<CreateChatModal isOpen onClose={vi.fn()} onSuccess={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: '채팅방 만들기' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/서울노마드/)).toHaveFocus()
    unmount()

    const room: ChatRoom = { id: 'g1', name: 'Team', is_open: false, is_anonymous: false, description: null, tags: [] }
    render(<CreateChatModal isOpen onClose={vi.fn()} onSuccess={vi.fn()} initialData={room} />)
    expect(screen.getByRole('dialog', { name: '방 정보 수정' })).toHaveFocus()
  })
})

describe('CreateChatModal 공개 토글은 스위치 (A11Y-09)', () => {
  beforeEach(() => {
    h.queries = []
    h.rpcs = []
  })

  it('누르거나 Space·Enter를 누를 때마다 aria-checked가 바뀌고 Tab으로 갈 수 있다', async () => {
    const { user } = renderModal()
    const toggle = screen.getByRole('switch', { name: '공개 라운지' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    toggle.focus()
    await user.keyboard(' ')
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    await user.keyboard('{Enter}')
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    // 스위치를 눌러도 폼이 제출되지 않는다 (type=button)
    expect(h.rpcs).toEqual([])
  })
})

describe('CreateChatModal 입력칸 이름 (label 연결)', () => {
  it('방 이름·설명·태그 칸을 라벨 글자로 찾을 수 있다 (스크린리더가 칸 이름을 읽음)', () => {
    renderModal()
    expect(screen.getByLabelText('방 이름')).toBe(screen.getByPlaceholderText(/서울노마드/))
    expect(screen.getByLabelText('설명')).toBe(screen.getByPlaceholderText(/어떤 이야기/))
    expect(screen.getByLabelText('검색 태그')).toBe(screen.getByPlaceholderText(/공백이나 쉼표/))
  })

  it('엣지: 창이 두 개 그려져도 라벨이 각자 자기 칸을 가리킨다 (id가 겹치지 않음)', () => {
    renderModal()
    renderModal({ id: 'g1', name: 'Crew', is_open: false, is_anonymous: false, tags: [] })
    const names = screen.getAllByLabelText('방 이름') as HTMLInputElement[]
    expect(names).toHaveLength(2)
    expect(names[0]).not.toBe(names[1])
    expect(names.map((n) => n.value)).toEqual(['', 'Crew'])
  })
})

describe('CreateChatModal 창이 열린 채 로그아웃 (다른 탭·세션 만료 포함)', () => {
  let release!: () => void
  beforeEach(() => {
    h.queries = []
    h.rpcs = []
    h.gate = null
    h.insertError = null
    vi.mocked(toast.info).mockClear()
    vi.mocked(toast.success).mockClear()
    vi.mocked(toast.error).mockClear()
  })
  afterEach(() => {
    h.gate = null
    h.insertError = null
  })
  const holdResponse = () => {
    h.gate = new Promise((r) => { release = r })
  }

  it('로그아웃되면 창을 닫고 이유를 알린다', () => {
    const { onClose } = renderModal()
    act(() => useAuth.setState({ user: null, session: null }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(toast.info).toHaveBeenCalledWith('로그아웃되어 창을 닫았어요')
  })

  it('막혀야 함: 로그인이 유지되면(토큰 갱신 등 다른 상태 변화) 닫지 않는다', () => {
    const { onClose } = renderModal()
    act(() => useAuth.setState({ user: me, profile: null }))
    expect(onClose).not.toHaveBeenCalled()
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('막혀야 함: 닫혀 있는 창은 로그아웃돼도 아무것도 하지 않는다', () => {
    const onClose = vi.fn()
    render(<CreateChatModal isOpen={false} onClose={onClose} onSuccess={vi.fn()} />)
    act(() => useAuth.setState({ user: null }))
    expect(onClose).not.toHaveBeenCalled()
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('엣지: 만들기 요청 중 로그아웃 → 창을 닫고, 뒤늦게 성공 응답이 와도 그 방으로 이동·성공 알림을 하지 않는다', async () => {
    holdResponse()
    const { user, onSuccess, onClose } = renderModal()
    await user.type(screen.getByPlaceholderText(/서울노마드/), 'Lounge')
    await user.click(screen.getByRole('button', { name: '만들기' }))
    expect(h.rpcs).toHaveLength(1)

    act(() => useAuth.setState({ user: null }))
    expect(onClose).toHaveBeenCalledTimes(1)
    await act(async () => release())

    expect(onSuccess).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('엣지: 만들기 요청 중 로그아웃 → 실패 응답이 와도 "생성 실패" 알림을 덧붙이지 않는다', async () => {
    holdResponse()
    h.insertError = { code: '42501', message: 'permission denied' }
    const { user, onSuccess } = renderModal()
    await user.type(screen.getByPlaceholderText(/서울노마드/), 'Lounge')
    await user.click(screen.getByRole('button', { name: '만들기' }))
    act(() => useAuth.setState({ user: null }))
    await act(async () => release())

    expect(toast.error).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    expect(toast.info).toHaveBeenCalledTimes(1)
  })

  it('엣지: 수정 요청 중 다른 계정으로 바뀌면 결과를 버린다 (앞사람 기준 성공 처리·알림 없음)', async () => {
    holdResponse()
    const { user, onSuccess } = renderModal({ id: 'g1', name: 'Crew', is_open: false, is_anonymous: false, tags: [] })
    await user.click(screen.getByRole('button', { name: /저장/ }))
    act(() => useAuth.setState({ user: { id: 'other' } as User }))
    await act(async () => release())

    expect(onSuccess).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('회귀: 로그인이 그대로면 요청이 늦게 끝나도 평소처럼 성공 처리', async () => {
    holdResponse()
    const { user, onSuccess, onClose } = renderModal()
    await user.type(screen.getByPlaceholderText(/서울노마드/), 'Lounge')
    await user.click(screen.getByRole('button', { name: '만들기' }))
    await act(async () => release())

    expect(onSuccess).toHaveBeenCalledWith('new-room', 'Lounge', true)
    expect(toast.success).toHaveBeenCalledWith('채팅방을 만들었어요')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('CreateChatModal 글자 수 한도 (D-10)', () => {
  it('방 이름은 20자(DB 50자, 목록에서 잘리지 않게), 설명은 DB와 같은 300자까지', () => {
    renderModal()
    expect(screen.getByPlaceholderText(/서울노마드/)).toHaveAttribute('maxLength', '20')
    expect(screen.getByLabelText('설명')).toHaveAttribute('maxLength', '300')
    // 안내 문구에 옛 한도(10자·100자)를 적지 않음 — 한도는 글자 수 표시가 보여 줌
    expect(screen.getByPlaceholderText('예: 서울노마드')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('어떤 이야기를 나누는 곳인가요?')).toBeInTheDocument()
  })
})
