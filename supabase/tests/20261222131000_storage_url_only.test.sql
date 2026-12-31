-- 20261222131000_storage_url_only
--   1. 가입: Google·GitHub 사진은 그대로, 없거나 규칙 밖이면 null로 바꿔 가입은 성공 (20261229010000부터, 전에는 dicebear 기본 그림)
--   2. 아바타: 이 프로젝트 Storage avatars/<본인 id>/<파일>, 본인 기본 그림, null만 (API로 직접 써도)
--   3. 글 첨부: post-images·post-videos/<작성자 id>/<파일>만, 12개까지
begin;
insert into public.cities (name, display_name, lat, lng, timezone, country_code, currency_code) values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW'); -- 글·채팅은 있는 도시에만 (20270101050000)

create function pg_temp.storage(path text) returns text language sql as $$
  select 'https://yoqfswdtfhnrdktgndvk.supabase.co/storage/v1/object/public/' || path
$$;
create function pg_temp.dicebear(who text) returns text language sql as $$
  select 'https://api.dicebear.com/7.x/avataaars/svg?seed=' || tests.id(who)
$$;
create function pg_temp.avatar_of(who text) returns text language sql as $$
  select avatar_url from profiles where id = tests.id(who)
$$;
create function pg_temp.set_avatar(who text, url text) returns text language sql as $$
  select format('update profiles set avatar_url = %L where id = %L', url, tests.id(who))
$$;
create function pg_temp.post(who text, urls text[]) returns text language sql as $$
  select format('insert into posts (author_id, city_id, category, content, image_urls) values (%L, %L, %L, %L, %L)',
    tests.id(who), 'seoul', 'tip', '글', urls)
$$;
-- alice 폴더의 글 사진 주소
create function pg_temp.mine(path text) returns text language sql as $$
  select pg_temp.storage('post-images/' || tests.id('alice') || '/' || path)
$$;

-------------------------------------------------------------------------------
-- 1. 가입 (handle_new_user)
-------------------------------------------------------------------------------
select tests.create_user('alice'), tests.create_user('bob');
select tests.ok(pg_temp.avatar_of('alice') is null, '메타 없으면 null');
select tests.create_user('google', null, '{"avatar_url": "https://lh3.googleusercontent.com/a/ACg8ocK-x_Y=s96-c"}');
select tests.ok(pg_temp.avatar_of('google') = 'https://lh3.googleusercontent.com/a/ACg8ocK-x_Y=s96-c', 'Google 프로필 사진 그대로');
select tests.create_user('github', null, '{"avatar_url": "https://avatars.githubusercontent.com/u/123?v=4"}');
select tests.ok(pg_temp.avatar_of('github') = 'https://avatars.githubusercontent.com/u/123?v=4', 'GitHub 프로필 사진 그대로');
-- 규칙 밖 주소: 가입은 성공하고 null
select tests.create_user('ext', null, '{"avatar_url": "https://tracker.example/p.png"}');
select tests.ok(pg_temp.avatar_of('ext') is null, '외부 주소 → null');
select tests.create_user('other', null, jsonb_build_object('avatar_url', pg_temp.storage('avatars/' || tests.id('alice') || '/a.webp')));
select tests.ok(pg_temp.avatar_of('other') is null, '남의 Storage 폴더 → null');
select tests.create_user('lookalike', null, '{"avatar_url": "https://lh3.googleusercontent.com.tracker.example/p.png"}');
select tests.ok(pg_temp.avatar_of('lookalike') is null, 'Google 흉내 낸 호스트 → null');

-------------------------------------------------------------------------------
-- 2. 아바타 바꾸기 (useAvatarCrop.ts: avatars/<본인 id>/<uuid>.webp, 사파리는 .png)
-------------------------------------------------------------------------------
select tests.login(tests.id('alice'));
select tests.expect_rows(pg_temp.set_avatar('alice', pg_temp.storage('avatars/' || tests.id('alice') || '/' || gen_random_uuid() || '.webp')), 1);
select tests.expect_rows(pg_temp.set_avatar('alice', pg_temp.storage('avatars/' || tests.id('alice') || '/' || gen_random_uuid() || '.png')), 1);
select tests.expect_rows(pg_temp.set_avatar('alice', pg_temp.dicebear('alice')), 1);
select tests.expect_rows(pg_temp.set_avatar('alice', null), 1);

