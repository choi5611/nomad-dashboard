// 입력칸 글자 수 한도 (todo2 D-10). DB check 제약(20261215100100: messages·dm·posts·comments·chat_rooms)과 같거나 작게
// 입력칸 maxLength·글자 수 표시는 UTF-16 단위(이모지 2)로 세고 DB char_length는 코드 포인트(이모지 1)로 세서, 앱 한도가 늘 같거나 엄격
export const TEXT_LIMITS = {
  cityChat: 1000,
  chat: 2000, // 1:1·그룹·라운지
  post: 5000,
  comment: 1000,
  roomName: 20, // DB는 50, 목록에서 잘리지 않게 앱에서 짧게
  roomDescription: 300,
  roomTags: 100, // 쉼표까지 합쳐서 (20270101140000)
} as const
