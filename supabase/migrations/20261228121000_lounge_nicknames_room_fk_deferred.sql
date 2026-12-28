-- 익명 닉네임 자리(private.lounge_nicknames)의 방 FK를 트랜잭션 끝에 검사 (20261228100000 보완)
--   방을 만든 사람이 같은 트랜잭션에서 닉네임을 받고 탈퇴하면, 탈퇴 연쇄 동작 순서에 따라
--   "자리 user_id 비우기(UPDATE) → 그 행의 방 FK 다시 검사" 사이에 방이 먼저 지워져 FK 위반이 났다 (같은 트랜잭션에서 넣은 행만 다시 검사함).
--   검사를 끝으로 미루면 그때는 방과 함께 자리 행도 지워져 있어 건너뜀. 방 삭제 시 자리 삭제(on delete cascade)는 그대로 즉시
--   운영 탈퇴는 자리가 이전 트랜잭션에서 생겨 다시 검사하지 않아 영향 없었음(확인). 테스트 DB(운영 스키마 덤프)는 한 트랜잭션이라 걸림
-- 되돌리기: alter table private.lounge_nicknames alter constraint lounge_nicknames_room_id_fkey not deferrable;

alter table private.lounge_nicknames alter constraint lounge_nicknames_room_id_fkey deferrable initially deferred;
