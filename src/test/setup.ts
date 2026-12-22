import '@testing-library/jest-dom'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// findBy·waitFor 기본 1초는 CPU가 바쁠 때(여러 테스트·빌드 동시 실행) 모자라 가끔 실패한다
configure({ asyncUtilTimeout: 3000 })

// 각 테스트 후 정리
afterEach(() => {
  cleanup()
})
