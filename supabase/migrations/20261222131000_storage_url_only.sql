-- S-12 / SEC-05: 아바타·글 첨부 주소를 이 프로젝트 Storage(본인 폴더)로만. 다른 서버 주소를 걸면 보는 사람 IP가 그 서버에 남음
--  - profiles.avatar_url: avatars/<본인 id>/<파일>, 가입 기본 그림(dicebear seed=본인 id), Google·GitHub 로그인 프로필 사진, null
--  - posts.image_urls: post-images·post-videos/<작성자 id>/<파일>, 12개까지 (WritePostForm 한도)
--  - 가입 때 메타데이터의 아바타가 규칙 밖이면 가입을 막지 않고 기본 그림으로 (새 OAuth 제공자를 켜도 가입은 됨)
-- 운영 기존 행은 모두 규칙에 맞아(2026-12-22 개수만 확인) 바로 검사
--
-- 되돌리기:
--   alter table public.profiles drop constraint profiles_avatar_url_allowed;
--   alter table public.posts drop constraint posts_image_urls_allowed;
--   drop trigger trg_profiles_default_avatar on public.profiles;
--   drop function public.profiles_default_avatar(), public.avatar_url_ok(text, uuid), public.post_media_urls_ok(text[], uuid);

create function public.avatar_url_ok(url text, uid uuid) returns boolean
language sql immutable set search_path = '' as $$
  select url is null or coalesce(
    url ~ ('^https://yoqfswdtfhnrdktgndvk\.supabase\.co/storage/v1/object/public/avatars/' || uid::text || '/[A-Za-z0-9_-]+\.[A-Za-z0-9]+$')
    or url = 'https://api.dicebear.com/7.x/avataaars/svg?seed=' || uid::text
    or url ~ '^https://lh[0-9]+\.googleusercontent\.com/'
    or url ~ '^https://avatars\.githubusercontent\.com/',
    false)
$$;

create function public.post_media_urls_ok(urls text[], author uuid) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(bool_and(coalesce(
    u ~ ('^https://yoqfswdtfhnrdktgndvk\.supabase\.co/storage/v1/object/public/post-(images|videos)/' || author::text || '/[A-Za-z0-9_-]+\.[A-Za-z0-9]+$'),
    false)), true)
  from unnest(urls) u
$$;

create function public.profiles_default_avatar() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.avatar_url_ok(new.avatar_url, new.id) then
    new.avatar_url := 'https://api.dicebear.com/7.x/avataaars/svg?seed=' || new.id::text;
  end if;
  return new;
end;
$$;

create trigger trg_profiles_default_avatar before insert on public.profiles
  for each row execute function public.profiles_default_avatar();

alter table public.profiles add constraint profiles_avatar_url_allowed
  check (public.avatar_url_ok(avatar_url, id));

alter table public.posts add constraint posts_image_urls_allowed
  check (cardinality(image_urls) <= 12 and public.post_media_urls_ok(image_urls, author_id));
