-- 20261229030000_searchable_posts_author_is_test: 글 검색 뷰 끝에 작성자 QA 표시 칸, 나머지 칸·읽는 사람 RLS·권한은 그대로
begin;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'), ('tokyo', 'Tokyo', 35.68, 139.69, 'Asia/Tokyo', 'JP', 'JPY'); -- 글·채팅은 있는 도시에만 (20270101050000)

select tests.ok((select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'searchable_posts'
  and column_name in ('id', 'content', 'category', 'created_at', 'author_id', 'author_username', 'author_avatar_url',
                      'image_urls', 'likes_count', 'comments_count', 'city_id', 'search_blob', 'author_is_test')) = 13, '예전 칸 12개 + author_is_test');
select tests.ok((select reloptions from pg_class where oid = 'public.searchable_posts'::regclass) @> array['security_invoker=true'],
  'security_invoker 그대로 (읽는 사람의 RLS로 조회)');
select tests.ok(has_table_privilege('anon', 'public.searchable_posts', 'SELECT')
  and has_table_privilege('authenticated', 'public.searchable_posts', 'SELECT'), '비로그인·로그인 모두 읽기 권한');

select tests.create_user('qa');
select tests.create_user('person');
update public.profiles set is_test = true where id = tests.id('qa');
select tests.login(tests.id('qa'));
insert into public.posts (author_id, city_id, category, content) values (auth.uid(), 'seoul', 'tip', 'QA 시험 글');
select tests.login(tests.id('person'));
insert into public.posts (author_id, city_id, category, content) values (auth.uid(), 'tokyo', 'tip', '보통 사람 글');

-- 비로그인·로그인 모두 읽히고, QA 글만 표시됨 (모든 도시 피드가 author_is_test = false로 거름)
select tests.login_anon();
select tests.ok((select author_is_test from public.searchable_posts where content = 'QA 시험 글'), '비로그인: QA 글은 author_is_test');
select tests.ok((select not author_is_test from public.searchable_posts where content = '보통 사람 글'), '비로그인: 보통 글은 아님');
select tests.ok((select count(*) from public.searchable_posts where content in ('QA 시험 글', '보통 사람 글') and not author_is_test) = 1,
  '비로그인: author_is_test = false로 거르면 보통 글만');
select tests.login(tests.id('person'));
select tests.ok((select author_is_test from public.searchable_posts where content = 'QA 시험 글'), '로그인: QA 글은 author_is_test');
select tests.logout();

rollback;
