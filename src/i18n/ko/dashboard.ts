// dashboard 영역 화면 글자 (D-56). 키를 더하면 en/dashboard.ts에도 같은 키가 있어야 타입 검사를 통과한다
export default {
  // 브라우저 탭 제목 (도시 이름은 화면 언어 이름)
  tabTitle: (city: string) => `${city} · Nomad Dashboard`,
  // 머리
  noCityTitle: '노마드 대시보드',
  pickCity: '도시를 골라 시작하세요',
  commandCenter: (country: string) => `글로벌 관제 센터 • ${country}`,
  // 숫자가 올라가는 애니메이션 뒤에 붙는 말 (영어는 복수형 때문에 숫자를 받음)
  onlineSuffix: (_n: number) => '명 접속 중',
  visited: '방문 완료',
  checkIn: '방문 인증',
  checkingIn: '인증 중',
  checkInLocked: '인증 불가',
  reportCityName: '도시 이름 신고 (사용자가 등록한 도시)',
  checkInDone: (city: string) => `${city} 방문 인증 완료! (+50 XP)`,
  alreadyVisited: '이미 방문 인증한 도시예요.',
  checkInFailed: (reason: string) => `방문 인증 실패: ${reason}`,
  myProfile: '내 프로필',
  chat: '채팅',
  citiesLoadFailed: '도시 목록을 불러오지 못했어요',
  globeUnavailable: '지도를 표시할 수 없어요',
  globeUnavailableHint: '위 검색창에서 도시를 찾으면 피드와 채팅은 그대로 쓸 수 있어요',
  offline: '오프라인이에요. 연결되면 자동으로 다시 불러와요.',
  // 도시 검색
  searchPlaceholder: '어디로 떠날까요? (도시·나라 이름)',
  closeSearch: '검색 닫기',
  activated: '등록된 도시',
  discoveryCandidate: '새 탐사 후보',
  searchWorld: '전 세계 데이터베이스 검색하기',
  noMatch: '찾는 곳이 없어요. 영어나 현지 이름으로 찾아 보세요 (예: Tokyo, 東京)',
  searchFailed: '도시 검색에 실패했어요. 잠시 후 다시 시도해 주세요.',
  // 지도에서 누른 지명을 도시 검색으로 찾지 못함 (바다 이름·작은 마을 등)
  placeNotFound: (name: string) => `'${name}'의 도시 정보를 찾지 못했어요. 검색창에서 찾아 보세요.`,
  // 지구본을 길게 누르거나(휴대폰) 오른쪽 클릭(컴퓨터)한 곳 근처 도시 (도시 사전)
  nearbyTitle: '근처 도시',
  nearbyEmpty: (km: number) => `${km}km 안에 도시가 없어요`,
  nearbyFailed: '도시 목록을 불러오지 못했어요',
  nearbyKm: (km: number) => `약 ${km}km`,
  // 위젯
  weather: '날씨',
  exchangeRate: '환율',
  localTime: '현지 시각',
  notAvailable: '정보 없음',
  ecbRate: (date: string) => `ECB 기준 환율 · ${date}`,
  baseCurrency: '기준 통화',
  // 날씨 코드(WMO) 설명
  weatherLabels: {
    clear: '맑음',
    partlyCloudy: '구름 조금',
    overcast: '흐림',
    fog: '안개',
    rain: '비',
    snow: '눈',
    rainShowers: '소나기',
    snowShowers: '눈 소나기',
    thunderstorm: '뇌우',
    unknown: '알 수 없음',
  },
  // 메달·등급
  medalsLoadFailed: '방문 기록을 불러오지 못했어요.',
  noMedals: '아직 인증한 방문이 없어요',
  noMedalsHint: '방문을 인증하면 메달로 보여요',
  medalTooltip: '방문 인증',
  medalCity: (city: string) => `도시: ${city}`,
  medalDate: (date: string) => `인증일: ${date}`,
  unknownDate: '날짜 모름',
  rankTitle: '노마드 등급',
  xpLabel: '경험치 (XP)',
  maxRank: '최고',
  // 휴대폰 아래 탭
  nav: { globe: '지구본', community: '피드', chat: '채팅', settings: '내 정보' },
  // 오류 화면
  errorTitle: '문제가 생겼어요',
  errorDetail: '화면을 그리다 오류가 났어요',
  stackTrace: '스택 추적',
  reload: '새로고침',
  errorHint: '문제가 계속되면 페이지를 새로고침해 주세요',
  // .env 없이 띄웠을 때 (개발용)
  envTitle: 'Supabase 설정이 필요해요',
  envCopy: '이 파일을 복사하세요:',
  envFill: '다음 값을 채우세요:',
  envRestart: '그다음 개발 서버를 다시 시작하세요. 배포라면 환경 변수를 넣고 다시 배포하세요.',
}
