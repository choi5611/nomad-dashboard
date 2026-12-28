// Chrome 내장 번역·언어 감지 API (데스크톱 Chrome 138+). TS 5.9 lib.dom에 아직 없어 쓰는 만큼만 적음 — 없는 브라우저가 많아 쓰기 전에 'Translator' in globalThis로 확인
// https://developer.chrome.com/docs/ai/translator-api · https://developer.chrome.com/docs/ai/language-detection
type AIAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available'

interface TranslatorLanguages {
  sourceLanguage: string
  targetLanguage: string
}

interface Translator {
  translate(input: string): Promise<string>
}
declare const Translator: {
  availability(options: TranslatorLanguages): Promise<AIAvailability>
  /** 모델을 내려받아야 하면 사용자 동작(클릭 등) 중에만 됨, 아니면 NotAllowedError */
  create(options: TranslatorLanguages): Promise<Translator>
}

interface LanguageDetector {
  /** 확신 높은 순 */
  detect(input: string): Promise<{ detectedLanguage: string; confidence: number }[]>
}
declare const LanguageDetector: {
  availability(): Promise<AIAvailability>
  create(): Promise<LanguageDetector>
}
