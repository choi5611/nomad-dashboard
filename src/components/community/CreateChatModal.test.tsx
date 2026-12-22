import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import type { ChatRoom } from '@/types/friend'
import { toast } from 'sonner'
import CreateChatModal from './CreateChatModal'

// supabase.from() 호출마다 체인(메서드, 인자)을 기록한다
type Op = [string, ...unknown[]]
const h = vi.hoisted(() => ({
  queries: [] as { table: string; ops: [string, ...unknown[]][] }[],
  // 방 만들기(rpc create_chat_room)가 실패할 때의 오류 (없으면 성공)
  insertError: null as null | { code: string; message: string },
  rpcs: [] as [string, unknown][],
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
      builder.then = (resolve: (v: unknown) => void) => resolve({ data: [{ id: 'row' }], error: null })
      return builder
    },
    rpc: async (fn: string, args: unknown) => {
      h.rpcs.push([fn, args])
      return h.insertError ? { data: null, error: h.insertError } : { data: 'new-room', error: null }
    },
  },
}))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const me = { id: 'me' } as User
const firstOp = (table: string, op: string) => h.queries.find((q) => q.table === table && q.ops[0][0] === op)

function renderModal(initialData?: ChatRoom) {
  const onSuccess = vi.fn()
  render(<CreateChatModal isOpen onClose={vi.fn()} user={me} onSuccess={onSuccess} initialData={initialData} />)
  return { onSuccess, user: userEvent.setup() }
}

describe('CreateChatModal 만들기: 방과 내 멤버 행을 서버 함수 한 번으로 (익명 여부는 만들 때 고정)', () => {
  beforeEach(() => {
    h.queries = []
    h.rpcs = []
  })

  it('라운지(기본): create_chat_room 한 번, 방·멤버를 직접 insert하지 않는다 (끊겨도 멤버 0명 방이 안 남음)', async () => {
    const { user, onSuccess } = renderModal()
    await user.type(screen.getByPlaceholderText(/서울노마드/), 'Lounge')
    await user.click(screen.getByRole('button', { name: 'Initialize' }))

    expect(h.rpcs).toEqual([['create_chat_room', { p_name: 'Lounge', p_description: null, p_tags: [], p_is_lounge: true }]])
    expect(h.queries).toEqual([])
    expect(onSuccess).toHaveBeenCalledWith('new-room', 'Lounge', true)
  })

  it('비공개 그룹(토글 끔): p_is_lounge=false (실명 그룹)', async () => {
    const { user, onSuccess } = renderModal()
    await user.type(screen.getByPlaceholderText(/서울노마드/), 'Crew')
    await user.click(screen.getByRole('switch', { name: 'Public Lounge' }))
    await user.click(screen.getByRole('button', { name: 'Initialize' }))

    expect(h.rpcs).toEqual([['create_chat_room', expect.objectContaining({ p_name: 'Crew', p_is_lounge: false })]])
    expect(onSuccess).toHaveBeenCalledWith('new-room', 'Crew', false)
  })

  it('엣지: 이름·설명 앞뒤 공백은 빼고, 태그는 쉼표·공백으로 나누고 # 제거', async () => {
    const { user } = renderModal()
    await user.type(screen.getByPlaceholderText(/서울노마드/), '  Lounge  ')
    await user.type(screen.getByPlaceholderText(/어떤 이야기/), '  Desc  ')
    await user.type(screen.getByPlaceholderText(/공백이나 쉼표/), '#dev, travel  #서울')
    await user.click(screen.getByRole('button', { name: 'Initialize' }))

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
    [{ code: 'P0001', message: 'rate_limited:chat_rooms' }, '생성 실패: 방은 하루에 5개까지 만들 수 있어요. 내일 다시 만들어 주세요'],
    [{ code: '23514', message: 'new row for relation "chat_rooms" violates check constraint "rooms_len"' }, '생성 실패: 방 이름은 50자, 설명은 300자까지 쓸 수 있어요'],
  ])('원문(rate_limited:chat_rooms 등) 대신 안내, 따로 멤버를 넣지 않는다: %o', async (err, expected) => {
    h.insertError = err
    const { user, onSuccess } = renderModal()
    await user.type(screen.getByPlaceholderText(/서울노마드/), 'Lounge')
    await user.click(screen.getByRole('button', { name: 'Initialize' }))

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
    await user.click(screen.getByRole('button', { name: /Save Changes/ }))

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
    expect(screen.getByText('Hidden Lounge')).toBeInTheDocument()
    expect(screen.queryByText('Private Group')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Save Changes/ }))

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
    await user.click(screen.getByRole('button', { name: /Save Changes/ }))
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
    await user.click(screen.getByRole('button', { name: /Save Changes/ }))

    expect(firstOp('chat_rooms', 'update')?.ops[0][1]).toEqual({ name: 'New Name', description: null, tags: [] })
    expect(h.queries.filter((q) => q.table === 'room_members')).toEqual([])
    expect(onSuccess).toHaveBeenCalledWith('g1', 'New Name', false)
  })

  it('엣지: 이름을 안 바꾸고 저장해도 room_members는 건드리지 않는다', async () => {
    const { user } = renderModal({ ...group, custom_name: null })
    await user.click(screen.getByRole('button', { name: /Save Changes/ }))
    expect(firstOp('chat_rooms', 'update')).toBeDefined()
    expect(h.queries.filter((q) => q.table === 'room_members')).toEqual([])
  })

  it('만들기 경로는 서버 함수만: room_members를 직접 건드리지 않고 custom_name도 보내지 않는다', async () => {
    h.rpcs = []
    const { user } = renderModal()
    await user.type(screen.getByPlaceholderText(/서울노마드/), 'Lounge')
    await user.click(screen.getByRole('button', { name: 'Initialize' }))
    expect(h.queries.filter((q) => q.table === 'room_members')).toEqual([])
    expect(h.rpcs[0][1]).not.toHaveProperty('custom_name')
  })
})

describe('CreateChatModal dialog (A11Y-01)', () => {
  it('만들기 창은 이름 칸에 바로 포커스, 수정 창은 창에 포커스 (각각 이름이 붙은 dialog)', () => {
    const { unmount } = render(<CreateChatModal isOpen onClose={vi.fn()} user={me} onSuccess={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: 'Create Channel' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/서울노마드/)).toHaveFocus()
    unmount()

    const room: ChatRoom = { id: 'g1', name: 'Team', is_open: false, is_anonymous: false, description: null, tags: [] }
    render(<CreateChatModal isOpen onClose={vi.fn()} user={me} onSuccess={vi.fn()} initialData={room} />)
    expect(screen.getByRole('dialog', { name: 'Update Channel' })).toHaveFocus()
  })
})

describe('CreateChatModal 공개 토글은 스위치 (A11Y-09)', () => {
  beforeEach(() => {
    h.queries = []
    h.rpcs = []
  })

  it('누르거나 Space·Enter를 누를 때마다 aria-checked가 바뀌고 Tab으로 갈 수 있다', async () => {
    const { user } = renderModal()
    const toggle = screen.getByRole('switch', { name: 'Public Lounge' })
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
