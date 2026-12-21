-- 가입 시 자동 닉네임(handle_new_user)이 기존 이름과 겹치면 가입 자체가 실패하던 문제 수정
--  - 이메일 앞부분·구글 이름이 같은 사람이 이미 있으면 profiles.username UNIQUE에 걸려 "Database error saving new user"
--  - "john.doe", "Kim Minsu"처럼 앱 닉네임 규칙(2~15자 한글·영문·숫자·_)에 안 맞는 이름도 만들었음
-- 이제 허용 글자만 남겨 10자로 자르고(2자 미만이면 nomad), 겹치면 _ + id 앞 4자를 붙인다. 기존 사용자 이름은 그대로
--
-- 되돌리기: 아래 함수 본문을 원래 insert(username = coalesce(username, full_name, 이메일 앞부분) 그대로)로 create or replace

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uname text := left(regexp_replace(
    coalesce(new.raw_user_meta_data->>'username', new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1), ''),
    '[^A-Za-z0-9가-힣_]', '', 'g'), 10);
begin
  if length(uname) < 2 then
    uname := 'nomad';
  end if;
  if exists (select 1 from public.profiles where username = uname) then
    uname := uname || '_' || left(new.id::text, 4);
  end if;

  insert into public.profiles (id, username, avatar_url)
  values (
    new.id,
    uname,
    coalesce(new.raw_user_meta_data->>'avatar_url', 'https://api.dicebear.com/7.x/avataaars/svg?seed=' || new.id)
  );
  return new;
end;
$$;
