-- SEC-09: 가입 기본 아바타를 DiceBear 주소 대신 null로. 그 주소를 띄우면 보는 사람 브라우저마다 그 사람 id가 DiceBear(독일)로 감
-- 웹은 null·DiceBear 주소를 브라우저에서 만든 점무늬 그림으로 띄움(src/utils/media.ts defaultAvatar)
-- avatar_url_ok는 그대로: 이미 DiceBear 주소가 들어 있는 행도 계속 규칙에 맞음 (기존 행은 바꾸지 않음)
-- 되돌리기: handle_new_user는 20261222141200_handle_new_user_suffix_retry.sql, profiles_default_avatar는 20261222131000_storage_url_only.sql의 정의로 create or replace

-- 20261222141200_handle_new_user_suffix_retry 본문 그대로, 메타 아바타가 없을 때 넣던 DiceBear 주소만 뺌
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uname text := left(regexp_replace(
    coalesce(new.raw_user_meta_data->>'username', new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1), ''),
    '[^A-Za-z0-9가-힣_]', '', 'g'), 10);
  base text;
  hex text := replace(new.id::text, '-', '');
  i int := 0;
begin
  if length(uname) < 2 then
    uname := 'nomad';
  end if;
  base := uname;
  -- 20번 안에 못 찾으면 예전처럼 UNIQUE 위반 (사실상 없음)
  while i < 20 and exists (select 1 from public.profiles where lower(username) = lower(uname)) loop
    uname := base || '_' || case when i < 8 then substr(hex, i * 4 + 1, 4) else left(md5(random()::text), 4) end;
    i := i + 1;
  end loop;

  insert into public.profiles (id, username, avatar_url)
  values (
    new.id,
    uname,
    new.raw_user_meta_data->>'avatar_url'
  );
  return new;
end;
$$;

-- 가입 때 규칙 밖 아바타(외부 서버 등)도 DiceBear 대신 null. 가입은 그대로 성공
create or replace function public.profiles_default_avatar() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.avatar_url_ok(new.avatar_url, new.id) then
    new.avatar_url := null;
  end if;
  return new;
end;
$$;
