-- 20261228190000_searchable_posts_drop_rank: 글 검색 뷰에서 author_xp·author_rank만 빠지고, 나머지 칸·읽는 사람 RLS·권한은 그대로
begin;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'); -- 글·채팅은 있는 도시에만 (20270101050000)

select tests.ok(not exists (select 1 from information_schema.columns
  where table_schema = 'public' and table_name = 'searchable_posts' and column_name in ('author_xp', 'author_rank')), 'author_xp·author_rank 칸 없음');
-- 웹이 읽는 칸(src/hooks/useInfinitePosts.ts POST_COLUMNS) + 검색 칸이 모두 남아 있는지
select tests.ok((select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'searchable_posts'
  and column_name in ('id', 'content', 'category', 'created_at', 'author_id', 'author_username', 'author_avatar_url',
                      'image_urls', 'likes_count', 'comments_count', 'city_id', 'search_blob')) = 12, '웹이 읽는 칸 11개 + search_blob 남음');
select tests.ok((select reloptions from pg_class where oid = 'public.searchable_posts'::regclass) @> array['security_invoker=true'],
  'security_invoker 그대로 (읽는 사람의 RLS로 조회)');
select tests.ok(has_table_privilege('anon', 'public.searchable_posts', 'SELECT')
  and has_table_privilege('authenticated', 'public.searchable_posts', 'SELECT'), '비로그인·로그인 모두 읽기 권한');

-- 글·댓글·좋아요가 뷰에 그대로 합쳐지는지 (검색 칸에 댓글 내용, 개수)
select tests.create_user('writer');
select tests.create_user('reader');
select tests.login(tests.id('writer'));
insert into public.posts (author_id, city_id, category, content) values (auth.uid(), 'seoul', 'tip', '뷰 시험 글');
select tests.login(tests.id('reader'));
insert into public.comments (post_id, author_id, content)
  select id, auth.uid(), '댓글에만 있는 낱말 zebra' from public.posts where content = '뷰 시험 글';
insert into public.likes (post_id, user_id) select id, auth.uid() from public.posts where content = '뷰 시험 글';
select tests.login_anon();
select tests.ok((select search_blob like '%zebra%' and likes_count = 1 and comments_count = 1 and author_username is not null
  from public.searchable_posts where content = '뷰 시험 글'), '비로그인으로 읽음: 댓글이 검색 칸에, 좋아요·댓글 수 1, 작성자 이름');
select tests.logout();

rollback;
