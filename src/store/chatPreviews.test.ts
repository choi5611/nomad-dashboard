import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'

// 대화 목록 미리보기 (D-03): 로그인·다시 연결 때 서버 값, 실시간·보낸 결과로 갱신, 숨기기
const h = vi.hoisted(() => ({
  calls: [] as { fn: string; args?: unknown }[],
  previews: { data: [] as unknown, error: null as unknown },
  hide: { data: null as unknown, error: null as unknown },
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (fn: string, args?: unknown) => {
      h.calls.push({ fn, args })
      return fn === 'my_chat_previews' ? h.previews : fn === 'hide_chat' ? h.hide : { data: null, error: null }
    },
  },
}))

import { useStore, previewOf, type ChatPreview } from './useStore'
import { useAuth } from './useAuth'

const p = (msgId: string, at: string, content: string | null = msgId): ChatPreview => ({ msgId, at, content, deleted: false, senderId: 's' })
const previews = () => useStore.getState().chatPreviews

beforeEach(() => {
  h.calls = []
  h.previews = { data: [], error: null }
  h.hide = { data: null, error: null }
  useAuth.setState({ user: { id: 'me' } as User })
  useStore.setState({ chatPreviews: { dms: {}, rooms: {} } })
})

describe('fetchChatPreviews', () => {
  it('서버 값으로 바꿈 — 1:1은 상대 이름·사진까지, 방은 내용만', async () => {
    useStore.setState({ chatPreviews: { dms: { old: p('x', '2026-01-01T00:00:00Z') }, rooms: {} } })
    h.previews = { data: [
      { kind: 'dm', id: 'bob', msg_id: 'm1', last_at: '2026-12-28T01:00:00+00:00', content: 'hi', deleted: false, sender_id: 'bob', username: 'bob', avatar_url: null },
      { kind: 'room', id: 'g', msg_id: 'm2', last_at: '2026-12-28T02:00:00+00:00', content: null, deleted: true, sender_id: null, username: null, avatar_url: null },
    ], error: null }
    await useStore.getState().fetchChatPreviews('me')
    expect(previews()).toEqual({
      dms: { bob: { msgId: 'm1', at: '2026-12-28T01:00:00+00:00', content: 'hi', deleted: false, senderId: 'bob', username: 'bob', avatarUrl: null } },
      rooms: { g: { msgId: 'm2', at: '2026-12-28T02:00:00+00:00', content: null, deleted: true, senderId: null } },
    })
  })

  it('막혀야 함: 실패하거나 그 사이 계정이 바뀌면 그대로 둔다', async () => {
    const before = { dms: { old: p('x', '2026-01-01T00:00:00Z') }, rooms: {} }
    useStore.setState({ chatPreviews: before })
    h.previews = { data: null, error: { message: 'boom' } }
    await useStore.getState().fetchChatPreviews('me')
    expect(previews()).toEqual(before)

    h.previews = { data: [{ kind: 'dm', id: 'bob', msg_id: 'm1', last_at: '2026-12-28T01:00:00Z', content: 'hi', deleted: false, sender_id: 'bob', username: 'bob', avatar_url: null }], error: null }
    await useStore.getState().fetchChatPreviews('someone-else')
    expect(previews()).toEqual(before)
  })
})

describe('fetchChatPreviews는 받는 사이 들어온 것을 남긴다', () => {
  const row = (id: string, msg_id: string, last_at: string, content = msg_id) =>
    ({ kind: 'dm', id, msg_id, last_at, content, deleted: false, sender_id: id, username: id, avatar_url: null })

  it('더 새 메시지·같은 메시지의 지운 표시·받는 동안 처음 생긴 대화는 남기고, 이름은 서버 것으로 채움', async () => {
    const recent = new Date().toISOString()
    useStore.setState({ chatPreviews: { rooms: {}, dms: {
      bob: p('m9', '2026-12-28T02:00:00Z', '방금 보냄'),
      cat: { ...p('m2', '2026-12-28T01:00:00Z', null), deleted: true },
      dan: p('m3', recent, '새 대화'),
    } } })
    h.previews = { data: [row('bob', 'm1', '2026-12-28T01:00:00Z'), row('cat', 'm2', '2026-12-28T01:00:00Z', '원문')], error: null }
    await useStore.getState().fetchChatPreviews('me')
    expect(previews().dms.bob).toMatchObject({ msgId: 'm9', content: '방금 보냄', username: 'bob' })
    expect(previews().dms.cat).toMatchObject({ msgId: 'm2', content: null, deleted: true, username: 'cat' })
    expect(previews().dms.dan).toMatchObject({ msgId: 'm3', content: '새 대화' })
  })

  it('막혀야 함: 서버보다 옛 값·서버에 없는 옛 대화(숨김·차단)는 서버 값으로', async () => {
    useStore.setState({ chatPreviews: { rooms: {}, dms: {
      bob: p('m0', '2026-12-28T00:00:00Z', '옛 글'),
      gone: p('m5', '2026-12-27T00:00:00Z', '숨긴 대화'),
    } } })
    h.previews = { data: [row('bob', 'm1', '2026-12-28T01:00:00Z', '새 글')], error: null }
    await useStore.getState().fetchChatPreviews('me')
    expect(previews().dms.bob).toMatchObject({ msgId: 'm1', content: '새 글' })
    expect(previews().dms.gone).toBeUndefined()
  })
})

