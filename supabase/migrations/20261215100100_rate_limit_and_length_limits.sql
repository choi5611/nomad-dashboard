-- S-07: 도배 방지(속도 제한)와 길이 제한
-- 속도 제한: 본인 행 개수만 세므로 security invoker로 충분 (service role 등 auth.uid()가 없으면 건너뜀)
-- 길이 제한: not valid = 기존 행은 검사하지 않고 새 INSERT/UPDATE만 검사 (기존 최대 길이는 모두 한도보다 한참 작음)
--           하한(1자 이상)은 두지 않음: 이미지만 올리는 글처럼 본문이 빈 경우가 있을 수 있음
--
-- 되돌리기:
--   drop trigger trg_rl_messages on public.messages; drop trigger trg_rl_posts on public.posts;
--   drop trigger trg_rl_comments on public.comments; drop trigger trg_rl_rooms on public.chat_rooms;
--   drop function public.enforce_rate_limit();
--   alter table public.messages drop constraint messages_len; (posts_len, comments_len, dm_len, rooms_len 도 동일)

create or replace function public.enforce_rate_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_n int;
begin
  if auth.uid() is null then
    return new;
  end if;

  execute format(
    'select count(*) from public.%I where %I = $1 and created_at > now() - $2::interval',
    tg_table_name, tg_argv[0]
  ) into v_n using auth.uid(), tg_argv[2];

  if v_n >= tg_argv[1]::int then
    raise exception 'rate_limited:%', tg_table_name using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists trg_rl_messages on public.messages;
create trigger trg_rl_messages before insert on public.messages
  for each row execute function public.enforce_rate_limit('author_id', '20', '1 minute');

drop trigger if exists trg_rl_posts on public.posts;
create trigger trg_rl_posts before insert on public.posts
  for each row execute function public.enforce_rate_limit('author_id', '10', '1 hour');

drop trigger if exists trg_rl_comments on public.comments;
create trigger trg_rl_comments before insert on public.comments
  for each row execute function public.enforce_rate_limit('author_id', '30', '10 minutes');

drop trigger if exists trg_rl_rooms on public.chat_rooms;
create trigger trg_rl_rooms before insert on public.chat_rooms
  for each row execute function public.enforce_rate_limit('created_by', '5', '1 day');

alter table public.messages        add constraint messages_len check (char_length(content) <= 1000) not valid;
alter table public.direct_messages add constraint dm_len       check (char_length(content) <= 2000) not valid;
alter table public.posts           add constraint posts_len    check (char_length(content) <= 5000) not valid;
alter table public.comments        add constraint comments_len check (char_length(content) <= 1000) not valid;
alter table public.chat_rooms      add constraint rooms_len    check (char_length(name) <= 50 and char_length(coalesce(description, '')) <= 300) not valid;

-- shortcut: direct_messages는 익명 행의 sender_id가 null이라 속도 제한을 걸지 않음, 익명 라운지 도배가 문제되면 anonymous_message_senders 기준 전용 함수로 확장
