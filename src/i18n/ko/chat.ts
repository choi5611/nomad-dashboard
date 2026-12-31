// chat 영역 화면 글자 (D-56). 키를 더하면 en/chat.ts에도 같은 키가 있어야 타입 검사를 통과한다
export default {
  // 채팅 창
  title: '채팅',
  closeChat: '채팅 닫기',
  cityTag: (city: string) => `${city} TERMINAL`, // 장식용 부제
  tabCity: '도시',
  tabFriends: '친구',
  tabLounges: '라운지',

  // 메시지 목록·입력
  cityOnline: (city: string, n: number) => `${city} • ${n}명 접속 중`,
  // 붐비는 도시만 채널이 둘 이상 (useCityChat CHANNEL_CAP)
  channel: '채널',
  channelOption: (n: number, count: number, full: boolean) => `채널 ${n} · ${count}명${full ? ' (가득 참)' : ''}`,
  reconnecting: '연결이 끊겨 다시 연결하는 중… 그동안 온 메시지는 연결되면 보여요',
  loadingMessages: '메시지를 불러오는 중…',
  loadingOlder: '이전 메시지를 불러오는 중…',
  newMessage: '새 메시지',
  loginToChat: '로그인하고 대화에 참여하기',
  messageInput: '메시지',
  placeholder: '메시지를 입력하세요',
  anonPlaceholder: (nick: string) => `${nick}(으)로 메시지 보내기…`,
  sendMessage: '메시지 전송',
  offlineCantSend: '오프라인이라 보낼 수 없어요',
  readOnlyNotFriend: '친구에게만 메시지를 보낼 수 있어요. 지난 대화는 그대로 볼 수 있어요.',

  // 메시지 한 개
  today: '오늘',
  yesterday: '어제',
  unknownUser: '알 수 없음',
  deletedUser: '탈퇴한 사용자',
  avatar: '프로필 사진',
  signalTag: 'Signal', // 장식용 꼬리표 (국기 옆)
  countryTooltip: '접속 국가 (IP 기준, 정확하지 않을 수 있음)',
  countryLabel: (country: string) => `접속 국가: ${country}`,
  countryUncertain: '정확하지 않을 수 있어요', // 신고된 계정의 접속이 VPN·프록시 등이거나 기기 시간대 나라와 다를 때 국기 설명 뒤에
  signupCountry: (country: string) => `가입 국가: ${country}`,
  recordedFrom: (date: string) => ` (${date}부터 기록)`,
  countryChanges: (n: number) => `나라 바뀐 횟수 ${n}회`,
  sending: '보내는 중…',
  deleted: '삭제된 메시지입니다', // DB가 원문 대신 넣는 문구와 같게
  reportMessage: '메시지 신고',
  hideNickname: '이 사람 글 숨기기',
  showNickname: '숨김 풀기',
  hiddenMessage: '숨긴 사람의 메시지',
  nicknameHidden: '이 라운지에서 이 사람의 글을 접어 둘게요. 펼쳐서 다시 풀 수 있어요',
  deleteMessage: '메시지 삭제',
  deleteMessageConfirm: '모든 사람에게서 이 메시지를 삭제할까요?',

  // 대화 머리
  anonSession: '익명 대화',
  privateChat: '비공개 대화',
  asNickname: (nick: string) => `닉네임 ${nick}`,
  // 라운지 익명 닉네임 낱말 (순서가 서버 번호. 바꾸지 말고 뒤에만 추가 — 20261228100000_lounge_server_nicknames.sql과 같게)
  anonAdjectives: ['용감한', '우아한', '즐거운', '고독한', '창의적인', '열정적인', '평화로운', '빛나는', '느긋한', '씩씩한', '다정한', '대담한', '차분한', '명랑한', '자유로운', '부지런한'],
  anonNouns: ['노마드', '여행자', '방랑자', '탐험가', '가이드', '항해사', '서퍼', '아티스트', '등산가', '사진가', '작가', '개발자', '디자이너', '요리사', '몽상가', '순례자'],
  inviteFriends: '친구 초대',
  roomSettings: '방 설정',
  transferOwner: '방장 넘기기',
  leaveLounge: '라운지 나가기',
  leaveGroup: '그룹 나가기',
  deleteRoom: '방 삭제',
  deleteLounge: '라운지 삭제',

  // 방 종류
  anonLounge: '익명 라운지',
  anonLounges: '익명 라운지',
  publicLounge: '공개 라운지',
  anonPublicLounge: '익명 공개 라운지',
  anonHiddenLounge: '익명 숨긴 라운지',
  privateGroup: '비공개 그룹',
  listedLounge: '목록에 보이는 라운지',
  hiddenLounge: '숨긴 라운지',
  listedHint: '누구나 찾아서 들어올 수 있어요',
  hiddenHint: '지금 멤버만 볼 수 있어요',
  publicLoungeHint: '누구나 찾아서 익명으로 대화할 수 있어요',
  privateGroupHint: '초대한 친구만 들어올 수 있어요',

  // 나에게만 보이는 방 이름
  privateNamePlaceholder: '나에게만 보이는 이름',
  privateNameLabel: '나에게만 보이는 방 이름',
  savePrivateName: '방 이름 저장',
  editPrivateName: '나에게만 보이는 방 이름 수정',
  unreadLabel: (name: string, n: number) => `${name} (안 읽음 ${n})`,
  privateNameSaved: '나에게만 보이는 방 이름으로 바꿨어요 (다른 멤버에겐 그대로예요)',
  renameFailed: (reason: string) => `이름 변경 실패: ${reason}`,

  // 방 만들기·수정
  createRoomTitle: '채팅방 만들기',
  editRoomTitle: '방 정보 수정',
  createRoomSubtitle: '새 대화를 시작해요',
  editRoomSubtitle: '이름·설명·태그를 바꿀 수 있어요',
  roomName: '방 이름',
  roomNamePlaceholder: '예: 서울노마드',
  description: '설명',
  descriptionPlaceholder: '어떤 이야기를 나누는 곳인가요?',
  tags: '검색 태그',
  tagsPlaceholder: '공백이나 쉼표로 구분 (예: 개발, 여행, 서울)',
  showInList: '라운지 목록에 보이기',
  create: '만들기',
  nameRequired: '방 이름을 입력해 주세요',
  ownerOnlyEdit: '방장만 수정할 수 있어요',
  roomUpdated: '방 정보를 수정했어요',
  roomCreated: '채팅방을 만들었어요',
  updateFailed: (reason: string) => `수정 실패: ${reason}`,
  createFailed: (reason: string) => `생성 실패: ${reason}`,

  // 친구 초대
  inviteSubtitle: '함께할 친구를 골라요',
  searchFriends: '친구 검색',
  noInvitableFriends: '초대할 수 있는 친구가 없어요',
  sendInvites: (n: number) => `초대하기 (${n})`,
  invited: (n: number) => `친구 ${n}명을 초대했어요`,
  inviteFailed: (reason: string) => `초대 실패: ${reason}`,

  // 라운지 목록·미리보기
  createLounge: '라운지 만들기',
  searchLounges: '이름·설명·태그로 검색',
  loadingLounges: '라운지를 불러오는 중…',
  loungesLoadFailed: '라운지 목록을 불러오지 못했어요',
  noSearchResults: '검색 결과가 없어요',
  noLounges: '아직 라운지가 없어요',
  firstLounge: '첫 라운지를 만들어 보세요!',
  joinFailed: (reason: string) => `입장 실패: ${reason}`,
  aboutLounge: '라운지 소개',
  aboutGroup: '그룹 소개',
  noDescription: '아직 소개가 없어요',
  join: '참여하기',

  // 방장 넘기기·나가기·삭제
  membersLoadFailed: '멤버를 불러오지 못했어요.',
  noMembersToTransfer: '넘겨받을 멤버가 없어요.',
  transfer: '넘기기',
  transferConfirm: (name: string) => `'${name}'님에게 방장을 넘길까요? 넘기면 방 설정과 삭제는 새 방장만 할 수 있어요.`,
  transferred: (name: string) => `'${name}'님에게 방장을 넘겼어요`,
  transferFailed: (reason: string) => `방장을 넘기지 못했어요: ${reason}`,
  transferBeforeLeave: '방장을 넘긴 뒤 나갈 수 있어요',
  transferAndLeaveTitle: '방장 넘기고 나가기',
  transferAndLeave: '넘기고 나가기',
  loungeTransferConfirm: '가장 오래 있던 참여자에게 방장을 넘기고 라운지에서 나갈까요? 익명 라운지라 누구에게 넘어가는지는 보이지 않아요.',
  loungeTransferred: '방장을 넘기고 라운지에서 나왔어요',
  leave: '나가기',
  leaveLoungeConfirm: '이 라운지에서 나갈까요? 다시 들어오기 전까지 알림을 받지 않아요.',
  leaveGroupConfirm: '이 그룹에서 나갈까요? 나가면 대화 내용을 더 볼 수 없어요.',
  leftLounge: '라운지에서 나왔어요',
  leftGroup: '그룹에서 나왔어요',
  leaveFailed: (reason: string) => `나가지 못했어요: ${reason}`,
  deleteLoungeConfirm: (name: string, n: number) =>
    `'${name}' 라운지를 삭제할까요? 참여자 ${n}명의 익명 대화가 모두 삭제되고 라운지 목록에서도 사라져요. 되돌릴 수 없어요.`,
  deleteRoomConfirm: (name: string, n: number) =>
    `'${name}' 방을 삭제할까요? 멤버 ${n}명 모두에게서 방이 사라지고, 지금까지 주고받은 메시지가 모두 삭제돼요. 삭제하면 되돌릴 수 없어요.`,
  loungeDeleted: (name: string) => `'${name}' 라운지를 삭제했어요`,
  roomDeleted: (name: string) => `'${name}' 방을 삭제했어요`,
  deleteFailed: (reason: string) => `삭제하지 못했어요: ${reason}`,
  roomDeletedByOwner: (name: string) => `방장이 '${name}' 방을 삭제했어요`,
  roomInfoFailed: (reason: string) => `방 정보를 불러오지 못했어요: ${reason}`,

  // 보내기·삭제 오류
  invalidFormat: '보낼 수 없는 메시지 형식이에요',
  friendsOnly: '친구에게만 메시지를 보낼 수 있어요',
  sendFailed: (reason: string) => `전송 실패: ${reason}`,
  deleteMessageFailed: (reason: string) => `메시지를 삭제하지 못했어요: ${reason}`,
}
