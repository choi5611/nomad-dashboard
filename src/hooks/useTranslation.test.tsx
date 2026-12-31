import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Chrome 내장 번역(Translator)·언어 감지(LanguageDetector) 가짜. 모듈의 번역기 재사용 칸은 테스트마다 새로 (resetModules)
type Detected = { detectedLanguage: string; confidence: number }[]
let detected: Detected
let detect: ReturnType<typeof vi.fn<(text: string) => Promise<Detected>>>
let detectorAvailability: ReturnType<typeof vi.fn<() => Promise<string>>>
let detectorCreate: ReturnType<typeof vi.fn>
let pairAvailability: ReturnType<typeof vi.fn<(o: { sourceLanguage: string; targetLanguage: string }) => Promise<string>>>
let translate: ReturnType<typeof vi.fn<(text: string) => Promise<string>>>
let translatorCreate: ReturnType<typeof vi.fn>

function stubApis() {
  detected = [{ detectedLanguage: 'ja', confidence: 0.98 }]
  detect = vi.fn(async () => detected)
  detectorAvailability = vi.fn(async () => 'available')
  detectorCreate = vi.fn(async () => ({ detect }))
  pairAvailability = vi.fn(async () => 'downloadable')
  translate = vi.fn(async (text: string) => `번역: ${text}`)
  translatorCreate = vi.fn(async () => ({ translate }))
  vi.stubGlobal('LanguageDetector', { availability: detectorAvailability, create: detectorCreate })
  vi.stubGlobal('Translator', { availability: pairAvailability, create: translatorCreate })
}

async function load() {
  const { default: MessageText } = await import('@/components/community/MessageText')
  const { default: PostContent } = await import('@/components/community/PostContent')
  const { default: CommentItem } = await import('@/components/community/CommentItem')
  const { useLocale } = await import('@/store/useLocale')
  return { MessageText, PostContent, CommentItem, useLocale }
}

// 감지·가능 여부 확인(비동기)이 다 끝날 때까지
const settle = () => act(() => new Promise((r) => setTimeout(r, 0)))

