-- 한글 호칭·조사가 붙은 멘션도 알림 (todo2 D-81): "@minho님", "@민호야", "@민호님이"
--   정확히 맞는 닉네임이 있으면 그 사람. 없으면 뒤에 남는 글자가 정해진 호칭(님·씨)·조사일 때만 앞부분 닉네임에게 (가장 긴 앞부분부터)
--   아무 앞부분이나 맞추면 "@notion"이 "no"에게, "@민호네집"이 "민호"에게 가서 정해진 글자만 뗀다
--   화면 강조(src/utils/mention.ts)도 같은 목록을 쓰되, 닉네임 목록을 몰라 호칭(님·씨)으로 시작하는 꼬리만 뗀다
-- 되돌리기: notify_on_comment를 20261224110000_dm_room_rate_limits.sql 3번 정의로, drop function private.mention_target(text);

create function private.mention_target(tok text) returns uuid
language sql stable set search_path = '' as $$
  select p.id
  from generate_series(char_length(tok), 2, -1) k
  join public.profiles p on p.username = left(tok, k)
  where k = char_length(tok)
     or substr(tok, k + 1) ~ '^(님|씨)?(은|는|이|가|을|를|의|도|에|에게|한테|께|께서|아|야|이랑|랑|하고|과|와)?$'
  order by k desc
  limit 1
$$;
revoke all on function private.mention_target(text) from public, anon, authenticated;

-- 멘션 대상만 mention_target으로 (나머지는 20261224110000 정의 그대로: 답글·멘션 5명까지·글 작성자, 한 사람에게 한 번)
create or replace function public.notify_on_comment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_notified uuid[] := array[new.author_id];
  v_target uuid;
  v_mentions int := 0;
begin
  if new.parent_id is not null then
    select author_id into v_target from comments where id = new.parent_id;
    if v_target is not null and not v_target = any(v_notified) then
      insert into notifications (receiver_id, sender_id, type, post_id, comment_id)
      values (v_target, new.author_id, 'reply', new.post_id, new.id);
      v_notified := v_notified || v_target;
    end if;
  end if;

  for v_target in
    select t.id from (
      select private.mention_target(u.tok) as id, min(u.pos) as pos
      from (
        select m[1] as tok, i as pos
        from regexp_matches(new.content, '(?<![A-Za-z0-9_])@([A-Za-z0-9_가-힣]+)', 'g') with ordinality as r(m, i)
      ) u
      group by 1
    ) t
    where t.id is not null
    order by t.pos
  loop
    exit when v_mentions >= 5;
    if not v_target = any(v_notified) then
      insert into notifications (receiver_id, sender_id, type, post_id, comment_id)
      values (v_target, new.author_id, 'mention', new.post_id, new.id);
      v_notified := v_notified || v_target;
      v_mentions := v_mentions + 1;
    end if;
  end loop;

  select author_id into v_target from posts where id = new.post_id;
  if v_target is not null and not v_target = any(v_notified) then
    insert into notifications (receiver_id, sender_id, type, post_id, comment_id)
    values (v_target, new.author_id, 'comment', new.post_id, new.id);
  end if;
  return new;
end $$;
