-- 닉네임 '네이버' 계정의 옛 프로필 사진(939px JPEG 507KB, 256px로 줄이는 코드 전에 올림)을 비워 기본 그림으로 보이게 한다.
-- 첫 화면 피드 맨 위 글의 작성자라 접속하는 모두가 받던 가장 큰 파일. 그사이 사진을 바꿨으면 건드리지 않게 주소까지 비교
-- 되돌리기: 아래 주소를 avatar_url에 다시 넣음 (Storage 파일은 지우지 않음)
update public.profiles set avatar_url = null
where id = 'e8b8239e-cbca-41c0-9245-b4329edfc252'
  and avatar_url = 'https://yoqfswdtfhnrdktgndvk.supabase.co/storage/v1/object/public/avatars/e8b8239e-cbca-41c0-9245-b4329edfc252/23678e83-bce6-4b85-b16d-f8d9f8b5362e.jpg';
