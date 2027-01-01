-- 20270101150000_friend_request_limit: 친구 요청은 보낸 사람마다 한 시간 30개, 지운 요청도 셈, 받은 요청 수락·거절은 안 셈
--   이 트랜잭션 안에서는 now()가 하나라 창은 postgres로 created_at을 옮겨 시험함
begin;
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol'), tests.create_user('dave');
select tests.create_user('u' || i) from generate_series(1, 35) i;

-- 30개까지 되고 31번째는 막힘. 여러 명을 한 번에 넣어도 같음
select tests.login(tests.id('alice'));
insert into friendships (user_id, friend_id) select tests.id('alice'), tests.id('u' || i) from generate_series(1, 30) i;
select tests.expect_error($$insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('u31'))$$, 'rate_limited:friendships');
-- 막혀야 함: 취소해서 자리를 만들어도, 상대가 거절해도
delete from friendships where friend_id in (tests.id('u1'), tests.id('u2'));
select tests.expect_error($$insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('u1'))$$, 'rate_limited:friendships');
select tests.login(tests.id('u3'));
delete from friendships where user_id = tests.id('alice');
select tests.login(tests.id('alice'));
select tests.expect_error($$insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('u32'))$$, 'rate_limited:friendships');
select tests.logout();
select tests.ok((select count(*) from friendships where user_id = tests.id('alice')) = 27
  and (select count(*) from private.rate_limit_gone where user_id = tests.id('alice') and kind = 'friendships') = 3, '남은 27 + 지운 3 = 30');
select tests.ok(not exists (select 1 from private.rate_limit_gone where user_id = tests.id('u3')), '거절한 사람의 수에는 안 들어감');

select tests.login(tests.id('dave'));
select tests.expect_error($$insert into friendships (user_id, friend_id) select tests.id('dave'), tests.id('u' || i) from generate_series(1, 31) i$$, 'rate_limited:friendships');
select tests.logout();

-- 되어야 함: 한도가 찬 사람도 받은 요청은 수락·거절하고, 남은 서로 영향 없음
select tests.login(tests.id('bob'));
insert into friendships (user_id, friend_id) values (tests.id('bob'), tests.id('alice'));
select tests.login(tests.id('carol'));
insert into friendships (user_id, friend_id) values (tests.id('carol'), tests.id('alice'));
select tests.login(tests.id('alice'));
select tests.expect_rows($$update friendships set status = 'accepted' where user_id = tests.id('bob')$$, 1);
select tests.expect_rows($$delete from friendships where user_id = tests.id('carol')$$, 1);
select tests.logout();

-- 엣지: 한 시간이 지난 요청은 안 셈 (남은 것 하나, 지운 것 하나 → 두 자리)
update friendships set created_at = now() - interval '1 hour' where user_id = tests.id('alice') and friend_id = tests.id('u4');
update private.rate_limit_gone set created_at = now() - interval '1 hour' where ctid = (select min(ctid) from private.rate_limit_gone where user_id = tests.id('alice') and kind = 'friendships');
select tests.login(tests.id('alice'));
insert into friendships (user_id, friend_id) select tests.id('alice'), tests.id('u' || i) from generate_series(33, 34) i;
select tests.expect_error($$insert into friendships (user_id, friend_id) values (tests.id('alice'), tests.id('u35'))$$, 'rate_limited:friendships');
select tests.logout();

-- 엣지: 탈퇴(계정 삭제)는 막히지 않고 기록도 남지 않음
delete from auth.users where id = tests.id('alice');
select tests.ok(not exists (select 1 from private.rate_limit_gone where user_id = tests.id('alice')), '탈퇴하면 기록 없음');
rollback;
