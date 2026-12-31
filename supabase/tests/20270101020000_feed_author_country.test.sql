-- 20270101020000_feed_author_country: 글 목록(뷰·추천·검색)이 글쓴이의 접속 국가를 같이 돌려줌 (비로그인도)
begin;
select tests.create_user(n) from unnest(array['jp', 'unsure', 'none']) n;
update public.profiles set country_code = 'JP', country_uncertain = false where id = tests.id('jp');
update public.profiles set country_code = 'VN', country_uncertain = true where id = tests.id('unsure');
update public.profiles set country_code = null where id = tests.id('none');
insert into public.posts (id, author_id, city_id, category, content) values
  (tests.id('p_jp'), tests.id('jp'), 'seoul', 'tip', 'flagword one'),
  (tests.id('p_un'), tests.id('unsure'), 'seoul', 'tip', 'flagword two'),
  (tests.id('p_no'), tests.id('none'), 'seoul', 'tip', 'flagword three');

create function pg_temp.want(id uuid, code text, uncertain boolean) returns boolean language sql as $$
  select case id when tests.id('p_jp') then code is not distinct from 'JP' and uncertain is false
    when tests.id('p_un') then code is not distinct from 'VN' and uncertain is true
    when tests.id('p_no') then code is null end $$;

select tests.login_anon();
select tests.ok((select count(*) = 3 and bool_and(pg_temp.want(id, author_country_code, author_country_uncertain)) from public.searchable_posts where city_id = 'seoul'), '목록 뷰: 나라·불확실·모름');
select tests.ok((select count(*) = 3 and bool_and(pg_temp.want(id, author_country_code, author_country_uncertain)) from public.get_feed(p_city => 'seoul')), '추천');
select tests.ok((select count(*) = 3 and bool_and(pg_temp.want(id, author_country_code, author_country_uncertain)) from public.get_feed(p_query => 'flagword')), '검색');
select tests.logout();

-- 나라가 바뀌면 옛 글에도 지금 나라가 나옴 (글에 저장하지 않음)
update public.profiles set country_code = 'KR' where id = tests.id('jp');
select tests.ok((select author_country_code = 'KR' from public.searchable_posts where id = tests.id('p_jp')), '지금 나라');
rollback;
