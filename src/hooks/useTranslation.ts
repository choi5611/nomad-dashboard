import { useEffect, useState } from 'react'
import { useLocale } from '@/store/useLocale'

// 글·댓글·채팅을 화면 언어로 번역 (Chrome 내장 번역 — 무료, 글이 기기 밖으로 나가지 않음). API가 없는 브라우저는 버튼을 숨김
// https://developer.chrome.com/docs/ai/translator-api

// 감지 확신이 이보다 낮으면(짧은 글·이모지·여러 언어 섞임) 버튼을 숨김 — 문서는 "충분히 높은 기준"만 말해 숫자는 여기서 정함
const MIN_CONFIDENCE = 0.7

let detector: Promise<LanguageDetector> | null = null
const translators = new Map<string, Promise<Translator>>() // 'ja>ko' → 같은 언어 쌍은 모든 글이 같이 씀
let queue: Promise<unknown> = Promise.resolve()

const supported = () => 'Translator' in globalThis && 'LanguageDetector' in globalThis

// 목록의 글 수백 개가 한꺼번에 그려져도 감지는 하나씩 차례로
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job)
  queue = run.catch(() => {})
  return run
}

function getTranslator(sourceLanguage: string, targetLanguage: string) {
  const key = `${sourceLanguage}>${targetLanguage}`
  let translator = translators.get(key)
  if (!translator) {
    translator = Translator.create({ sourceLanguage, targetLanguage })
    translators.set(key, translator)
    translator.catch(() => translators.delete(key)) // 실패한 것은 다음 클릭에서 새로
  }
  return translator
}

/** 원문 언어. null = 버튼 숨김(감지 모델이 아직 기기에 없음·이미 화면 언어·확신 낮음·그 쌍은 번역 불가) */
async function sourceLanguage(text: string, target: string): Promise<string | null> {
  // 감지 모델이 이미 기기에 있을 때만 — 우리가 받게 하지 않음(Chrome이 스스로 받고, 받은 뒤 새로 그려지는 글부터 버튼)
  if (!detector) {
    if ((await LanguageDetector.availability()) !== 'available') return null
    detector = LanguageDetector.create()
    detector.catch(() => { detector = null })
  }
  const [top] = await (await detector).detect(text)
  const lang = top?.detectedLanguage.split('-')[0]
  if (!lang || lang === 'und' || lang === target || top.confidence < MIN_CONFIDENCE) return null
  const pair = await Translator.availability({ sourceLanguage: top.detectedLanguage, targetLanguage: target })
  return pair === 'unavailable' ? null : top.detectedLanguage
}

interface State {
  key: string
  source: string | null
  translated: string | null
  shown: boolean
  busy: boolean
  failed: boolean
}
const fresh = (key: string): State => ({ key, source: null, translated: null, shown: false, busy: false, failed: false })

export function useTranslation(text: string) {
  const target = useLocale((s) => s.locale)
  const key = `${target}:${text}`
  const [state, setState] = useState(() => fresh(key))
  // 글(수정)이나 화면 언어가 바뀌면 처음부터 — 늦게 끝난 예전 작업은 key가 달라 버려짐
  if (state.key !== key) setState(fresh(key))
  const update = (patch: Partial<State>) => setState((s) => (s.key === key ? { ...s, ...patch } : s))

  useEffect(() => {
    if (!supported()) return
    let alive = true
    enqueue(() => (alive ? sourceLanguage(text, target) : Promise.resolve(null))).then(
      (source) => { if (alive) setState((s) => (s.key === key ? { ...s, source } : s)) },
      () => {}, // 감지 실패는 버튼을 숨긴 채로 (글마다 오류를 띄우지 않음)
    )
    return () => { alive = false }
  }, [key, text, target])

  const toggle = async () => {
    if (state.translated !== null) return update({ shown: !state.shown })
    if (state.source === null) return
    try {
      // create()는 어떤 await보다 먼저 — 번역 모델 내려받기는 사용자 동작 유효 시간(약 5초) 안에서만 됨. 감지는 클릭 전에 끝나 있음
      const pending = getTranslator(state.source, target)
      update({ busy: true, failed: false })
      const translator = await pending
      update({ translated: await translator.translate(text), shown: true, busy: false })
    } catch {
      update({ busy: false, failed: true }) // 원문은 그대로, 버튼 옆에 안내
    }
  }

  return {
    visible: state.source !== null,
    translated: state.shown ? state.translated : null, // 번역을 보이는 중일 때만
    busy: state.busy,
    failed: state.failed,
    toggle,
  }
}

export type Translation = ReturnType<typeof useTranslation>
