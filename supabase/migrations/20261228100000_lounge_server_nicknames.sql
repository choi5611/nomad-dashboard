-- 익명 라운지 닉네임을 서버가 (방, 사람)마다 정한다 (todo2 D-01). 브라우저가 보낸 닉네임은 무시하고 덮어쓴다(옛 웹·앱 포함)
-- 한 방 안에서 겹치지 않고(256개가 다 차면 뒤에 번호), 기기와 상관없이 같고, 남이 흉내 낼 수 없다
-- 낱말 번호(nickname_code '형용사.명사[.번호]')도 저장해 화면이 사용자 언어로 그린다. nickname 글자(한국어)는 옛 웹·앱 표시용
-- 낱말 순서는 src/i18n/*/chat.ts의 anonAdjectives·anonNouns와 같아야 함 (src/utils/nicknameUtils.test.ts가 확인)
-- 되돌리기:
--   update public.direct_messages d set nickname = b.nickname, nickname_code = null
--     from private.direct_messages_nickname_d01_20261228 b where d.id = b.id;
--   hide_anonymous_sender는 20261222100000_lounge_owner_privacy.sql의 정의로, my_lounge_nickname·private.lounge_nickname*·nickname_code 삭제,
--   export_my_data는 20261227110000_export_my_data.sql의 정의로
-- TODO(2027-01-11): 문제없으면 백업 private.direct_messages_nickname_d01_20261228 삭제

create table private.lounge_nicknames (
  room_id uuid not null references public.chat_rooms (id) on delete cascade,
  -- 탈퇴하면 사람만 비우고 자리는 남긴다 (새로 온 사람이 탈퇴한 사람의 옛 메시지와 같은 닉네임을 받지 않게)
  user_id uuid references auth.users (id) on delete set null,
  adj smallint not null check (adj between 0 and 15),
  noun smallint not null check (noun between 0 and 15),
  n smallint not null default 0 check (n >= 0),
  created_at timestamptz not null default now(),
  unique (room_id, user_id),
  unique (room_id, adj, noun, n)
);
revoke all on private.lounge_nicknames from public, anon, authenticated;

alter table public.direct_messages
  add column nickname_code text check (nickname_code ~ '^([0-9]|1[0-5])\.([0-9]|1[0-5])(\.[1-9][0-9]*)?$');

create function private.lounge_nickname_text(p_adj int, p_noun int, p_n int) returns text
language sql immutable set search_path = '' as $$
  select (array['용감한', '우아한', '즐거운', '고독한', '창의적인', '열정적인', '평화로운', '빛나는',
                '느긋한', '씩씩한', '다정한', '대담한', '차분한', '명랑한', '자유로운', '부지런한'])[p_adj + 1]
    || ' ' || (array['노마드', '여행자', '방랑자', '탐험가', '가이드', '항해사', '서퍼', '아티스트',
                     '등산가', '사진가', '작가', '개발자', '디자이너', '요리사', '몽상가', '순례자'])[p_noun + 1]
    || case when p_n > 0 then ' ' || (p_n + 1) else '' end
$$;

create function private.lounge_nickname_code(v private.lounge_nicknames) returns text
language sql immutable set search_path = '' as $$
  select concat_ws('.', v.adj, v.noun, nullif(v.n, 0))
$$;
revoke all on function private.lounge_nickname_text(int, int, int), private.lounge_nickname_code(private.lounge_nicknames) from public, anon, authenticated;

-- 이미 있으면 그것, 없으면 비어 있는 조합 중 무작위로 정해 저장. 동시에 같은 조합을 고르면 다시 고름
create function private.lounge_nickname(p_room uuid, p_user uuid) returns private.lounge_nicknames
language plpgsql security definer set search_path = '' as $$
declare
  r private.lounge_nicknames;
  lvl smallint;
begin
  for i in 1..5 loop
    select * into r from private.lounge_nicknames where room_id = p_room and user_id = p_user;
    if found then return r; end if;
    -- 256개 묶음 중 빈자리가 있는 가장 앞 묶음 (탈퇴해도 자리는 남아서 묶음은 앞에서부터 찬다)
    select min(lv) into lvl from generate_series(0, (select coalesce(max(n), 0) + 1 from private.lounge_nicknames where room_id = p_room)) lv
      where (select count(*) from private.lounge_nicknames where room_id = p_room and n = lv) < 256;
    begin
      insert into private.lounge_nicknames (room_id, user_id, adj, noun, n)
      select p_room, p_user, a, b, lvl from generate_series(0, 15) a, generate_series(0, 15) b
      where not exists (select 1 from private.lounge_nicknames x where x.room_id = p_room and x.adj = a and x.noun = b and x.n = lvl)
      order by random() limit 1
      returning * into r;
      if found then return r; end if;
    exception when unique_violation then
      null; -- 같은 사람이 동시에 들어왔거나 같은 조합을 동시에 골랐음 → 처음부터 다시
    end;
  end loop;
  raise exception '라운지 닉네임을 정하지 못함';
end $$;
revoke all on function private.lounge_nickname(uuid, uuid) from public, anon, authenticated;

create or replace function public.hide_anonymous_sender()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v private.lounge_nicknames;
begin
  new.is_anonymous := new.room_id is not null
    and coalesce((select is_anonymous from chat_rooms where id = new.room_id), false);
  if new.is_anonymous then
    new.sender_id := null;
    if auth.uid() is null then
      new.nickname := '익명';
      new.nickname_code := null;
    else
      v := private.lounge_nickname(new.room_id, auth.uid());
      new.nickname := private.lounge_nickname_text(v.adj, v.noun, v.n);
      new.nickname_code := private.lounge_nickname_code(v);
    end if;
  else
    -- 익명이 아닌 메시지는 작성자 프로필 이름으로 보이므로 닉네임을 받지 않음 (탈퇴한 사람 자리에 남이 정한 이름이 뜨지 않게)
    new.nickname := null;
    new.nickname_code := null;
  end if;
  return new;
end $function$;

-- 내 닉네임 (보내기 전에 화면 머리·입력창에 보여 줌). 익명 라운지 멤버가 아니면 null
create function public.my_lounge_nickname(p_room_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_room_member(p_room_id)
     or not coalesce((select is_anonymous from public.chat_rooms where id = p_room_id), false) then
    return null;
  end if;
  return private.lounge_nickname_code(private.lounge_nickname(p_room_id, auth.uid()));
end $$;
revoke all on function public.my_lounge_nickname(uuid) from public, anon;
grant execute on function public.my_lounge_nickname(uuid) to authenticated;

-- 이미 보낸 익명 메시지: 원래 닉네임을 백업한 뒤 실제 작성자별 서버 닉네임으로 (작성자가 탈퇴해 기록이 없는 것은 그대로)
create table private.direct_messages_nickname_d01_20261228 as
  select id, nickname from public.direct_messages where is_anonymous;
revoke all on private.direct_messages_nickname_d01_20261228 from public, anon, authenticated;

do $$
declare
  r record;
  v_updated int;
begin
  for r in select distinct s.room_id, s.sender_id from public.anonymous_message_senders s loop
    perform private.lounge_nickname(r.room_id, r.sender_id);
  end loop;
  update public.direct_messages d
  set nickname = private.lounge_nickname_text(x.adj, x.noun, x.n), nickname_code = private.lounge_nickname_code(x)
  from public.anonymous_message_senders s
  join private.lounge_nicknames x on x.room_id = s.room_id and x.user_id = s.sender_id
  where s.message_id = d.id and d.is_anonymous;
  get diagnostics v_updated = row_count;
  raise notice '라운지 닉네임을 서버 닉네임으로 % 행 (백업 private.direct_messages_nickname_d01_20261228)', v_updated;
end $$;

-- 내 데이터 내보내기에 라운지 닉네임 (나간 라운지도, 방이 남아 있는 동안 자리는 남으므로)
create or replace function public.export_my_data()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'exported_at', now(),
    'account', (select jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at, 'provider', u.raw_app_meta_data ->> 'provider')
                from auth.users u where u.id = v_uid),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = v_uid),
    'posts', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.posts x where x.author_id = v_uid),
    'comments', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.comments x where x.author_id = v_uid),
    'likes', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.likes x where x.user_id = v_uid),
    'visits', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.visits x where x.user_id = v_uid),
    'friendships', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.friendships x
                    where v_uid in (x.user_id, x.friend_id)),
    'city_messages', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.messages x where x.author_id = v_uid),
    'direct_messages', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.direct_messages x
                        where x.sender_id = v_uid or (x.room_id is null and x.receiver_id = v_uid)
                           or x.id in (select a.message_id from public.anonymous_message_senders a where a.sender_id = v_uid)),
    'rooms_created', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.chat_rooms x where x.created_by = v_uid),
    'room_memberships', (select coalesce(jsonb_agg(to_jsonb(x) order by x.joined_at), '[]') from public.room_members x where x.user_id = v_uid),
    'lounge_nicknames', (select coalesce(jsonb_agg(jsonb_build_object('room_id', x.room_id, 'nickname', private.lounge_nickname_text(x.adj, x.noun, x.n),
                           'created_at', x.created_at) order by x.created_at), '[]') from private.lounge_nicknames x where x.user_id = v_uid),
    'blocks', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.user_blocks x where x.blocker_id = v_uid),
    'reports', (select coalesce(jsonb_agg(to_jsonb(x) - 'snapshot' - 'target_user_id' order by x.created_at), '[]') from public.reports x where x.reporter_id = v_uid),
    'notifications', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from public.notifications x where x.receiver_id = v_uid),
    'discovered_cities', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'created_at', x.created_at) order by x.created_at), '[]')
                          from public.cities x where x.discoverer_id = v_uid)
  );
end $$;
