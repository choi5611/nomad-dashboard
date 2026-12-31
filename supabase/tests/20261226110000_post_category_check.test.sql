-- 20261226110000_post_category_check: 글 카테고리는 경험담·맛집·카페·팁만
begin;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'); -- 글·채팅은 있는 도시에만 (20270101050000)

select tests.create_user('alice');
select tests.login(tests.id('alice'));

select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'experience', '경험담')$$, 1);
select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'restaurant', '맛집')$$, 1);
select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'cafe', '카페')$$, 1);
select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'tip', '팁')$$, 1);

-- 막혀야 함: 사용자 검색 탭 id, 옛 값, 대소문자, 빈 값
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'users', '노마드')$$, 'posts_category_allowed');
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'free', '자유')$$, 'posts_category_allowed');
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'Cafe', '카페')$$, 'posts_category_allowed');
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', '', '빈 값')$$, 'posts_category_allowed');

select tests.logout();

-- 사용자는 글을 고칠 권한이 없지만(restrict_update_columns), 서버 쪽 수정도 같은 검사를 받는다
select tests.expect_error($$update posts set category = 'users' where author_id = tests.id('alice') and category = 'tip'$$, 'posts_category_allowed');

select tests.ok((select count(*) = 4 from posts where author_id = tests.id('alice')), '거부된 글은 안 남음');

rollback;
