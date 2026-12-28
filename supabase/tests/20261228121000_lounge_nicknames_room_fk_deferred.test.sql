-- 20261228121000_lounge_nicknames_room_fk_deferred: 라운지를 만든 사람이 같은 트랜잭션에서 익명 닉네임을 받고 탈퇴해도 FK 오류 없음
--   탈퇴 연쇄 동작 순서는 FK가 만들어진 순서(트리거 이름)를 따른다. 운영 스키마 덤프로 만든 DB는 "닉네임 자리 user_id 비우기"가
--   "방 삭제"보다 먼저라 걸렸다 → 이 테스트 안에서 두 FK를 다시 만들어 그 순서를 어느 DB에서나 똑같이 만든다 (rollback으로 되돌림)
begin;

alter table private.lounge_nicknames drop constraint lounge_nicknames_user_id_fkey,
  add constraint lounge_nicknames_user_id_fkey foreign key (user_id) references auth.users (id) on delete set null;
alter table public.chat_rooms drop constraint chat_rooms_created_by_fkey,
  add constraint chat_rooms_created_by_fkey foreign key (created_by) references auth.users (id) on delete cascade;
select tests.ok((select min(t.tgname) from pg_trigger t join pg_constraint c on c.oid = t.tgconstraint where c.conname = 'lounge_nicknames_user_id_fkey' and t.tgrelid = 'auth.users'::regclass)
              < (select min(t.tgname) from pg_trigger t join pg_constraint c on c.oid = t.tgconstraint where c.conname = 'chat_rooms_created_by_fkey' and t.tgrelid = 'auth.users'::regclass),
  '준비: 탈퇴 때 닉네임 자리 비우기가 방 삭제보다 먼저 돎 (운영 덤프 DB와 같은 순서)');

-- 라운지 L을 만든 owner와 멤버 m이 익명으로 말함 (자리 2개가 이 트랜잭션에서 생김)
select tests.create_user('owner'), tests.create_user('m');
insert into chat_rooms (name, created_by, is_open, is_anonymous) values ('L', tests.id('owner'), true, true);
insert into room_members (room_id, user_id) values (tests.room('L'), tests.id('owner')), (tests.room('L'), tests.id('m'));
select tests.login(tests.id('owner'));
insert into direct_messages (room_id, content, is_anonymous) values (tests.room('L'), 'o', true);
select tests.login(tests.id('m'));
insert into direct_messages (room_id, content, is_anonymous) values (tests.room('L'), 'm', true);
select tests.logout();
select tests.ok((select count(*) from private.lounge_nicknames where room_id = tests.room('L')) = 2, '자리 2개');

-- 회귀: 방장이 탈퇴(계정 삭제)하면 오류 없이 방과 자리가 같이 지워짐
delete from auth.users where id = tests.id('owner');
select tests.ok(not exists (select 1 from chat_rooms where name = 'L'), '방장 탈퇴로 방이 지워짐');
select tests.ok((select count(*) from private.lounge_nicknames where user_id = tests.id('m')) = 0, '그 방의 자리도 지워짐');

-- 방 FK는 트랜잭션 끝에 검사, 방 삭제 시 자리 삭제는 그대로
select tests.ok((select condeferrable and condeferred and confdeltype = 'c' from pg_constraint where conname = 'lounge_nicknames_room_id_fkey'), '방 FK: 끝에 검사 + on delete cascade');

rollback;
