-- 메시지는 받는 사람(1:1)과 방 중 정확히 하나로만 간다 (S-08)
-- dm_insert가 방 메시지에 receiver_id를 같이 채운 행도 허용해서, 방 멤버가 친구가 아니거나 자신을 차단한 사람에게도 익명방 메시지를
-- 보낼 수 있었음(친구·차단 검사는 1:1 갈래에만 있음). 권한 규칙 두 갈래를 고치는 대신 표에 걸어 모든 길을 막음
-- 웹은 늘 하나만 보내고 앱은 이 표에 넣지 않음. 12-31 운영에 어긋난 행 0개(211개 중)
-- 되돌리기: alter table public.direct_messages drop constraint dm_single_target;
alter table public.direct_messages add constraint dm_single_target check (num_nonnulls(receiver_id, room_id) = 1);
