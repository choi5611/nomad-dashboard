// 설정 영역 화면 글자 (D-56). 키를 더하면 en/settings.ts에도 같은 키가 있어야 타입 검사를 통과한다
export default {
  language: '언어',
  languageHint: '메뉴·버튼의 언어예요. 글과 채팅은 쓴 언어 그대로 보여요.',
  languageChangeFailed: '언어를 바꾸지 못했어요. 잠시 뒤 다시 해 주세요.',
  languageSaveFailed: '이 기기에는 바꿨지만 계정에 저장하지 못했어요.',

  // 설정 창 (SettingsSidebar)
  title: '사용자 설정',
  closeSettings: '설정 닫기',
  loggedOut: '로그아웃했어요.',
  logoutFailed: '로그아웃하지 못했어요.',
  loginRequired: '로그인이 필요해요',
  loginPrompt: '노마드 활동을 기록하고\n메달을 모으려면 로그인하세요.',
  loginNow: '지금 로그인하기',
  privacy: '공개 설정',
  stealthMode: '접속 숨기기',
  stealthModeHint: '실시간 접속자 수에서 나를 빼요.',
  hideTravelLog: '여행 기록 숨기기',
  hideTravelLogHint: '내 프로필에서 여행 기록을 숨겨요.',
  blockedUsers: '차단한 사용자',
  myActivity: '내 활동',
  nicknameNote: '닉네임을 바꾸면 내가 쓴 모든 글과 댓글에 바로 반영돼요.',

  // 닉네임 (ProfileEditForm·useProfileUpdate)
  nickname: '닉네임',
  nicknamePlaceholder: '새 닉네임 (2~15자, 글자/숫자/_)',
  nicknameTooLong: (max: number, over: number) => `${max}자까지 쓸 수 있어요. ${over}자를 지워 주세요`,
  nicknameRule: '2~15자의 글자(어느 나라 글자든), 숫자, _ 만 쓸 수 있어요',
  saveSettings: '설정 저장하기',
  nicknameEmpty: '닉네임을 입력해 주세요.',
  nicknameInvalid: '닉네임은 2~15자의 글자(어느 나라 글자든), 숫자, _ 만 쓸 수 있어요.',
  nicknameCooldown: (days: number) => `닉네임은 30일에 한 번만 바꿀 수 있어요. (${days}일 남음)`,
  nicknameTaken: '이미 쓰고 있는 닉네임이에요.',
  profileSaved: '프로필을 저장했어요.',
  saveFailed: (reason: string) => `저장하지 못했어요: ${reason}`,
  privacySaveFailed: (reason: string) => `설정을 바꾸지 못했어요: ${reason}`,

  // 프로필 사진 (ProfileImageSection·AvatarCropModal·useAvatarCrop)
  profilePhoto: '프로필 사진',
  changePhoto: '프로필 사진 바꾸기',
  visitMedals: '방문 메달',
  cropPhoto: '프로필 사진 자르기',
  zoom: '확대/축소',
  apply: '적용하기',
  imagesOnly: '사진 파일만 프로필 사진으로 쓸 수 있어요.',
  cropFailed: '사진을 자르지 못했어요',
  photoChanged: '프로필 사진을 바꿨어요.',
  photoUploadFailed: (reason: string) => `사진을 올리지 못했어요: ${reason}`,

  // 내 활동 (MyActivityList)
  myPosts: '내 글',
  likedPosts: '좋아요한 글',
  activityLoadFailed: '활동 내역을 불러오지 못했어요.',
  noActivity: '활동 내역이 없어요.',
  nextPostsLoadFailed: '다음 글을 불러오지 못했어요.',
  loadMore: '10개 더 보기',
  showing: (n: number) => `${n}개 보는 중`,
  endOfPosts: '마지막 글이에요',

  // 내 데이터 내보내기 (D-57, useExportMyData)
  exportData: '내 데이터 내보내기 (JSON)',
  exportingData: '내보내는 중…',
  exportDataFailed: (reason: string) => `데이터를 내보내지 못했어요: ${reason}`,

  // 탈퇴 (D-57, useDeleteAccount)
  deleteAccount: '계정 삭제',
  deleteAccountTitle: '계정을 삭제할까요?',
  deleteAccountMessage:
    '글·댓글·사진·좋아요·방문 기록·친구가 모두 지워지고 되돌릴 수 없어요. 그룹방·라운지·도시 채팅에 남긴 메시지는 "삭제된 메시지입니다"로 바뀌고, 1:1 대화는 상대방 쪽에서도 통째로 사라져요. 내가 방장인 방은 가장 오래 있던 멤버에게 넘어가요.',
  deleteAccountTypeNickname: (nickname: string) => `확인하려면 닉네임 "${nickname}"을(를) 입력하세요`,
  deleteAccountConfirm: '영구 삭제',
  accountDeleted: '계정을 삭제했어요. 그동안 고마웠어요.',
  deleteAccountFailed: (reason: string) => `계정을 삭제하지 못했어요: ${reason}`,

  // 이용 정지 안내 (useMySuspension, 20261230000000_account_suspension.sql)
  suspendedTitle: '이용 정지 중',
  suspendedReason: (reason: string) => `사유: ${reason}`,
  suspendedUntil: (date: string) => `${date}까지 글·댓글·메시지·좋아요·친구 요청을 할 수 없어요.`,
  suspendedForever: '운영자가 풀 때까지 글·댓글·메시지·좋아요·친구 요청을 할 수 없어요.',
  suspendedHint: '읽기, 내 글 지우기, 신고, 차단, 탈퇴는 그대로 할 수 있어요. 이의가 있으면 메일로 알려 주세요:',

  // 신고 처리 (운영자만, ReportQueueModal)
  reportQueue: '신고 처리',
  reportQueueEmpty: '열린 신고가 없어요',
  reportQueueLoadFailed: '신고 목록을 불러오지 못했어요',
  reportCount: (n: number) => `${n}건`,
  reportOpenCount: (n: number) => `열린 신고 ${n}건`,
  reportDismiss: '기각',
  reportRemove: '지우기',
  reportSuspend: (days: number | null) => (days ? `${days}일 정지` : '영구 정지'),
  reportRemoveNote: '정지하면 이 내용도 지워져요.',
  reportRemoveProfileNote: '프로필은 사진·소개만 지워지고 닉네임·글은 그대로예요.',
  reportConfirmTitle: (action: string) => `${action}할까요?`,
  reportConfirmMessage: '이 대상의 열린 신고가 모두 처리되고, 지운 내용은 되돌릴 수 없어요.',
  reportHandled: '처리했어요',
  reportActionFailed: (reason: string) => `처리하지 못했어요: ${reason}`,
  targetSuspended: '정지 중',
  suspensionsTitle: '정지 중인 사용자',
  suspensionForever: '영구',
  liftSuspension: '풀기',
  suspensionLifted: '정지를 풀었어요',
}
