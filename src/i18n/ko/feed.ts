// feed 영역 화면 글자 (D-56). 키를 더하면 en/feed.ts에도 같은 키가 있어야 타입 검사를 통과한다
export default {
  // 글 카테고리 라벨 (DB의 category 값은 그대로, 라벨만). 모르는 값은 other
  category: {
    experience: '경험담',
    restaurant: '맛집',
    cafe: '카페',
    tip: '팁',
    other: '기타',
  },
  tabAll: '전체',
  tabUsers: '노마드',

  // 피드 머리·검색
  allCities: '모든 도시',
  feedScope: '피드 범위',
  leaderboard: '리더보드',
  newPost: '새 게시글 작성',
  refresh: '새로고침',
  liveChat: '실시간 채팅',
  searchPlaceholder: '글·사용자·태그 검색',
  clearSearch: '검색어 지우기',
  tagFilter: '태그',
  clearFilter: '필터 초기화',

  // 목록 상태
  loadingPosts: '게시글을 불러오는 중...',
  postsLoadFailed: '글을 불러오지 못했어요.',
  morePostsFailed: '다음 글을 불러오지 못했어요.',
  emptyFeed: '아직 게시글이 없어요.',
  emptyFeedHint: '첫 번째 소식을 들려주세요!',
  emptySearch: (query: string) => `'${query}' 검색 결과가 없어요.`,
  emptyTag: (tag: string) => `#${tag} 태그가 달린 글이 없어요.`,
  emptyCategory: (category: string) => `아직 ${category} 글이 없어요.`,
  // 링크·알림으로 연 글 하나
  postLoadFailed: '글을 불러오지 못했어요',
  postUnavailable: '삭제되었거나 볼 수 없는 글이에요',

  // 글 카드
  anonymous: '익명',
  unknownUser: '사용자',
  likes: (n: number) => `좋아요 ${n}`,
  comments: (n: number) => `댓글 ${n}`,
  shareLink: '링크 공유',
  linkCopied: '링크를 복사했어요',
  linkCopyFailed: '링크를 복사하지 못했어요',
  deletePost: '게시글 삭제',
  reportPost: '게시글 신고',
  deletePostConfirm: '이 게시글을 삭제할까요? 삭제한 글은 되돌릴 수 없고, 이 글로 받은 XP(글 10, 받은 좋아요마다 2)도 함께 사라져요.',
  postDeleted: '게시글을 삭제했어요.',
  postAlreadyDeleted: '이미 삭제됐거나 삭제할 수 없는 게시글이에요.',
  noDeletePermission: '삭제 권한이 없어요.',
  deleteFailed: (reason: string) => `삭제하지 못했어요. ${reason}`,
  likeFailed: (reason: string) => `좋아요를 처리하지 못했어요. ${reason}`,
  loginRequired: '로그인이 필요해요.',

  // 사진·동영상
  photoAlt: (index: number, total: number) => `게시글 사진 ${index}/${total}`,
  photoViewer: '게시글 사진 보기',
  viewLarger: '사진 크게 보기',
  prevImage: '이전 이미지',
  nextImage: '다음 이미지',
  unsupportedMedia: '표시할 수 없는 첨부',

  // 글쓰기
  categoryLabel: '카테고리',
  contentLabel: '내용',
  contentPlaceholder: (city: string) => `${city}에서의 특별한 경험을 공유해 주세요!`,
  mediaLabel: (count: number) => `사진/동영상 (${count}/12)`,
  addMedia: '추가',
  previewAlt: (n: number) => `미리보기 ${n}`,
  removeMedia: '이미지 삭제',
  mediaLimit: '사진·동영상은 12개까지 올릴 수 있어요.',
  offlinePost: '오프라인이라 올릴 수 없어요',
  publish: '게시물 올리기',
  published: '게시글을 올렸어요!',
  publishFailed: (reason: string) => `글을 올리지 못했어요. ${reason}`,
  cityRegisterFailed: '새 도시를 등록하지 못해 글을 올리지 않았어요. 잠시 후 다시 시도해 주세요.',
  cityDailyLimit: '새 도시는 24시간에 3곳까지 등록할 수 있어 글을 올리지 않았어요. 이미 있는 도시에는 계속 쓸 수 있어요.',
  firstDiscoverer: (city: string) => `축하해요! ${city}의 최초 발견자가 됐어요! 🏆`,

  // 댓글
  commentsLoadFailed: '댓글을 불러오지 못했어요.',
  moreCommentsFailed: '다음 댓글을 불러오지 못했어요.',
  firstComment: '첫 번째 댓글을 남겨보세요!',
  deleteComment: '댓글 삭제',
  deleteCommentConfirm: '이 댓글을 삭제할까요?',
  commentDeleted: '댓글을 삭제했어요.',
  commentDeleteFailed: '댓글을 삭제하지 못했어요.',
  commentPosted: '댓글을 남겼어요.',
  commentFailed: (reason: string) => `댓글을 등록하지 못했어요. ${reason}`,
  reply: '답글',
  replyingTo: (name: string) => `@${name}님에게 답글 작성 중...`,
  cancelReply: '답글 취소',
  commentPlaceholder: '댓글을 입력하세요...',
  postComment: '댓글 등록',
  offlineComment: '오프라인이라 보낼 수 없어요',

  // 리더보드
  leaderboardTitle: '노마드 리더보드',
  rankingsLoadFailed: '순위를 불러오지 못했어요.',
  anonymousNomad: '익명 노마드',
  me: '나',
  myRank: '나의 순위',
  rankOfTop100: (rank: number) => `TOP 100 중 ${rank}위`,
  outsideTop100: 'TOP 100 밖',

  blockedMessage: '차단한 사용자의 메시지',

  // 누르면 그 해시태그로 거르는 인기 태그 (언어마다 사람들이 쓰는 태그가 달라서 따로)
  popularTags: ['맛집', '디지털노마드', '카페', '태국', '한달살기', '작업공간'],
}
