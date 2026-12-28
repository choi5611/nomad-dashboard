-- 도시 채팅 실시간을 방(도시·채널)마다의 비공개 Broadcast 토픽으로 (지금까지는 Postgres Changes로 모든 도시의 메시지를 모든 시청자가 받고 브라우저가 걸렀음)
--   Postgres Changes는 이벤트마다 구독자 수만큼 권한 검사를 DB 한 스레드에서 해 시청자 × 메시지로 부하가 늚 → DB가 메시지마다 한 번 'city:<도시>:<채널>'로 보냄
--   웹(useCityChat)은 자기 방 토픽만 구독. 앱(nomad-app)은 아직 Postgres Changes를 써서 messages는 supabase_realtime에 그대로, SELECT 정책도 그대로
--   메시지는 모두 공개(SELECT using true)라 행 전체를 실어도 새로 드러나는 것은 없음
-- 붐비는 방의 느린 모드: 최근 10초에 10개 이상이면 한 사람이 10초에 한 번 (웹은 'slow_mode'를 안내 문구로)

-- 1. 보내기: 메시지 저장(INSERT)·삭제(delete_own_message가 deleted_at을 채움)를 그 방 토픽으로
--   realtime.send는 실패해도 경고만 남겨 메시지 저장을 막지 않음. 정의자(postgres, BYPASSRLS) 권한이라 아래처럼 쓰기 정책이 없어도 보내짐
create function private.broadcast_city_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(to_jsonb(new), lower(tg_op), 'city:' || new.city_id || ':' || new.channel, true);
  return null;
end $$;
revoke all on function private.broadcast_city_message() from public, anon, authenticated;

create trigger trg_broadcast_messages after insert or update of deleted_at on public.messages
  for each row execute function private.broadcast_city_message();

-- 2. 받기: 'city:' 토픽 비공개 채널에 로그인 여부와 상관없이 들어올 수 있음 (Realtime이 들어올 때 realtime.topic을 채널 이름으로 두고 확인)
--   쓰기(INSERT) 정책은 일부러 없음: 브라우저가 이 토픽으로 가짜 메시지를 보낼 수 없게
create policy city_chat_broadcast_read on realtime.messages for select to anon, authenticated
  using (realtime.messages.extension = 'broadcast' and (select realtime.topic()) like 'city:%');

-- 3. 느린 모드: 같은 도시·채널에 최근 10초 메시지가 10개 이상이고, 이 사람이 그 방에 10초 안에 이미 보냈으면 막음
--   서비스 키·대시보드(auth.uid() 없음)는 건너뜀. 지운 메시지도 셈(행이 남음, 속도 제한과 같게)
--   이름 순서로 trg_rl_messages(속도 제한) 다음에 돎: 그쪽이 잡는 사람별 잠금 덕에 같은 사람의 동시 전송도 앞 전송을 보고 판단함
create function private.city_chat_slow_mode() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if (select count(*) from (
        select 1 from public.messages m
        where m.city_id = new.city_id and m.channel = new.channel and m.created_at > now() - interval '10 seconds'
        limit 10) busy) >= 10
     and exists (
        select 1 from public.messages m
        where m.city_id = new.city_id and m.channel = new.channel and m.author_id = new.author_id
          and m.created_at > now() - interval '10 seconds') then
    raise exception 'slow_mode' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.city_chat_slow_mode() from public, anon, authenticated;

create trigger trg_slow_mode_messages before insert on public.messages
  for each row execute function private.city_chat_slow_mode();

-- 되돌리기 (웹을 먼저 Postgres Changes 구독으로 되돌린 뒤):
--   drop trigger trg_slow_mode_messages on public.messages; drop function private.city_chat_slow_mode();
--   drop policy city_chat_broadcast_read on realtime.messages;
--   drop trigger trg_broadcast_messages on public.messages; drop function private.broadcast_city_message();
