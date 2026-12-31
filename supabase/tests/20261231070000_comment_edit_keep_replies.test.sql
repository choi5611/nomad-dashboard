-- 20261231070000_comment_edit_keep_replies: 내 댓글의 내용만 고침, 댓글을 지워도 답글은 남음
begin;
select tests.create_user(n) from unnest(array['me', 'other', 'bad', 'owner', 'gone']) n;
insert into public.posts (id, author_id, city_id, category, content) values
  (tests.id('p1'), tests.id('owner'), 'seoul', 'tip', 'post'), (tests.id('p2'), tests.id('owner'), 'seoul', 'tip', 'post2');
insert into public.comments (id, post_id, author_id, content) values
  (tests.id('c1'), tests.id('p1'), tests.id('me'), 'before'), (tests.id('c2'), tests.id('p1'), tests.id('bad'), 'bad comment'),
  (tests.id('c3'), tests.id('p1'), tests.id('gone'), 'leaving');

-- 신고한 뒤 고쳐도 신고에는 원래 내용. 막혀야 함: 남의 댓글(0행), 비로그인
select tests.login(tests.id('other'));
insert into public.reports (target_type, target_id, reason) values ('comment', tests.id('c1'), 'spam');
select tests.expect_rows($$update public.comments set content = 'hacked' where id = tests.id('c1')$$, 0);
select tests.logout(); select tests.login_anon();
select tests.expect_error($$update public.comments set content = 'hacked' where id = tests.id('c1')$$, '42501');
select tests.logout();

select tests.login(tests.id('me'));
select tests.expect_rows($$update public.comments set content = 'before' where id = tests.id('c1')$$, 1);
select tests.ok((select edited_at is null from public.comments where id = tests.id('c1')), '바뀐 것이 없으면 수정됨이 아님');
select tests.expect_rows($$update public.comments set content = 'after' where id = tests.id('c1')$$, 1);
select tests.ok((select content = 'after' and edited_at = now() from public.comments where id = tests.id('c1')), '내용과 고친 시각');
-- 막혀야 함: 다른 칸, 빈 댓글, 한도 넘는 길이
select tests.expect_error(format('update public.comments set %s where id = tests.id(%L)', s, 'c1'), '42501')
  from unnest(array['edited_at = null', 'created_at = now()', 'author_id = tests.id($$other$$)', 'post_id = tests.id($$p2$$)', 'parent_id = null', 'xp_awarded = 5']) s;
select tests.expect_error($$insert into public.comments (post_id, author_id, content, edited_at) values (tests.id('p1'), tests.id('me'), 'x', now())$$, '42501');
select tests.expect_error($$update public.comments set content = E' \n ' where id = tests.id('c1')$$, 'empty_comment');
select tests.expect_error($$update public.comments set content = repeat('a', 1001) where id = tests.id('c1')$$, '23514');
select tests.logout();
select tests.ok((select snapshot::text like '%before%' and snapshot::text not like '%after%' from public.reports where target_id = tests.id('c1')), '신고에는 고치기 전 내용');

-- 막혀야 함: 이용 정지 중
insert into public.account_sanctions (user_id, reason) values (tests.id('bad'), 'spam');
select tests.login(tests.id('bad'));
select tests.expect_error($$update public.comments set content = 'edited while suspended' where id = tests.id('c2')$$, 'suspended');
select tests.logout();

-- 답글: 부모를 지워도 남의 답글은 남고, 남은 답글 아래에 이어 달 수 있음
select tests.login(tests.id('other'));
insert into public.comments (post_id, author_id, content, parent_id) values
  (tests.id('p1'), tests.id('other'), 'reply', tests.id('c1')), (tests.id('p1'), tests.id('other'), 'reply2', tests.id('c3'));
select tests.logout(); select tests.login(tests.id('me'));
select tests.expect_rows($$delete from public.comments where id = tests.id('c1')$$, 1);
select tests.ok(not exists (select 1 from public.comments where id = tests.id('c1')), '지운 댓글은 완전히 없어짐');
select tests.ok((select parent_id = tests.id('c1') from public.comments where content = 'reply'), '남의 답글은 남음');
select tests.expect_rows($$insert into public.comments (post_id, author_id, content, parent_id) values (tests.id('p1'), tests.id('me'), 'next reply', tests.id('c1'))$$, 1);
select tests.expect_error($$insert into public.comments (post_id, author_id, content, parent_id) values (tests.id('p2'), tests.id('me'), 'wrong post', tests.id('c1'))$$, '23503');
select tests.logout();
-- 탈퇴(계정 삭제)해도 남의 답글은 남음
delete from auth.users where id = tests.id('gone');
select tests.ok(not exists (select 1 from public.comments where id = tests.id('c3')) and exists (select 1 from public.comments where content = 'reply2'), '탈퇴 → 그 사람 댓글만 없어짐');
-- 운영자가 지워도
insert into public.comments (id, post_id, author_id, content) values (tests.id('c4'), tests.id('p1'), tests.id('other'), 'abuse');
insert into public.comments (post_id, author_id, content, parent_id) values (tests.id('p1'), tests.id('me'), 'reply4', tests.id('c4'));
select private.admin_remove_target('comment', tests.id('c4'));
select tests.ok(not exists (select 1 from public.comments where id = tests.id('c4')) and exists (select 1 from public.comments where content = 'reply4'), '운영자 삭제 → 그 댓글만');

-- 막혀야 함: 글쓴이가 나를 차단한 뒤 예전 댓글 고치기
insert into public.comments (id, post_id, author_id, content) values (tests.id('c5'), tests.id('p1'), tests.id('me'), 'old');
insert into public.user_blocks (blocker_id, blocked_id) values (tests.id('owner'), tests.id('me'));
select tests.login(tests.id('me'));
select tests.expect_error($$update public.comments set content = 'still talking to you' where id = tests.id('c5')$$, '42501');
select tests.logout();

-- 글을 지우면 부모가 없는 답글까지 모두 지워짐
delete from public.posts where id = tests.id('p1');
select tests.ok(not exists (select 1 from public.comments where post_id = tests.id('p1')), '글 삭제 → 댓글 모두 삭제');
rollback;
