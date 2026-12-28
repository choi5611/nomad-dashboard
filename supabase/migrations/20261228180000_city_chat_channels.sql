-- 붐비는 도시 채팅을 채널로 나눔 (todo C29 3단계): 한 채널이 정원(웹 useCityChat CHANNEL_CAP)을 넘으면 다음에 들어오는 사람은 다음 채널
-- 기본값 1: 채널을 모르는 앱(nomad-app)이 보내는 메시지·지금까지의 메시지는 1번 채널 (앱은 아직 모든 채널을 한 방으로 읽음)
-- 범위 1~50은 웹 useCityChat MAX_CHANNEL과 같게. 바꾸는 것은 막힘(messages에 UPDATE 정책 없음, 삭제는 delete_own_message 함수만)
-- 되돌리기: drop index public.messages_city_channel_created_idx; alter table public.messages drop column channel;
alter table public.messages
  add column channel smallint not null default 1
  constraint messages_channel_range check (channel between 1 and 50);

-- 채팅 기록: 도시·채널의 최신순 (지금까지 messages에는 기본 키 말고 인덱스가 없었음)
create index messages_city_channel_created_idx on public.messages (city_id, channel, created_at desc);

-- 쓰기는 열마다 허용 (20261221230000_restrict_insert_columns)
grant insert (channel) on table public.messages to authenticated;
