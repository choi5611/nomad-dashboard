import { expect } from 'vitest'

// UX-04: 마우스를 올려야만 보이는 버튼이 아닌지 (jsdom은 CSS를 계산하지 않아 클래스로 확인)
// 조건 없는 opacity-0이 없어 터치 기기에서 보이고, 키보드 포커스 때 보이게 하는 클래스가 있어야 함
export function expectVisibleWithoutHover(el: HTMLElement) {
  expect(el.closest('.opacity-0'), '터치 기기에서 안 보임 (조건 없는 opacity-0)').toBeNull()
  expect(
    el.closest('[class*="focus-visible:opacity-100"], [class*="focus-within:opacity-100"]'),
    '키보드 포커스 때 보이게 하는 클래스 없음',
  ).not.toBeNull()
}
