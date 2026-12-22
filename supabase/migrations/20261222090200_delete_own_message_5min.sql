-- C11: 보낸 지 5분 안이면 본인 메시지를 모두에게서 삭제 (DM·실명 그룹·익명 라운지 = direct_messages, 도시 채팅 = messages)
-- 소프트 삭제: 행은 남기고 deleted_at을 채우며 원문은 지운다(되살릴 수 없음). 그 자리엔 '삭제된 메시지입니다'가 남는다
-- content를 빈 값 대신 표시 문구로 바꾸는 이유: deleted_at을 모르는 옛 앱(서비스 워커 캐시)과 방 목록 미리보기도 원문 대신 이 문구를 보여 주게
--   (content not null·길이 check·[SYSTEM] 접두 차단 트리거와 충돌 없음. 같은 문구를 직접 보낸 메시지와는 deleted_at으로 구분)
-- 바꾸는 길은 이 함수뿐 (두 테이블에 UPDATE·DELETE 정책은 여전히 없음). 두 테이블의 UPDATE에 반응하는 트리거는 [SYSTEM] 접두 검사뿐이고
--   XP·속도 제한·알림 트리거는 INSERT 전용이라 삭제로 지급·차감·알림이 생기지 않음 (2026-12-22 운영 확인)
-- 실시간: 두 테이블 모두 supabase_realtime에 있어 UPDATE 이벤트로 다른 사람 화면에도 반영됨
--
-- 되돌리기 (지운 원문은 돌아오지 않음, 이미 지운 메시지는 표시 문구가 일반 메시지처럼 남음):
--   drop function public.delete_own_message(uuid);
--   alter table public.direct_messages drop column deleted_at;
--   alter table public.messages drop column deleted_at;

alter table public.direct_messages add column if not exists deleted_at timestamptz;
alter table public.messages add column if not exists deleted_at timestamptz;

-- 오류: not_your_message(없는 메시지 포함) / already_deleted / delete_window_expired
create or replace function public.delete_own_message(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_table text;
  v_owner uuid;
  v_created_at timestamptz;
  v_deleted_at timestamptz;
begin
  -- 익명 라운지 메시지는 sender_id가 비어 있어 실제 작성자 기록(anonymous_message_senders)으로 본인 확인
  select 'direct_messages', coalesce(m.sender_id, s.sender_id), m.created_at, m.deleted_at
    into v_table, v_owner, v_created_at, v_deleted_at
    from direct_messages m
    left join anonymous_message_senders s on s.message_id = m.id
    where m.id = p_id
    for update of m;
  if not found then
    select 'messages', author_id, created_at, deleted_at
      into v_table, v_owner, v_created_at, v_deleted_at
      from messages
      where id = p_id
      for update;
  end if;

  -- 없는 메시지와 남의 메시지는 같은 오류 (남의 메시지 id가 있는지 알려 주지 않게)
  if (v_owner = auth.uid()) is not true then
    raise exception 'not_your_message' using errcode = '42501';
  end if;
  if v_deleted_at is not null then
    raise exception 'already_deleted' using errcode = 'P0001';
  end if;
  if (v_created_at > now() - interval '5 minutes') is not true then
    raise exception 'delete_window_expired' using errcode = 'P0001';
  end if;

  if v_table = 'direct_messages' then
    update direct_messages set deleted_at = now(), content = '삭제된 메시지입니다' where id = p_id;
  else
    update messages set deleted_at = now(), content = '삭제된 메시지입니다' where id = p_id;
  end if;
end $$;

-- public 스키마 기본 권한이 anon에도 실행을 주므로 직접 회수
revoke execute on function public.delete_own_message(uuid) from public, anon;
grant execute on function public.delete_own_message(uuid) to authenticated;
