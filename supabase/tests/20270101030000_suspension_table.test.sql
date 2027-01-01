-- 20270101030000_suspension_table: 정지 중 되는 것·안 되는 것을 표 한 곳에서 확인 (행동 한 가지 = 한 줄)
--   기준: 남에게 닿는 새 행동은 막고, 내 것을 지우거나 내 기록만 남기는 것은 허용. 새 쓰기 기능을 넣으면 여기에도 한 줄
begin;
select tests.create_user(n) from unnest(array['bad', 'good', 'al', 'carol', 'dan', 'qa', 'past', 'lifted']) n;
update public.profiles set country_code = 'KR' where id in (tests.id('bad'), tests.id('good'));
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values
  ('sus-seoul', 'Sus Seoul', 37.6, 127.0, 'Asia/Seoul', 'KR', 'KRW');
insert into public.posts (id, author_id, city_id, category, content) values (tests.id('alpost'), tests.id('al'), 'sus seoul', 'tip', 'al 글');
insert into public.chat_rooms (id, name, created_by, is_open, is_anonymous) values (tests.id('lounge'), '라운지', tests.id('al'), true, true);

-- 정지된 사람(bad)과 안 된 사람(good)에게 같은 준비물
create function pg_temp.kit(w text) returns void language plpgsql as $$
begin
  insert into public.friendships (user_id, friend_id, status) values (tests.id('al'), tests.id(w), 'accepted'), (tests.id('carol'), tests.id(w), 'pending'), (tests.id('dan'), tests.id(w), 'pending');
  insert into public.posts (id, author_id, city_id, category, content) values (tests.id(w || 'post'), tests.id(w), 'sus seoul', 'tip', '내 글'), (tests.id(w || 'post2'), tests.id(w), 'sus seoul', 'tip', '내 글2');
  insert into public.comments (id, post_id, author_id, content) values (tests.id(w || 'cm'), tests.id('alpost'), tests.id(w), '내 댓글');
  insert into public.messages (id, author_id, city_id, content) values (tests.id(w || 'msg'), tests.id(w), 'sus seoul', '내 채팅');
  insert into public.chat_rooms (id, name, created_by, is_open, is_anonymous) values (tests.id(w || 'room'), '내 방', tests.id(w), false, false);
  insert into public.room_members (room_id, user_id) values (tests.id(w || 'room'), tests.id(w));
end $$;
select pg_temp.kit('bad'), pg_temp.kit('good');
insert into public.account_sanctions (user_id, reason) values (tests.id('bad'), 'spam');

-- 표: {w} = 하는 사람 이름, blocked = 정지 중 막혀야 하는가
create temp table rules (action text, blocked boolean, sql text) on commit drop;
grant select on rules to authenticated;
insert into rules values
  -- 남에게 닿는 새 행동: 막힘
  ('글 쓰기', true, $$insert into public.posts (author_id, city_id, category, content) values (tests.id('{w}'), 'sus seoul', 'tip', 'x')$$),
  ('글 고치기', true, $$update public.posts set content = 'y' where id = tests.id('{w}post')$$),
  ('댓글 쓰기', true, $$insert into public.comments (post_id, author_id, content) values (tests.id('alpost'), tests.id('{w}'), 'x')$$),
  ('댓글 고치기', true, $$update public.comments set content = 'y' where id = tests.id('{w}cm')$$),
  ('도시 채팅', true, $$insert into public.messages (author_id, city_id, content) values (tests.id('{w}'), 'sus seoul', 'x')$$),
  ('1:1 메시지', true, $$insert into public.direct_messages (sender_id, receiver_id, content, is_anonymous) values (tests.id('{w}'), tests.id('al'), 'x', false)$$),
  ('좋아요', true, $$insert into public.likes (user_id, post_id) values (tests.id('{w}'), tests.id('alpost'))$$),
  ('친구 요청 보내기', true, $$insert into public.friendships (user_id, friend_id) values (tests.id('{w}'), tests.id('qa'))$$),
  ('친구 요청 수락', true, $$update public.friendships set status = 'accepted' where user_id = tests.id('carol') and friend_id = tests.id('{w}')$$),
  ('방 이름 바꾸기', true, $$update public.chat_rooms set name = 'y' where id = tests.id('{w}room')$$),
  ('방에 초대', true, $$insert into public.room_members (room_id, user_id) values (tests.id('{w}room'), tests.id('al'))$$),
  ('방 만들기', true, $$insert into public.chat_rooms (name, created_by, is_open, is_anonymous) values ('x', tests.id('{w}'), false, false)$$),
  ('소개 바꾸기', true, $$update public.profiles set bio = 'y' where id = tests.id('{w}')$$),
  ('닉네임 바꾸기', true, $$update public.profiles set username = 'new_{w}' where id = tests.id('{w}')$$),
  ('도시 등록 (첫 글·채팅 직전)', true, $$select public.register_city('Newtown {w}', case '{w}' when 'bad' then 5 else 6 end, 5, 'KR', 'Asia/Seoul', 'KRW')$$),
  ('도시 건의', true, $$select public.suggest_city('Nowhere {w}', 1, 1, 'KR', 'Asia/Seoul', 'KRW')$$),
  -- 내 기록만 남기거나, 내 것을 지우거나, 나를 지키는 것: 됨
  ('방문 인증', false, $$insert into public.visits (user_id, city_id) values (tests.id('{w}'), 'sus seoul')$$),
  ('화면 언어', false, $$update public.profiles set locale = 'en' where id = tests.id('{w}')$$),
  ('라운지에 들어가기', false, $$insert into public.room_members (room_id, user_id) values (tests.id('lounge'), tests.id('{w}'))$$),
  ('친구 요청 거절', false, $$delete from public.friendships where user_id = tests.id('dan') and friend_id = tests.id('{w}')$$),
  ('신고', false, $$insert into public.reports (target_type, target_id, reason) values ('post', tests.id('alpost'), 'spam')$$),
  ('차단', false, $$insert into public.user_blocks (blocked_id) values (tests.id('qa'))$$),
  ('내 글 지우기', false, $$delete from public.posts where id = tests.id('{w}post2')$$),
  ('내 댓글 지우기', false, $$delete from public.comments where id = tests.id('{w}cm')$$);

