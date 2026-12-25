import type ko from './ko'

/** 화면 글자 사전의 모양 = 한국어 사전. 다른 언어는 이 타입을 따라야 해서 빠진 키·다른 모양은 타입 검사에서 걸린다 */
export type Dict = typeof ko