-- 막혀야 함
select tests.expect_error(pg_temp.set_avatar('alice', 'https://tracker.example/p.png'), 'profiles_avatar_url_allowed');                         -- 외부 서버
select tests.expect_error(pg_temp.set_avatar('alice', ''), 'profiles_avatar_url_allowed');                                                      -- 빈 값
select tests.expect_error(pg_temp.set_avatar('alice', 'https://other-project.supabase.co/storage/v1/object/public/avatars/' || tests.id('alice') || '/a.webp'), 'profiles_avatar_url_allowed'); -- 다른 Supabase 프로젝트
select tests.expect_error(pg_temp.set_avatar('alice', 'https://yoqfswdtfhnrdktgndvk.supabase.co.tracker.example/storage/v1/object/public/avatars/' || tests.id('alice') || '/a.webp'), 'profiles_avatar_url_allowed'); -- 비슷한 이름의 다른 호스트
select tests.expect_error(pg_temp.set_avatar('alice', 'http://yoqfswdtfhnrdktgndvk.supabase.co/storage/v1/object/public/avatars/' || tests.id('alice') || '/a.webp'), 'profiles_avatar_url_allowed'); -- http
select tests.expect_error(pg_temp.set_avatar('alice', pg_temp.storage('avatars/' || tests.id('bob') || '/a.webp')), 'profiles_avatar_url_allowed');       -- 남의 폴더
select tests.expect_error(pg_temp.set_avatar('alice', pg_temp.storage('post-images/' || tests.id('alice') || '/a.webp')), 'profiles_avatar_url_allowed');  -- 다른 버킷
select tests.expect_error(pg_temp.set_avatar('alice', pg_temp.storage('avatars/' || tests.id('alice') || '/../../../../../auth/v1/a.png')), 'profiles_avatar_url_allowed'); -- 폴더 벗어나기
select tests.expect_error(pg_temp.set_avatar('alice', pg_temp.storage('avatars/' || tests.id('alice') || '/a.webp?x=1')), 'profiles_avatar_url_allowed');   -- 덧붙인 쿼리
select tests.expect_error(pg_temp.set_avatar('alice', pg_temp.dicebear('bob')), 'profiles_avatar_url_allowed');                                 -- 남의 seed 기본 그림
select tests.expect_error(pg_temp.set_avatar('alice', 'https://lh3.googleusercontent.com.tracker.example/p.png'), 'profiles_avatar_url_allowed');      -- Google 흉내
select tests.expect_error(pg_temp.set_avatar('alice', 'https://tracker.example/https://lh3.googleusercontent.com/p.png'), 'profiles_avatar_url_allowed'); -- 경로에 Google
select tests.ok(pg_temp.avatar_of('alice') is null, '막힌 변경은 반영 안 됨');

-- 서비스 키·대시보드(postgres)로도 못 넣음
select tests.logout();
select tests.expect_error(pg_temp.set_avatar('alice', 'https://tracker.example/p.png'), 'profiles_avatar_url_allowed');

-------------------------------------------------------------------------------
-- 3. 글 첨부 (WritePostForm.tsx: post-images|post-videos/<본인 id>/<uuid>.<확장자>)
-------------------------------------------------------------------------------
select tests.login(tests.id('alice'));
select tests.expect_rows(pg_temp.post('alice', '{}'), 1);
select tests.expect_rows(pg_temp.post('alice', array[
  pg_temp.storage('post-images/' || tests.id('alice') || '/' || gen_random_uuid() || '.webp'),
  pg_temp.storage('post-images/' || tests.id('alice') || '/' || gen_random_uuid() || '.gif'),
  pg_temp.storage('post-videos/' || tests.id('alice') || '/' || gen_random_uuid() || '.mov'),
  pg_temp.storage('post-videos/' || tests.id('alice') || '/' || gen_random_uuid() || '.MOV')   -- 예전 앱은 파일 이름의 확장자 그대로
]), 1);
select tests.expect_rows(pg_temp.post('alice', array_fill(pg_temp.storage('post-images/' || tests.id('alice') || '/a.jpg'), array[12])), 1); -- 12개

-- 막혀야 함
select tests.expect_error(pg_temp.post('alice', array_fill(pg_temp.mine('a.jpg'), array[13])), 'posts_image_urls_allowed');                      -- 13개
select tests.expect_error(pg_temp.post('alice', array['https://tracker.example/p.png']), 'posts_image_urls_allowed');                            -- 외부 서버
select tests.expect_error(pg_temp.post('alice', array[pg_temp.mine('a.jpg'), 'https://tracker.example/p.png']), 'posts_image_urls_allowed');     -- 하나만 외부
select tests.expect_error(pg_temp.post('alice', array[pg_temp.storage('post-images/' || tests.id('bob') || '/a.jpg')]), 'posts_image_urls_allowed');   -- 남의 폴더
select tests.expect_error(pg_temp.post('alice', array['https://other-project.supabase.co/storage/v1/object/public/post-images/' || tests.id('alice') || '/a.jpg']), 'posts_image_urls_allowed'); -- 다른 Supabase 프로젝트
select tests.expect_error(pg_temp.post('alice', array[pg_temp.storage('avatars/' || tests.id('alice') || '/a.webp')]), 'posts_image_urls_allowed');   -- 다른 버킷
select tests.expect_error(pg_temp.post('alice', array[pg_temp.mine('../../../../../auth/v1/a.png')]), 'posts_image_urls_allowed');              -- 폴더 벗어나기
select tests.expect_error(pg_temp.post('alice', array[pg_temp.mine('a.jpg?x=1')]), 'posts_image_urls_allowed');                                 -- 덧붙인 쿼리
select tests.expect_error(pg_temp.post('alice', array[pg_temp.mine('a.jpg'), null]), 'posts_image_urls_allowed');                               -- null 칸 (화면이 깨짐)
select tests.expect_error(pg_temp.post('alice', array['']), 'posts_image_urls_allowed');                                                        -- 빈 값
select tests.ok((select count(*) from posts where author_id = tests.id('alice')) = 3, '허용된 글 3개만 저장됨');

-- 서비스 키·대시보드(postgres)로도 못 넣음
select tests.logout();
select tests.expect_error(pg_temp.post('alice', array['https://tracker.example/p.png']), 'posts_image_urls_allowed');

rollback;