-- 한 줄씩 실행: OK(1줄 이상 바뀜) / 막힌 까닭. 0줄은 막힌 것도 된 것도 아니므로 따로 적음
create function pg_temp.try(q text) returns text language plpgsql as $$
declare n int;
begin
  execute q; get diagnostics n = row_count;
  return case when n > 0 then 'OK' else '0줄' end;
exception when others then return sqlerrm;
end $$;

select tests.login(tests.id('good'));
select tests.ok(r = 'OK', '정지 아님 → 됨: ' || action || ' (' || r || ')') from (select action, pg_temp.try(replace(sql, '{w}', 'good')) r from rules) x;
select tests.login(tests.id('bad'));
select tests.ok(r = case when blocked then 'suspended' else 'OK' end, '정지 중 ' || case when blocked then '막힘' else '됨' end || ': ' || action || ' (' || r || ')')
  from (select action, blocked, pg_temp.try(replace(sql, '{w}', 'bad')) r from rules) x;
select tests.logout();
select tests.ok((select status = 'pending' from public.friendships where user_id = tests.id('carol') and friend_id = tests.id('bad')), '막힌 수락은 그대로 대기');
select tests.ok((select xp from public.profiles where id = tests.id('bad')) >= 50, '정지 중 방문 인증도 경험치를 받음');

-- 정지 검사가 달린 표: 새 쓰기 표를 만들면 위 표에 한 줄을 더하고 여기도 고침
select tests.ok((select array_agg(distinct tgrelid::regclass::text order by tgrelid::regclass::text) from pg_trigger where tgname = 'trg_guard_suspended')
  = array['chat_rooms', 'cities', 'city_suggestions', 'comments', 'direct_messages', 'friendships', 'likes', 'messages', 'posts', 'profiles', 'room_members'], '정지 검사가 달린 표');

-- 랭킹: 정지 중(bad)·QA 제외, 끝난 정지·풀린 정지는 나옴. 검색 목록에는 정지 중인 사람도 그대로
update public.profiles set is_test = true, xp = 90000 where id = tests.id('qa');
update public.profiles set xp = 80000 where id = tests.id('bad');
update public.profiles set xp = 70000 where id = tests.id('past');
update public.profiles set xp = 60000 where id = tests.id('lifted');
insert into public.account_sanctions (user_id, reason, created_at, ends_at) values (tests.id('past'), 'spam', now() - interval '2 days', now() - interval '1 day');
insert into public.account_sanctions (user_id, reason, lifted_at) values (tests.id('lifted'), 'spam', now());
select tests.login_anon();
select tests.ok((select (array_agg(id))[1:2] = array[tests.id('past'), tests.id('lifted')] from public.get_leaderboard()), '비로그인 랭킹: 끝나거나 풀린 정지는 나오고 경험치 순');
select tests.ok(not exists (select 1 from public.get_leaderboard() where id in (tests.id('bad'), tests.id('qa'))), '랭킹: 정지 중·QA 없음');
select tests.ok(exists (select 1 from public.listed_profiles where id = tests.id('bad')), '검색 목록: 정지 중인 사람도 있음');
select tests.expect_error($$select * from public.account_sanctions$$, '42501');
select tests.logout();
select tests.create_user('m' || g) from generate_series(1, 101) g;
select tests.ok((select count(*) = 100 from public.get_leaderboard()), '랭킹은 100명까지');

-- 1년 지난 신고는 새 신고가 없어도 매일 핑 때 지워짐
update public.reports set created_at = now() - interval '366 days' where reporter_id = tests.id('good');
insert into public.keep_alive (id) values (1) on conflict do nothing;
update public.keep_alive set pinged_at = now() where id = 1;
select tests.ok(not exists (select 1 from public.reports where reporter_id = tests.id('good')), '핑: 1년 지난 신고 지움');
select tests.ok(exists (select 1 from public.reports where reporter_id = tests.id('bad')), '핑: 최근 신고는 남음');
-- 정리가 실패해도 핑은 됨
alter table public.reports rename to reports_moved;
select tests.expect_rows($$update public.keep_alive set pinged_at = now() where id = 1$$, 1);
rollback;
