-- 가입 자동 닉네임: 접미사(_ + id 앞 4자)까지 겹쳐도 가입이 실패하지 않게 (N11)
-- 겹치면 id의 다음 4자씩(8번), 그래도 겹치면 무작위 4자. 처음 겹칠 때는 예전과 같은 _ + id 앞 4자
-- 본문은 20261222130000_security_round2의 정의에 반복만 더함
-- 되돌리기: 20261222130000_security_round2.sql의 handle_new_user 정의로 create or replace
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
    coalesce(new.raw_user_meta_data->>'avatar_url', 'https://api.dicebear.com/7.x/avataaars/svg?seed=' || new.id)
  );
  return new;
end;
$$;