beforeEach(() => {
  vi.resetModules()
  stubApis()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('번역 보기 버튼 (Chrome 내장 번역)', () => {
  it('막혀야 함: 번역 API가 없는 브라우저면 버튼이 없음 (둘 중 하나만 있어도)', async () => {
    const { MessageText } = await load()
    vi.unstubAllGlobals()
    const { unmount } = render(<MessageText text="こんにちは、元気ですか" />)
    await settle()
    expect(screen.queryByRole('button')).toBeNull()
    unmount()

    vi.stubGlobal('LanguageDetector', { availability: detectorAvailability, create: detectorCreate })
    render(<MessageText text="こんにちは、元気ですか" />)
    await settle()
    expect(screen.queryByRole('button')).toBeNull()
    expect(detect).not.toHaveBeenCalled()
  })

  it('막혀야 함: 이미 화면 언어(한국어)로 쓴 글이면 버튼이 없음', async () => {
    const { MessageText } = await load()
    detected = [{ detectedLanguage: 'ko', confidence: 0.99 }]
    render(<MessageText text="오늘 서울 날씨 좋네요" />)
    await waitFor(() => expect(detect).toHaveBeenCalledWith('오늘 서울 날씨 좋네요'))
    await settle()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('막혀야 함: 감지 확신이 낮거나(짧은 글·이모지) 모르는 언어(und)면 버튼이 없음', async () => {
    const { MessageText } = await load()
    detected = [{ detectedLanguage: 'ja', confidence: 0.4 }]
    const { unmount } = render(<MessageText text="ok" />)
    await waitFor(() => expect(detect).toHaveBeenCalled())
    await settle()
    expect(screen.queryByRole('button')).toBeNull()
    unmount()

    detected = [{ detectedLanguage: 'und', confidence: 0.99 }]
    render(<MessageText text="🙂🙂🙂" />)
    await waitFor(() => expect(detect).toHaveBeenCalledTimes(2))
    await settle()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it("막혀야 함: 그 언어 쌍을 번역할 수 없으면('unavailable') 버튼이 없음", async () => {
    const { MessageText } = await load()
    pairAvailability.mockResolvedValue('unavailable')
    render(<MessageText text="こんにちは、元気ですか" />)
    await waitFor(() => expect(pairAvailability).toHaveBeenCalledWith({ sourceLanguage: 'ja', targetLanguage: 'ko' }))
    await settle()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('되어야 함: 누르면 "번역 중…" 뒤 번역 글, 다시 누르면 원문 (번역은 한 번만, 글자로만 그림)', async () => {
    const { MessageText } = await load()
    let finish!: (s: string) => void
    translate.mockImplementationOnce(() => new Promise((r) => { finish = r }))
    render(<MessageText text="<b>こんにちは</b>" />)
    const button = await screen.findByRole('button', { name: '번역 보기' })
    // 내려받기는 누른 뒤에만 (사용자 동작이 있어야 Chrome이 모델을 받음)
    expect(translatorCreate).not.toHaveBeenCalled()

    fireEvent.click(button)
    expect(await screen.findByRole('button', { name: '번역 중…' })).toBeDisabled()
    expect(screen.getByText('<b>こんにちは</b>')).toBeInTheDocument() // 기다리는 동안 원문
    await waitFor(() => expect(translate).toHaveBeenCalled())
    await act(async () => finish('<b>안녕하세요</b>'))

    // HTML로 해석하지 않고 글자 그대로
    expect(screen.getByText('<b>안녕하세요</b>')).toBeInTheDocument()
    expect(document.querySelector('b')).toBeNull()
    expect(screen.queryByText('<b>こんにちは</b>')).toBeNull()
    expect(translatorCreate).toHaveBeenCalledWith({ sourceLanguage: 'ja', targetLanguage: 'ko' })

    fireEvent.click(screen.getByRole('button', { name: '원문 보기' }))
    expect(screen.getByText('<b>こんにちは</b>')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '번역 보기' }))
    expect(screen.getByText('<b>안녕하세요</b>')).toBeInTheDocument()
    expect(translate).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 번역기 만들기 실패 → 원문 그대로 + 짧은 안내, 다시 누르면 새로 시도', async () => {
    const { MessageText } = await load()
    translatorCreate.mockRejectedValueOnce(new DOMException('no gesture', 'NotAllowedError'))
    render(<MessageText text="こんにちは、元気ですか" />)
    fireEvent.click(await screen.findByRole('button', { name: '번역 보기' }))
    expect(await screen.findByText('번역하지 못했어요')).toBeInTheDocument()
    expect(screen.getByText('こんにちは、元気ですか')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '번역 보기' })).toBeEnabled()

    // 실패한 번역기를 재사용하지 않음
    fireEvent.click(screen.getByRole('button', { name: '번역 보기' }))
    expect(await screen.findByText('번역: こんにちは、元気ですか')).toBeInTheDocument()
    expect(screen.queryByText('번역하지 못했어요')).toBeNull()
    expect(translatorCreate).toHaveBeenCalledTimes(2)
  })

  it('막혀야 함: 번역(translate) 실패 → 원문 그대로 + 짧은 안내', async () => {
    const { MessageText } = await load()
    translate.mockRejectedValueOnce(new DOMException('too long', 'QuotaExceededError'))
    render(<MessageText text="こんにちは、元気ですか" />)
    fireEvent.click(await screen.findByRole('button', { name: '번역 보기' }))
    expect(await screen.findByText('번역하지 못했어요')).toBeInTheDocument()
    expect(screen.getByText('こんにちは、元気ですか')).toBeInTheDocument()
  })

  it('되어야 함: 같은 언어 쌍의 번역기는 한 번만 만들어 여러 글이 같이 씀', async () => {
    const { MessageText } = await load()
    render(<><MessageText text="こんにちは" /><MessageText text="ありがとう" /></>)
    await waitFor(() => expect(screen.getAllByRole('button', { name: '번역 보기' })).toHaveLength(2))
    fireEvent.click(screen.getAllByRole('button', { name: '번역 보기' })[0])
    expect(await screen.findByText('번역: こんにちは')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '번역 보기' }))
    expect(await screen.findByText('번역: ありがとう')).toBeInTheDocument()
    expect(translatorCreate).toHaveBeenCalledTimes(1)
    expect(detectorCreate).toHaveBeenCalledTimes(1)
  })

  it('되어야 함: 영어 화면이면 영어로 번역하고 버튼도 영어, 영어 글은 버튼 없음', async () => {
    const { MessageText, useLocale } = await load()
    const en = (await import('@/i18n/en')).default
    useLocale.setState({ locale: 'en', dict: en })
    detected = [{ detectedLanguage: 'ko', confidence: 0.99 }]
    const { unmount } = render(<MessageText text="오늘 서울 날씨 좋네요" />)
    fireEvent.click(await screen.findByRole('button', { name: 'See translation' }))
    expect(await screen.findByText('번역: 오늘 서울 날씨 좋네요')).toBeInTheDocument()
    expect(translatorCreate).toHaveBeenCalledWith({ sourceLanguage: 'ko', targetLanguage: 'en' })
    expect(screen.getByRole('button', { name: 'See original' })).toBeInTheDocument()
    unmount()

    detected = [{ detectedLanguage: 'en', confidence: 0.99 }]
    render(<MessageText text="Nice weather in Seoul today" />)
    await waitFor(() => expect(detect).toHaveBeenCalledTimes(2))
    await settle()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each(['downloadable', 'downloading', 'unavailable'])(
    '막혀야 함: 감지 모델이 기기에 없으면(%s) 글에 버튼이 없고 감지 모델을 받지도 감지하지도 않음 (실제 Chrome 159 새 프로필은 unavailable)',
    async (availability) => {
      const { MessageText } = await load()
      detectorAvailability.mockResolvedValue(availability)
      detected = [{ detectedLanguage: 'ko', confidence: 0.99 }] // 화면 언어와 같은 글에도 버튼이 붙던 회귀
      render(<><MessageText text="こんにちは、元気ですか" /><MessageText text="오늘 서울 날씨 좋네요" /></>)
      await waitFor(() => expect(detectorAvailability).toHaveBeenCalledTimes(2))
      await settle()
      expect(screen.queryByRole('button')).toBeNull()
      expect(detectorCreate).not.toHaveBeenCalled()
      expect(detect).not.toHaveBeenCalled()
    },
  )

  it('되어야 함: 클릭하면 어떤 await보다 먼저 Translator.create — 감지는 클릭 전에 끝나 있음 (사용자 동작 유효 시간 안에)', async () => {
    const { MessageText } = await load()
    render(<MessageText text="こんにちは、元気ですか" />)
    const button = await screen.findByRole('button', { name: '번역 보기' })
    expect(detect).toHaveBeenCalledTimes(1)
    fireEvent.click(button)
    // 기다리지 않고 바로: 클릭 처리가 처음 멈추기 전에 이미 불렸어야 함
    expect(translatorCreate).toHaveBeenCalledWith({ sourceLanguage: 'ja', targetLanguage: 'ko' })
    expect(detectorAvailability).toHaveBeenCalledTimes(1)
    expect(detect).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('번역: こんにちは、元気ですか')).toBeInTheDocument()
  })

  it('되어야 함: Chrome이 감지 모델을 스스로 받은 뒤(available) 새로 그려지는 글부터 버튼', async () => {
    const { MessageText } = await load()
    detectorAvailability.mockResolvedValue('downloadable')
    render(<MessageText text="こんにちは" />)
    await waitFor(() => expect(detectorAvailability).toHaveBeenCalledTimes(1))
    await settle()
    expect(screen.queryByRole('button')).toBeNull()

    detectorAvailability.mockResolvedValue('available')
    render(<MessageText text="ありがとう" />)
    expect(await screen.findByRole('button', { name: '번역 보기' })).toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(1) // 먼저 그려진 글은 그대로 버튼 없음
    expect(detectorCreate).toHaveBeenCalledTimes(1)
  })

  it('엣지: 많은 글이 한꺼번에 그려져도 감지는 하나씩 차례로', async () => {
    const { MessageText } = await load()
    const pending: (() => void)[] = []
    detect.mockImplementation(() => new Promise((r) => pending.push(() => r(detected))))
    render(<>{['一', '二', '三'].map((s) => <MessageText key={s} text={`${s}番目のメッセージです`} />)}</>)
    await waitFor(() => expect(detect).toHaveBeenCalledTimes(1))
    await settle()
    expect(detect).toHaveBeenCalledTimes(1)
    await act(async () => pending[0]())
    await waitFor(() => expect(detect).toHaveBeenCalledTimes(2))
    await act(async () => pending[1]())
    await waitFor(() => expect(detect).toHaveBeenCalledTimes(3))
    await act(async () => pending[2]())
    await waitFor(() => expect(screen.getAllByRole('button', { name: '번역 보기' })).toHaveLength(3))
  })
})

describe('번역 보기 버튼 자리 (글·댓글)', () => {
  it('글 본문: 원문일 때 해시태그 버튼 그대로, 번역 중에는 번역 글', async () => {
    const { PostContent } = await load()
    const onTagClick = vi.fn()
    render(<PostContent content="東京 #ラーメン おいしい" onTagClick={onTagClick} />)
    fireEvent.click(await screen.findByRole('button', { name: '번역 보기' }))
    expect(await screen.findByText('번역: 東京 #ラーメン おいしい')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '원문 보기' }))
    fireEvent.click(screen.getByRole('button', { name: '#ラーメン' }))
    expect(onTagClick).toHaveBeenCalledWith('ラーメン')
  })

  it('댓글: 원문일 때 멘션 강조 그대로, 번역 중에는 번역 글', async () => {
    const { CommentItem } = await load()
    const { container } = render(
      <CommentItem
        comment={{ id: 'c1', content: '@minho ありがとう', created_at: '2026-12-22T00:00:00Z', parent_id: null, author: { id: 'a', username: 'alice', avatar_url: null } }}
        onReply={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onAvatarClick={vi.fn()}
      />,
    )
    fireEvent.click(await screen.findByRole('button', { name: '번역 보기' }))
    expect(await screen.findByText('번역: @minho ありがとう')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '원문 보기' }))
    expect(container.querySelector('span.text-cyan-400.font-medium')?.textContent).toBe('@minho')
  })
})
