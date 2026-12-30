-- 20261230150000_moderation_notice: 운영자가 신고를 처리하면(기각 빼고) 당사자 알림함에 'moderation' 한 줄, 보낸 사람은 비움
--   detail = 지운 것(post·comment·city_message·direct_message·city) / profile·nickname·profile_nickname / suspended
begin;

select tests.create_user('op'), tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave'),
  tests.create_user('gone');
update auth.users set raw_app_meta_data = '{"admin": true}' where id = tests.id('op');
-- 받은 사람의 운영 알림 detail 목록 (가나다순, 한 트랜잭션이라 created_at이 같음 — postgres로 셈)
create function pg_temp.notes(receiver text) returns text language sql as $$
  select coalesce(string_agg(detail, ',' order by detail), '') from public.notifications where receiver_id = tests.id(receiver) and type = 'moderation'
$$;
create function pg_temp.report(kind text, target uuid, reporter text) returns void language plpgsql as $$
begin
  perform tests.login(tests.id(reporter));
  insert into public.reports (target_type, target_id, reason) values (kind, target, 'spam');
  perform tests.logout();
end $$;
create function pg_temp.handle(kind text, target uuid, action text, days int default null) returns void language plpgsql as $$
begin
  perform tests.login(tests.id('op'));
  perform public.admin_handle_report(kind, target, action, days);
  perform tests.logout();
end $$;

insert into posts (id, author_id, city_id, category, content) values
  (tests.id('apost'), tests.id('alice'), 'seoul', 'tip', 'alice 글'),
  (tests.id('bpost'), tests.id('bob'), 'seoul', 'tip', 'bob 광고 글'),
  (tests.id('bpost2'), tests.id('bob'), 'seoul', 'tip', 'bob 또 광고'),
  (tests.id('bpost3'), tests.id('bob'), 'seoul', 'tip', 'bob 괜찮은 글'),
  (tests.id('gpost'), tests.id('gone'), 'seoul', 'tip', '탈퇴할 사람 글');
insert into comments (id, post_id, author_id, content) values (tests.id('bcomment'), tests.id('apost'), tests.id('bob'), 'bob 욕설 댓글');
insert into messages (id, author_id, city_id, content) values (tests.id('bcity'), tests.id('bob'), 'seoul', 'bob 도시 채팅');
insert into direct_messages (id, sender_id, receiver_id, content) values (tests.id('bdm'), tests.id('bob'), tests.id('alice'), 'bob → alice 욕설');
insert into cities (id, name, display_name, lat, lng, timezone, country_code, currency_code, priority, discoverer_id) values
  (tests.id('bcityname'), 'badtown', 'Badtown', 10, 10, 'UTC', 'KR', 'KRW', 3, tests.id('bob'));
-- bob이 운영자를 차단해 둠 — 보낸 사람이 없는 운영 알림은 차단 거르기에 안 걸려야 함
insert into user_blocks (blocker_id, blocked_id) values (tests.id('bob'), tests.id('op'));

-------------------------------------------------------------------------------
-- 지우기: 무엇을 지웠는지, 한 번만, 보낸 사람 없음
-------------------------------------------------------------------------------
select pg_temp.report('post', tests.id('bpost'), 'alice'), pg_temp.report('post', tests.id('bpost'), 'carol');
select pg_temp.handle('post', tests.id('bpost'), 'remove');
select tests.ok(pg_temp.notes('bob') = 'post', '글 지우기 → 작성자에게 post 하나 (신고 두 개여도 한 번)');
select tests.ok((select sender_id is null and not is_read and post_id is null and comment_id is null from notifications where receiver_id = tests.id('bob') and type = 'moderation'),
  '보낸 사람·글 칸 비움, 안 읽음');
select tests.ok(pg_temp.notes('alice') = '' and pg_temp.notes('carol') = '' and pg_temp.notes('op') = '', '신고한 사람·운영자에게는 없음');

-- 기각은 알리지 않음
select pg_temp.report('post', tests.id('bpost3'), 'alice');
select pg_temp.handle('post', tests.id('bpost3'), 'dismiss');
select tests.ok(pg_temp.notes('bob') = 'post', '기각은 알림 없음');

select pg_temp.report('comment', tests.id('bcomment'), 'alice');
select pg_temp.handle('comment', tests.id('bcomment'), 'remove');
select pg_temp.report('city_message', tests.id('bcity'), 'alice');
select pg_temp.handle('city_message', tests.id('bcity'), 'remove');
select pg_temp.report('direct_message', tests.id('bdm'), 'alice');
select pg_temp.handle('direct_message', tests.id('bdm'), 'remove');
select pg_temp.report('city', tests.id('bcityname'), 'alice');
select pg_temp.handle('city', tests.id('bcityname'), 'remove');
select tests.ok(pg_temp.notes('bob') = 'city,city_message,comment,direct_message,post', '댓글·도시 채팅·메시지·도시 지우기도 각각');