describe('setChatPreview', () => {
  it('새 메시지로 바꾸고 1:1 상대 이름·사진은 남긴다', () => {
    useStore.setState({ chatPreviews: { dms: { bob: { ...p('m1', '2026-12-28T01:00:00+00:00'), username: 'bob', avatarUrl: 'a.png' } }, rooms: {} } })
    useStore.getState().setChatPreview('dm', 'bob', p('m2', '2026-12-28T01:05:00.000Z', '새 글'))
    expect(previews().dms.bob).toMatchObject({ msgId: 'm2', content: '새 글', username: 'bob', avatarUrl: 'a.png' })
  })

  it('막혀야 함: 늦게 도착한 옛 메시지로 덮지 않음 (시각 표기가 달라도 시각으로 비교)', () => {
    useStore.setState({ chatPreviews: { dms: {}, rooms: { g: p('m2', '2026-12-28T01:05:00+00:00') } } })
    useStore.getState().setChatPreview('room', 'g', p('m1', '2026-12-28T01:04:59.999Z'))
    expect(previews().rooms.g.msgId).toBe('m2')
  })

  it('엣지: 같은 메시지면 시각이 조금 달라도 바꿈 (보낸 결과의 서버 시각)', () => {
    useStore.setState({ chatPreviews: { dms: {}, rooms: { g: p('m1', '2026-12-28T01:05:00.500Z', '보내는 중') } } })
    useStore.getState().setChatPreview('room', 'g', p('m1', '2026-12-28T01:05:00.100Z', '보냄'))
    expect(previews().rooms.g.content).toBe('보냄')
  })
})

describe('markPreviewDeleted · previewOf', () => {
  it('지운 메시지가 미리보기면 내용을 비우고 deleted, 다른 메시지면 그대로', () => {
    useStore.setState({ chatPreviews: { dms: { bob: p('m1', '2026-12-28T01:00:00Z') }, rooms: { g: p('m2', '2026-12-28T01:00:00Z') } } })
    const before = previews()
    useStore.getState().markPreviewDeleted('nope')
    expect(previews()).toBe(before)
    useStore.getState().markPreviewDeleted('m2')
    expect(previews().rooms.g).toMatchObject({ content: null, deleted: true })
    expect(previews().dms.bob.deleted).toBe(false)
  })

  it('previewOf: 지운 메시지는 내용 없이, 익명은 보낸 사람 없이', () => {
    expect(previewOf({ id: 'm', created_at: 't', content: '삭제된 메시지입니다', deleted_at: 't2', sender_id: 'a' })).toEqual({ msgId: 'm', at: 't', content: null, deleted: true, senderId: 'a' })
    expect(previewOf({ id: 'm', created_at: 't', content: 'x', sender_id: null })).toEqual({ msgId: 'm', at: 't', content: 'x', deleted: false, senderId: null })
  })
})

describe('hideChat', () => {
  it('서버에 숨기고 목록에서 뺌', async () => {
    useStore.setState({ chatPreviews: { dms: { ex: p('m1', '2026-12-28T01:00:00Z'), bob: p('m2', '2026-12-28T01:00:00Z') }, rooms: {} } })
    useStore.setState({ unreadState: { dms: { ex: 2, bob: 1 }, rooms: { g: 3 } } })
    expect(await useStore.getState().hideChat('ex')).toBe(true)
    expect(h.calls).toEqual([{ fn: 'hide_chat', args: { p_partner: 'ex' } }])
    expect(Object.keys(previews().dms)).toEqual(['bob'])
    // 숨긴 대화의 안 읽음도 지움 (배지에 남으면 지울 길이 없음), 다른 대화는 그대로
    expect(useStore.getState().unreadState).toEqual({ dms: { bob: 1 }, rooms: { g: 3 } })
  })

  it('막혀야 함: 실패하면 false, 목록은 그대로', async () => {
    useStore.setState({ chatPreviews: { dms: { ex: p('m1', '2026-12-28T01:00:00Z') }, rooms: {} } })
    useStore.setState({ unreadState: { dms: { ex: 2 }, rooms: {} } })
    h.hide = { data: null, error: { message: 'boom' } }
    expect(await useStore.getState().hideChat('ex')).toBe(false)
    expect(Object.keys(previews().dms)).toEqual(['ex'])
    expect(useStore.getState().unreadState.dms).toEqual({ ex: 2 })
  })
})
