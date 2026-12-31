-- DB 속도: 자주 거르는 외래키 색인, 정책의 auth.uid()를 줄마다가 아니라 한 번만 계산, room_members 읽기 정책 둘을 하나로.
-- 누가 무엇을 볼 수 있는지는 그대로.

create index if not exists notifications_receiver_id_created_at_idx on public.notifications (receiver_id, created_at desc);
create index if not exists notifications_sender_id_idx on public.notifications (sender_id);
create index if not exists notifications_post_id_idx on public.notifications (post_id);
create index if not exists notifications_comment_id_idx on public.notifications (comment_id);
create index if not exists likes_user_id_created_at_idx on public.likes (user_id, created_at desc);
create index if not exists posts_author_id_created_at_idx on public.posts (author_id, created_at desc);
create index if not exists comments_parent_id_idx on public.comments (parent_id);
create index if not exists friendships_friend_id_idx on public.friendships (friend_id);
create index if not exists room_members_user_id_idx on public.room_members (user_id);
create index if not exists messages_author_id_idx on public.messages (author_id);
create index if not exists direct_messages_receiver_id_idx on public.direct_messages (receiver_id);

-- 읽기 정책이 둘이면 줄마다 둘 다 검사함
drop policy "Enable read for own membership" on public.room_members;
alter policy rm_select_room_members on public.room_members using (
  auth.uid() = user_id
  or (is_room_member(room_id) and exists (select 1 from public.chat_rooms r where r.id = room_members.room_id and not r.is_anonymous))
);

-- auth.uid() → (select auth.uid()): 식은 그대로 두고 감싸기만. 이미 감싼 것은 건너뜀
do $$
declare
  p record;
  v_wrapped constant text := '\(\s*SELECT auth\.uid\(\) AS uid\)';
  v_using text;
  v_check text;
begin
  for p in
    select c.relname, pol.polname, pg_get_expr(pol.polqual, pol.polrelid) as q, pg_get_expr(pol.polwithcheck, pol.polrelid) as c
    from pg_policy pol join pg_class c on c.oid = pol.polrelid
    where c.relnamespace = 'public'::regnamespace
  loop
    v_using := replace(regexp_replace(p.q, v_wrapped, 'auth.uid()', 'g'), 'auth.uid()', '(select auth.uid())');
    v_check := replace(regexp_replace(p.c, v_wrapped, 'auth.uid()', 'g'), 'auth.uid()', '(select auth.uid())');
    if v_using like '%auth.uid()%' then
      execute format('alter policy %I on public.%I using (%s)', p.polname, p.relname, v_using);
    end if;
    if v_check like '%auth.uid()%' then
      execute format('alter policy %I on public.%I with check (%s)', p.polname, p.relname, v_check);
    end if;
  end loop;
end $$;