-------------------------------------------------------------------------------
-- 사용자 신고: 사진·소개 / 닉네임 / 둘 다 / 정지
-------------------------------------------------------------------------------
delete from notifications where receiver_id = tests.id('bob');
select pg_temp.report('user', tests.id('bob'), 'alice');
select pg_temp.handle('user', tests.id('bob'), 'remove');
select pg_temp.report('user', tests.id('bob'), 'alice');
select pg_temp.handle('user', tests.id('bob'), 'remove_name');
select pg_temp.report('user', tests.id('bob'), 'alice');
select pg_temp.handle('user', tests.id('bob'), 'remove_all');
select tests.ok(pg_temp.notes('bob') = 'nickname,profile,profile_nickname', '사진·소개 → profile, 닉네임 → nickname, 둘 다 → profile_nickname');

-- 글 신고로 정지: 글도 지워지지만 알림은 suspended 하나
delete from notifications where receiver_id = tests.id('bob');
select pg_temp.report('post', tests.id('bpost2'), 'alice');
select pg_temp.handle('post', tests.id('bpost2'), 'suspend', 7);
select tests.ok(not exists (select 1 from posts where id = tests.id('bpost2')), '전제: 정지하면서 글도 지움');
select tests.ok(pg_temp.notes('bob') = 'suspended', '정지 → suspended 하나');
update account_sanctions set lifted_at = now() where user_id = tests.id('bob');
select pg_temp.report('user', tests.id('bob'), 'carol');
select pg_temp.handle('user', tests.id('bob'), 'suspend');
select tests.ok(pg_temp.notes('bob') = 'suspended,suspended', '사용자 신고로 영구 정지 → suspended');

-------------------------------------------------------------------------------
-- 탈퇴한 사람: 알림 없이 처리됨
-------------------------------------------------------------------------------
select pg_temp.report('post', tests.id('gpost'), 'alice');
delete from auth.users where id = tests.id('gone');
select pg_temp.handle('post', tests.id('gpost'), 'remove');
select tests.ok(not exists (select 1 from notifications where receiver_id = tests.id('gone')), '탈퇴한 사람에겐 알림 없이 처리');
select tests.ok(not exists (select 1 from reports where target_id = tests.id('gpost') and resolved_at is null), '신고는 닫힘');

-------------------------------------------------------------------------------
-- 읽기·읽음 표시: 본인만 / 사용자는 못 만듦
-------------------------------------------------------------------------------
select tests.login(tests.id('bob'));
select tests.ok((select count(*) = 2 from notifications where type = 'moderation'), 'bob은 자기 운영 알림을 읽음');
select tests.expect_rows($$update notifications set is_read = true where type = 'moderation'$$, 2);
select tests.ok((select (export_my_data() -> 'notifications' -> 0) ? 'detail'), '내 데이터 내보내기에 detail도');
select tests.expect_error(format($$insert into notifications (receiver_id, sender_id, type, detail) values (%L, null, 'moderation', 'suspended')$$, tests.id('alice')),
  'permission denied');
select tests.logout();
select tests.login(tests.id('alice'));
select tests.ok(not exists (select 1 from notifications where type = 'moderation'), '남의 운영 알림은 안 보임');
select tests.logout();

-------------------------------------------------------------------------------
-- 모양 검사: moderation만 보낸 사람이 비고 detail이 정해진 값, 다른 알림은 지금처럼
-------------------------------------------------------------------------------
select tests.expect_error(format($$insert into notifications (receiver_id, sender_id, type, detail) values (%L, %L, 'moderation', 'post')$$, tests.id('bob'), tests.id('alice')),
  'notifications_moderation_shape');
select tests.expect_error(format($$insert into notifications (receiver_id, sender_id, type, detail) values (%L, null, 'moderation', 'banned')$$, tests.id('bob')),
  'notifications_moderation_shape');
select tests.expect_error(format($$insert into notifications (receiver_id, sender_id, type, detail) values (%L, null, 'moderation', null)$$, tests.id('bob')),
  'notifications_moderation_shape');
select tests.expect_error(format($$insert into notifications (receiver_id, sender_id, type) values (%L, null, 'like')$$, tests.id('bob')),
  'notifications_moderation_shape');
select tests.expect_error(format($$insert into notifications (receiver_id, sender_id, type, detail) values (%L, %L, 'like', 'post')$$, tests.id('bob'), tests.id('alice')),
  'notifications_moderation_shape');
-- 회귀: 좋아요 알림은 그대로 생김
select tests.login(tests.id('dave'));
insert into likes (post_id, user_id) values (tests.id('apost'), tests.id('dave'));
select tests.logout();
select tests.ok((select count(*) = 1 from notifications where receiver_id = tests.id('alice') and type = 'like' and sender_id = tests.id('dave') and detail is null),
  '좋아요 알림은 전처럼');

rollback;
