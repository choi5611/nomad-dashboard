-- 댓글 멘션: 닉네임 글자(영문·숫자·_·한글)까지만 이름으로 읽음. "@이름." 처럼 문장부호가 붙어도 알림, 이메일(a@b.com)은 멘션 아님
-- 패턴 외에는 운영 정의 그대로 (create or replace라 권한·트리거 유지)
-- 되돌리기: 패턴을 '@([A-Za-z0-9_.가-힣]+)'로 되돌린 같은 정의를 다시 실행

create or replace function public.notify_on_comment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_notified uuid[] := array[new.author_id];
  v_target uuid;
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
    select p.id from profiles p
    where p.username in (select (regexp_matches(new.content, '(?<![A-Za-z0-9_])@([A-Za-z0-9_가-힣]+)', 'g'))[1])
  loop
    if not v_target = any(v_notified) then
      insert into notifications (receiver_id, sender_id, type, post_id, comment_id)
      values (v_target, new.author_id, 'mention', new.post_id, new.id);
      v_notified := v_notified || v_target;
    end if;
  end loop;

  select author_id into v_target from posts where id = new.post_id;
  if v_target is not null and not v_target = any(v_notified) then
    insert into notifications (receiver_id, sender_id, type, post_id, comment_id)
    values (v_target, new.author_id, 'comment', new.post_id, new.id);
  end if;
  return new;
end $$;
