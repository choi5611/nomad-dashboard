-- 20261231060000_post_edit: 내 글의 내용·카테고리만 고치고, 고친 시각은 서버가 적음
begin;
select tests.create_user(n) from unnest(array['me', 'other', 'bad']) n;
insert into public.posts (id, author_id, city_id, category, content) values
  (tests.id('p1'), tests.id('me'), 'seoul', 'experience', 'before'),
  (tests.id('p2'), tests.id('bad'), 'seoul', 'experience', 'bad post');

-- 신고한 뒤 고쳐도 신고에는 원래 내용
select tests.login(tests.id('other'));
insert into public.reports (target_type, target_id, reason) values ('post', tests.id('p1'), 'spam');
-- 막혀야 함: 남의 글(0행), 비로그인
select tests.expect_rows($$update public.posts set content = 'hacked' where id = tests.id('p1')$$, 0);
select tests.logout(); select tests.login_anon();
select tests.expect_error($$update public.posts set content = 'hacked' where id = tests.id('p1')$$, '42501');
select tests.logout();

select tests.login(tests.id('me'));
select tests.ok((select edited_at is null from public.posts where id = tests.id('p1')), '새 글은 수정됨이 아님');
select tests.expect_rows($$update public.posts set content = 'before', category = 'experience' where id = tests.id('p1')$$, 1);
select tests.ok((select edited_at is null from public.posts where id = tests.id('p1')), '바뀐 것이 없으면 수정됨이 아님');
select tests.expect_rows($$update public.posts set content = 'after', category = 'tip' where id = tests.id('p1')$$, 1);
select tests.ok((select content = 'after' and category = 'tip' and edited_at = now() and city_id = 'seoul' from public.posts where id = tests.id('p1')), '내용·카테고리·고친 시각');
select tests.ok((select edited_at = now() and author_username is not null and content = 'after' from public.searchable_posts where id = tests.id('p1')), '목록 뷰에도');
select tests.ok((select edited_at = now() from public.get_feed(p_city => 'seoul') where id = tests.id('p1')), '추천 피드에도');
select tests.ok((select edited_at is null from public.get_feed(p_city => 'seoul') where id = tests.id('p2')), '안 고친 글은 비어 있음');
-- 막혀야 함: 다른 칸, 빈 글, 없는 카테고리, 한도 넘는 길이
select tests.expect_error(format('update public.posts set %s where id = tests.id(%L)', s, 'p1'), '42501')
  from unnest(array['edited_at = null', 'created_at = now()', 'city_id = $$x$$', 'author_id = tests.id($$other$$)', 'image_urls = $${}$$']) s;
select tests.expect_error($$insert into public.posts (author_id, city_id, category, content, edited_at) values (tests.id('me'), 'seoul', 'tip', 'x', now())$$, '42501');
select tests.expect_error($$update public.posts set content = E' \n ' where id = tests.id('p1')$$, 'empty_post');
select tests.expect_error($$update public.posts set category = 'nomad' where id = tests.id('p1')$$, '23514');
select tests.expect_error($$update public.posts set content = repeat('a', 5001) where id = tests.id('p1')$$, '23514');
select tests.logout();
select tests.ok((select snapshot::text like '%before%' and snapshot::text not like '%after%' from public.reports where target_id = tests.id('p1')), '신고에는 고치기 전 내용');

-- 막혀야 함: 이용 정지 중
insert into public.account_sanctions (user_id, reason) values (tests.id('bad'), 'spam');
select tests.login(tests.id('bad'));
select tests.expect_error($$update public.posts set content = 'edited while suspended' where id = tests.id('p2')$$, 'suspended');
select tests.logout();

-- 비로그인도 피드를 그대로 봄
select tests.login_anon();
select tests.ok((select count(*) = 2 from public.get_feed(p_city => 'seoul')) and (select count(*) = 2 from public.searchable_posts where city_id = 'seoul'), '비로그인 읽기');
rollback;
