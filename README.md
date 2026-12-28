# Nomad Dashboard

**확대되는 지구본 지도**, **실시간 커뮤니티 기능**, **모바일 우선 디자인**을 결합한 디지털 노마드 플랫폼입니다. WebGL 렌더링, 실시간 데이터 동기화, 복잡한 상태 관리 등 고급 프론트엔드 엔지니어링 기술을 보여주기 위해 제작되었습니다.

**라이브 데모**: [nomad-dashboard.vercel.app](https://nomad-dashboard.vercel.app)
**저장소**: [github.com/choi5611/nomad-dashboard](https://github.com/choi5611/nomad-dashboard)

---

## 목차

- [기술 스택](#기술-스택)
- [주요 기능](#주요-기능)
- [기술적 하이라이트](#기술적-하이라이트)
- [아키텍처](#아키텍처)
- [성능 최적화](#성능-최적화)
- [시작하기](#시작하기)
- [테스팅](#테스팅)
- [향후 개선 사항](#향후-개선-사항)
- [라이센스](#라이센스)

---

## 기술 스택

### 프론트엔드

- **React 19** + **TypeScript** - 타입 안정성을 갖춘 컴포넌트 개발
- **Vite 7** - 빠른 개발 환경 및 최적화된 프로덕션 빌드
- **Zustand** - 경량 전역 상태 관리
- **TanStack Query v5** - 서버 상태 관리 및 캐싱

### 지도

- **MapLibre GL JS** - WebGL 지도 (멀리선 지구본, 확대하면 평면 지도)
- 바탕 지도 OpenFreeMap(OpenStreetMap 데이터), 위성 사진 NASA GIBS, 지형 높이 AWS Terrain Tiles — 모두 키 없이
- 지도(MapLibre 일체)는 `React.lazy`로 별도 청크에 분리해 첫 화면 번들에서 제외

### 실시간 & 백엔드

- **Supabase** - PostgreSQL 데이터베이스, 인증, 실시간 구독
- **Supabase Realtime** - Postgres CDC (Change Data Capture) 활용
- **WebSocket** - 즉각적인 메시지 전달

### UI/UX

- **Tailwind CSS** - 유틸리티 우선 스타일링 + 커스텀 다크 테마
- **Framer Motion** - 부드러운 애니메이션 및 트랜지션
- **shadcn/ui** + **lucide-react** - UI 프리미티브와 아이콘
- **Sonner** - 토스트 알림

### 개발 도구

- **Vitest** - 유닛 및 통합 테스트
- **Testing Library** - 훅 테스트 (`renderHook`)
- **Playwright** - E2E 스모크 테스트 (데스크톱·모바일)
- **ESLint** - React 특화 린트 규칙
- **GitHub Actions** - push·PR마다 lint·테스트·빌드·e2e, main 머지 시 DB 마이그레이션 적용

---

## 주요 기능

### 확대되는 지구본 지도

- 멀리선 위성 사진 지구본, 확대하면 나라·도·도시 이름과 도로·지형이 보이는 지도 (지명은 화면 언어로)
- 지도에 보이는 어떤 도시·마을 이름이든 누르면 그 도시 피드·채팅이 열림 (등록 안 된 곳은 탐사 도시)
- 확대 단계에 따라 도시 우선순위를 다르게 표시하고, 이름표끼리 겹치면 우선순위·활동이 많은 도시만 남김
- 지구 뒤편·가장자리 핀 숨김, 멀리서 볼 때 자동 회전 (동작 줄이기·화면이 덮이면 멈춤)
- 활동이 있는 도시 핀 글로우

### 실시간 커뮤니티 시스템

- **3가지 채팅 타입**: 도시별 채팅(한 채널에 200명이 넘게 붐비면 다음 사람부터 채널 2·3…으로 나뉨), 1:1 다이렉트 메시지, 그룹/오픈 채팅방
- Supabase Realtime CDC 이벤트를 활용한 실시간 메시지 동기화
- 업데이트를 배치 처리하여 리렌더링을 줄이는 메시지 버퍼링 전략
- 사용자 가시성 기반 지능형 안읽음 배지 시스템
- 오픈 라운지에서 임시 닉네임을 사용한 익명 채팅 지원

### 게임화 & 진행 시스템

- 5단계 티어를 가진 XP 기반 랭킹 시스템 (Newcomer → Grand Nomad)
- 최초 발견자 보너스가 있는 도시 발견 메커니즘
- IP 기반 지오로케이션을 활용한 방문 인증
- 방문한 도시에 대한 디지털 메달 수집
- 실시간 XP 추적이 가능한 리더보드

### 대시보드 위젯

- API 연동 실시간 날씨 위젯
- 현지 시간대 표시 시계
- 선택한 도시 통화 기준 환율 (USD 대비)

### 모바일 우선 디자인

- 767px 브레이크포인트를 가진 반응형 레이아웃
- 모바일 디바이스를 위한 네이티브 스타일 하단 네비게이션 바
- 터치 인터랙션에 최적화된 전체 화면 사이드바
- 콘텐츠 업데이트를 위한 Pull-to-Refresh 구현
- 서비스 워커 등록을 통한 PWA 지원 (운영 빌드에서만 등록, 오프라인 안내 페이지만 저장, 다른 응답은 캐시하지 않음)
- 배포 뒤 열어 둔 탭: 탭으로 돌아오면 "새 버전이 있어요 · 새로고침" 안내, 없어진 청크를 부르다 실패하면 한 번만 자동 새로고침
- 아이콘 전용 버튼에 `aria-label`, 토글에 `role="switch"`·`aria-checked`를 달아 스크린리더 지원

---

## 기술적 하이라이트

### 1. 고급 실시간 아키텍처

**과제**: 성능을 유지하고 중복 알림을 방지하면서 여러 채팅 타입에 걸쳐 실시간 메시지를 동기화

**해결책**: TanStack Query와 Supabase Realtime을 결합한 하이브리드 캐싱 전략 구현:

- 채팅 타입(도시·DM·그룹)별로 실시간 이벤트를 걸러 다른 방 메시지가 섞이지 않게 처리 (`useMessages.test.ts`로 검증)
- 도시 채팅은 실시간 메시지를 버퍼에 모아 200ms 간격으로 한 번에 반영해 리렌더링 감소
- 도시 채팅은 Set 기반, DM은 Map 기반 ID 추적을 통한 중복 제거
- 멤버십 타임스탬프를 포함한 고유 쿼리 키로 캐시 무효화
- 콘텐츠가 화면에 보이지 않을 때만 증가하는 지능형 안읽음 배지 추적

```typescript
// useRealtimeSync.ts — 보고 있는 도시의 남의 메시지가 왔는데 채팅 탭이 닫혀 있을 때만 배지 증가
const cityChannel = supabase.channel('global-chat-tracker')
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
    const { isChatOpen, selectedCity, activeTab } = useStore.getState()
    if (payload.new.author_id === currentUserId || payload.new.city_id !== selectedCity?.name.toLowerCase()) return
    if (!(isChatOpen && activeTab === 'city')) incrementUnread('city')
  })
  .subscribe()
```

### 2. 지도 렌더링

**과제**: 지구본부터 가까이 확대한 지도까지, 도시 핀과 이름표가 겹치거나 지구 뒤편에서 비쳐 보이지 않게

**해결책**:

- **DOM 핀 + 겹침 판정**: 핀은 MapLibre Marker 안에 그린 React 컴포넌트. 움직이는 동안 0.2초마다 이름표 상자를 비교해 우선순위가 낮은 이름표를 숨김
- **뒤편·가장자리 숨김**: MapLibre가 가린 핀은 투명해지고, 중심에서 72° 넘는 가장자리 핀도 숨김
- **확대 단계**: 단계 경계를 지날 때만 핀 목록을 다시 렌더링
- **바탕 지명 중복 제거**: 앱 핀이 있는 도시는 지도 쪽 지명을 필터로 숨김 ('서울 서울'처럼 두 번 나오지 않게)
- **조건부 렌더링**: activityCount > 0일 때만 활동 글로우 렌더링
- **60fps 목표**: requestAnimationFrame을 사용한 최적화된 렌더 루프

```typescript
// Pin.tsx의 오클루전 컬링 (useFrame 안, vecA·vecB·vecC는 미리 만들어 둔 Vector3)
vecB.copy(vecA).sub(camera.position).normalize() // 카메라 → 핀 방향
vecC.copy(vecA).normalize()                      // 지구 중심 → 핀 방향(법선)
const isVisible = vecB.dot(vecC) < -0.15         // 핀이 카메라 쪽을 향할 때만 표시
contentRef.current.style.visibility = isVisible ? 'visible' : 'hidden'
```

### 3. 상태 관리 아키텍처

**과제**: 3D 캔버스, 사이드바, 채팅 뷰, 모달에 걸친 복잡한 UI 상태 관리

**해결책**: 계산된 셀렉터를 가진 Zustand 스토어 전략적 활용:

- 사이드바, 모달, 네비게이션을 위한 `useStore.ts`의 중앙 집중식 UI 상태
- 불필요한 리렌더링을 방지하기 위한 별도의 `useAuth.ts` 인증 스토어
- 컴포넌트 로직을 줄이는 안읽음 카운트용 계산된 셀렉터
- 에러 핸들링이 포함된 마운트 시 자동 도시 데이터 페칭

### 4. 타입 안전 데이터베이스 액세스

**과제**: TypeScript 인터페이스와 PostgreSQL 스키마 간 타입 안정성 유지

**해결책**: 데이터베이스 구조와 일치하는 포괄적인 TypeScript 인터페이스:

- `Profile`, `City`, `DMMessage`, `ChatRoom` 등에 대한 상세한 타입
- 채팅 타입을 위한 유니언 타입: `'city' | 'dm' | 'group' | 'open'`
- 적절한 타입 추론을 가진 제네릭 쿼리 훅
- 타입은 `src/types/`에 직접 작성 (Supabase CLI 생성 타입은 아직 쓰지 않음)

### 5. 보안 구현

**과제**: 사용자 생성 콘텐츠에서 XSS 공격 및 악성 입력 방지

**해결책**: 화면 출력은 React 이스케이프에 맡기고, 권한·제한은 DB에서 강제:

- 사용자 콘텐츠는 React 텍스트로만 출력 (`dangerouslySetInnerHTML` 사용 0곳)
- `sanitizeSearchQuery()`: 검색어 공백 정리 + 100자 제한 (예전에 "script"를 지우던 방식은 "TypeScript"를 "Type"으로 바꿔 버려 제거)
- `sanitizeHashtag()`: 영문·숫자·한글·밑줄만 허용, 50자 제한
- RLS·트리거로 서버에서 강제: 친구 요청은 pending으로만 생성, 비공개 여행 기록은 읽기 정책에서 차단, 알림은 DB 트리거만 생성(클라이언트 INSERT 차단), 스토리지 버킷 용량·형식·본인 폴더 제한, 익명 라운지 작성자는 본인만 볼 수 있는 테이블로 분리

### 6. 캐시 관리를 포함한 무한 스크롤

**과제**: 메모리 문제 없이 수천 개의 메시지를 효율적으로 로딩

**해결책**: 커스텀 캐시 버스팅을 포함한 TanStack Query 무한 페이지네이션:

- DM·도시 채팅은 페이지당 30개 메시지, 피드는 페이지당 10개 게시물
- 채팅 쿼리 키에 방 종류·ID·가입 시각(`joinedAt`)을 넣어 방마다 캐시를 분리
- 피드는 `created_at` 커서 방식이라 스크롤 중 새 글이 올라와도 같은 글이 두 번 나오지 않음
- 마지막 페이지 자동 감지(items < page size)
- 즉각적인 UI 피드백을 위한 임시 ID를 사용한 낙관적 업데이트

---

## 아키텍처

### 데이터 플로우

```
사용자 액션 → 컴포넌트
     ↓
Zustand 스토어 (UI 상태)
     ↓
TanStack Query (서버 상태)
     ↓
Supabase 클라이언트
     ↓
PostgreSQL + Realtime CDC
     ↓
WebSocket 이벤트
     ↓
실시간 버퍼 (200ms 배치)
     ↓
중복 제거 병합
     ↓
컴포넌트 리렌더링
```

### 데이터베이스 스키마

**핵심 테이블**:

- `profiles`: XP, 사용자명, 아바타, 설정을 포함한 사용자 프로필
- `cities`: 도시 디렉토리 (lat, lng, timezone, currency_code, priority)
- `messages`: 도시별 채팅 메시지 (`channel`: 붐빌 때 나뉘는 채널 번호, 기본 1)
- `direct_messages`: DM 및 그룹 메시지용 통합 테이블
- `chat_rooms`: 멤버십 추적을 포함한 그룹 정의
- `room_members`: 사용자별 커스텀 방 이름을 가진 조인 테이블
- `posts`: city_id, 카테고리, 이미지를 포함한 커뮤니티 게시물
- `likes`, `comments`: 소셜 참여 추적
- `friendships`: 상태(대기중/수락됨)를 가진 친구 관계
- `visits`: 도시 방문 인증 기록
- `notifications`: 좋아요·댓글·친구 요청 등의 알림 (DB 트리거가 생성)
- `anonymous_message_senders`: 익명 라운지 메시지의 실제 작성자 (본인만 조회)

**주요 DB 트리거·뷰** (`supabase/migrations/`):

- 알림 생성: `notify_on_like`, `notify_on_comment`, `notify_on_friend_request`
- XP 파밍 방지: `check_visit_city`(존재하는 도시만 방문 인증), `guard_city_discovery`(도시 발견 하루 3개), `reclaim_xp_on_comment_delete`(댓글 삭제 시 XP 환수), `enforce_username_cooldown`(닉네임 변경 제한)
- 익명 라운지: `record_anonymous_sender`, `hide_anonymous_sender`
- `searchable_posts` 뷰: 게시물 + 댓글을 합쳐 한 번에 검색

### 컴포넌트 구조

```
src/
├── components/
│   ├── map/             # MapLibre 지도
│   │   ├── WorldMap.tsx # 지도·핀·카메라·자동 회전
│   │   ├── CityPin.tsx  # 도시 핀(이름표)
│   │   └── mapStyle.ts  # 바탕 지도 색·언어·위성 사진·지형
│   ├── community/       # 소셜 기능 (35개 컴포넌트)
│   ├── dashboard/       # 위젯 및 프로필
│   ├── layout/          # 네비게이션 및 구조
│   └── ui/              # 재사용 가능한 UI 프리미티브
├── hooks/               # 27개 커스텀 훅
│   ├── useRealtimeSync.ts  # CDC 이벤트 핸들링
│   ├── useMessages.ts      # 메시지 관리
│   └── useCityChat.ts      # 도시별 채팅 로직
├── store/               # Zustand 상태 관리
├── utils/               # 새니타이제이션, 수학, 랭킹
└── types/               # TypeScript 인터페이스
e2e/                     # Playwright 스모크 테스트
supabase/baseline.sql    # 기본 DB 스키마 스냅숏 (운영에는 적용 안 함)
supabase/migrations/     # DB 변경 (main 머지 시 CI가 운영 DB에 적용)
.github/workflows/       # ci.yml, ping-supabase.yml
```

---

## 성능 최적화

### 구현된 최적화

1. **메시지 버퍼링**: 200ms 배칭으로 높은 활동 시 리렌더링을 ~50/sec에서 ~5/sec로 감소
2. **캐시 분리**: 채팅 쿼리 키에 방 종류·ID·가입 시각을 넣어 방 간 데이터 섞임 방지
3. **뒤편 핀 숨김**: 지구 뒤편·가장자리 핀은 숨기고 이름표 겹침 판정에서도 뺌
4. **확대 단계**: 멀리선 주요 도시만, 가까이 갈수록 priority 2·방문한 발견 도시까지
5. **중복 제거**: Set/Map 기반 ID 추적으로 중복 메시지 렌더링 방지
6. **쿼리 Stale Time**: 1분 캐시로 과도한 리페칭 방지 (API 호출 ~80% 감소)
7. **낙관적 업데이트**: 서버 확인 전 즉각적인 UI 피드백
8. **겹침 계산 제한**: 지도가 움직이는 동안 이름표 겹침은 0.2초마다만 계산
9. **조건부 글로우**: 필요할 때만 활동 효과 렌더링
10. **무한 페이지네이션**: 요청당 10-30개 항목 로드, 전체 데이터셋은 절대 로드 안 함
11. **코드 스플리팅**: 지도(MapLibre)를 `React.lazy`로 분리해, 지도 청크(1,013KB, gzip 273KB)와 지도 작업자(worker) 파일은 헤더·피드가 먼저 뜬 뒤 이어서 받음
12. **지도 서버가 막혀도**: 바탕 지도를 8초 안에 못 받으면 위성 사진만으로 그려 핀·피드는 그대로
13. **backdrop-blur 제거**: 지도 위 핀 라벨·사이드바·위젯의 블러를 없애 매 프레임 블러 재계산으로 인한 프레임 드롭 해소

### 성능 지표

- **메시지 전달**: 전송부터 표시까지 <100ms (같은 도시 내)
- **초기 로드**: 빠른 연결에서 <2초
- **번들 크기**: 메인 JS 949KB (gzip 283KB), 지도 청크 1,013KB (gzip 273KB) + 지도 작업자 507KB — `npm run build` 기준

---

## 시작하기

### 사전 요구사항

- Node.js 20.19+ 또는 22.12+ (Vite 7 요구사항, CI는 Node 24)
- 프로젝트 설정이 완료된 Supabase 계정

### 설치

1. 저장소 클론

```bash
git clone https://github.com/choi5611/nomad-dashboard.git
cd nomad-dashboard
```

2. 의존성 설치

```bash
npm install
```

3. 환경 변수 설정

`.env.example`을 `.env`로 복사해 채움 (없으면 앱 대신 설정 안내 화면이 뜸):

```env
VITE_SUPABASE_URL=your_supabase_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
```

4. 개발 서버 실행

```bash
npm run dev
```

5. [http://localhost:5173](http://localhost:5173) 접속

### 프로덕션 빌드

```bash
npm run build
npm run preview
```

### 데이터베이스 설정

기본 스키마(표·함수·RLS 정책·권한·Realtime 대상)는 `supabase/baseline.sql`(운영 2026-12-22 기준 스냅숏, 데이터 없음)에 있고, 그 뒤 변경은 `supabase/migrations/`에 있습니다. 빈 Postgres 17에서 저장소만으로:

```bash
psql "$DB" -v ON_ERROR_STOP=1 -f supabase/tests/setup/00_supabase_stub.sql  # Supabase 역할·auth·확장 흉내
psql "$DB" -v ON_ERROR_STOP=1 -f supabase/baseline.sql
bash supabase/migrate.sh "$DB"                                              # 스냅숏 뒤의 마이그레이션
```

CI `db-test`가 이렇게 만든 DB와 운영 스키마가 같은지 PR마다 비교합니다. 저장 공간(storage 버킷·정책)은 포함되지 않습니다.

운영 DB는 `supabase/migrations/`에 새 파일을 추가해 main에 머지하면 CI(`migrate` job)가 적용합니다.

---

## 테스팅

### 테스트 실행

```bash
npm run test          # watch 모드로 테스트 실행
npm run test:ui       # Vitest UI 열기
npm run test:run      # 한 번 실행
npm run test:coverage # 커버리지 (vite.config.ts의 기준선 아래면 실패, 리포트는 coverage/)
npm run test:e2e      # Playwright e2e (빌드 후 vite preview를 4173 포트로 자동 실행, 로그인 없이 읽기만)
```

### 테스트 구성

테스트 개수는 PR마다 바뀌어 여기에 숫자를 적지 않습니다. `npx vitest run` 마지막 줄(`Test Files`·`Tests`)과 `npx playwright test --list`로 확인하세요.

Vitest 테스트는 대상 파일 옆의 `*.test.ts(x)`입니다:

| 위치 | 내용 |
| --- | --- |
| `src/utils/` | 순수 함수 (XP 랭크, 좌표 변환, 이미지 크롭, 검색어·해시태그 정리, 익명 닉네임, 업로드 미디어 검사, 오류 문구) |
| `src/hooks/` | Supabase 모킹 + `renderHook` (채팅 실시간 필터·낙관적 전송·롤백, 무한 스크롤, 좋아요, 친구, 위젯 데이터 등) |
| `src/components/` | 화면 동작 (Testing Library + user-event) |
| `src/store/`, `src/lib/`, `src/types/`, `src/test/`, `src/App.test.tsx` | 스토어, Supabase 클라이언트·새 버전 안내, 국기 이모지, 안 읽음 배지 일치, 채팅방 쿼리 규칙 |

Playwright는 `e2e/*.e2e.ts` (Desktop Chrome·Pixel 7). 배포와 같은 빌드 결과(`vite preview`)로 돌리고, Supabase 말고 외부 API(ipapi·open-meteo·frankfurter·dicebear)는 고정 응답, 지도 타일 서버는 막음(막혀도 지도가 그려지는지 같이 확인):

- 데스크톱: 앱 로딩과 지도·헤더 표시, 도시 검색 → 피드 열림·문서 제목, 지도 핀 누르기 → 피드 열림, 로그인 모달, 로그인 전 채팅 입력 차단
- 서비스 워커: 오프라인 안내 페이지 말고는 캐시에 저장되지 않는지, 오프라인에서 새로고침하거나 쿼리 붙은 주소로 열면 안내 페이지가 뜨는지
- 배포 뒤 옛 페이지: 지도 청크 로드 실패 시 한 번만 새로고침, 새 배포가 있으면 새로고침 안내
- 모바일: 하단 내비게이션으로 Chat / Me 화면 이동
- 피드 스크롤: 글이 많아도 스크롤 영역이 화면 안에서 끝나고 끝까지 내리면 다음 페이지를 불러오는지 (피드 조회만 가짜 글로 바꿔 끼움)
- `robots.txt` 응답

### 테스트 전략

- **유닛 테스트**: 순수 유틸리티 함수 (랭크, 좌표, 새니타이제이션 등)
- **훅 테스트**: Supabase 클라이언트를 모킹하고 `renderHook`으로 실시간 필터 검증
- **E2E**: 운영 Supabase에 붙어 로그인 없이 읽기만 (데이터를 쓰는 테스트는 넣지 않음)

### CI (GitHub Actions)

`.github/workflows/ci.yml` — dev·main push와 PR마다:

1. `npm ci`
2. `npm run lint`
3. `npm run test:coverage` (커버리지가 기준선 아래로 떨어지면 실패)
4. `npm run build`
5. Playwright 브라우저(버전별 캐시) → `npm run test:e2e` (빌드 결과로, 재시도로 통과한 테스트는 실행 화면에 주석으로 표시, 실패 시 결과를 아티팩트로 7일 보관)

같은 브랜치·PR에 연속으로 push하면 앞 실행은 취소됩니다 (main push는 `migrate`가 끊기지 않게 취소하지 않음).

main에 push되면 위 검사를 통과한 뒤 `migrate` job이 `supabase/migrate.sh`로 운영 DB의 `supabase_migrations.schema_migrations`에 기록이 없는 `supabase/migrations/*.sql`만 파일 이름 순으로 적용합니다 (파일 하나마다 적용과 기록을 한 트랜잭션으로, 실패한 파일은 고쳐서 다시 push하면 다시 시도). `db-test` job은 같은 스크립트로 운영 스키마 복사본에 먼저 적용해 봅니다. `ping-supabase.yml`은 매일 한 번 Supabase에 쓰기 요청을 보내 프로젝트 휴면을 막습니다.

### 기술적 복잡성

- **지도**: MapLibre 지구본·지도 위 React 핀, 겹침·뒤편 숨김과 확대 단계
- **실시간**: 커스텀 버퍼링 전략을 가진 WebSocket CDC 이벤트
- **상태 관리**: 계산된 셀렉터를 가진 멀티 스토어 아키텍처
- **성능**: 60fps 렌더링과 함께 100ms 미만의 메시지 전달
- **타입 안정성**: 포괄적인 TypeScript 커버리지

### 소프트웨어 엔지니어링 실천

- **클린 아키텍처**: 명확한 관심사 분리 (컴포넌트, 훅, 유틸, 스토어)
- **테스팅**: Vitest 유닛·훅 테스트 + Playwright e2e를 CI에서 push·PR마다 실행
- **코드 품질**: React 모범 사례를 포함한 ESLint 적용
- **CI/CD**: GitHub Actions(lint·유닛·빌드·e2e, DB 마이그레이션 적용) + Vercel 배포
- **문서화**: 복잡한 로직에 대한 인라인 주석

### 문제 해결 접근 방식

- 실시간 업데이트의 성능 병목 현상 파악 → 200ms 배칭 구현
- 중복 알림 방지 → 지능형 배지 추적 시스템 생성
- 3D 렌더링 최적화 → 오클루전 컬링 및 LOD 적용
- 보안 보장 → 출력은 React 이스케이프, 권한·제한은 RLS·DB 트리거로 서버에서 강제

### 입증된 기술

- 최신 React 패턴 (훅, `lazy`·Suspense 코드 스플리팅, 에러 바운더리)
- WebGL 지도(MapLibre) 스타일·카메라 제어
- 실시간 시스템 아키텍처
- PostgreSQL 데이터베이스 설계
- TypeScript 고급 타입
- 성능 프로파일링 및 최적화
- 보안 모범 사례

---

## 향후 개선 사항

- Capacitor를 사용한 네이티브 모바일 앱
- Postgres 전체 텍스트 검색을 사용한 향상된 검색
- 비디오/음성 채팅 통합
- 고급 분석 대시보드
- 다국어 지원 (i18n)
- Storybook 컴포넌트 라이브러리

---

## 라이센스

이 프로젝트는 포트폴리오 작품이며 상업적 사용에 대한 라이센스가 없습니다.

---

## 연락처

**개발자**: 최민혁
**GitHub**: [@choi5611](https://github.com/choi5611)
**프로젝트 링크**: [https://github.com/choi5611/nomad-dashboard](https://github.com/choi5611/nomad-dashboard)
