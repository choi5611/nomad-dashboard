-- 20261221223000_handle_new_user_unique_name: 가입 자동 닉네임
--   허용 글자(한글·영문·숫자·_)만 남겨 10자, 2자 미만이면 nomad, 겹치면 _ + id 앞 4자. 겹쳐도 가입은 성공
begin;

create function pg_temp.username_of(name text) returns text language sql as $$
  select username from public.profiles where id = tests.id(name)
$$;

-- 이메일 앞부분이 같은 두 사람: 둘 다 가입 성공, 두 번째는 접미사 (예전엔 UNIQUE 위반으로 가입 자체 실패)
select tests.create_user('john1', 'john.doe@a.com');
select tests.create_user('john2', 'john.doe@b.com');
select tests.ok(pg_temp.username_of('john1') = 'johndoe', '점 제거: john.doe → johndoe');
select tests.ok(pg_temp.username_of('john2') = 'johndoe_' || left(tests.id('john2')::text, 4), '겹치면 _ + id 앞 4자');

-- 메타데이터 우선순위: username > full_name > 이메일 앞부분
select tests.create_user('meta1', 'x1@a.com', '{"username": "nomadKim", "full_name": "Other Name"}');
select tests.ok(pg_temp.username_of('meta1') = 'nomadKim', 'username 메타가 먼저');
select tests.create_user('meta2', 'x2@a.com', '{"full_name": "Kim Minsu"}');
select tests.ok(pg_temp.username_of('meta2') = 'KimMinsu', '공백 제거: Kim Minsu → KimMinsu');

-- 한글은 남김, 한글 외 글자·기호는 지움
select tests.create_user('ko', 'x3@a.com', '{"full_name": "김 민수!"}');
select tests.ok(pg_temp.username_of('ko') = '김민수', '한글 유지');
select tests.create_user('mixed', 'x4@a.com', '{"full_name": "Zoë_99 日本"}');
select tests.ok(pg_temp.username_of('mixed') = 'Zo_99', '한글 외 문자는 제거, _·숫자는 유지');

-- 기호만·1자·빈 값 → nomad, nomad가 이미 있으면 nomad_xxxx
select tests.create_user('sym', '...@a.com');
select tests.ok(pg_temp.username_of('sym') = 'nomad', '기호만 → nomad');
select tests.create_user('one', 'x5@a.com', '{"full_name": "A"}');
select tests.ok(pg_temp.username_of('one') = 'nomad_' || left(tests.id('one')::text, 4), '1자 → nomad, 겹쳐서 접미사');
-- 이메일·메타 없는 가입 (전화번호 가입 등)
insert into auth.users (id, email, raw_user_meta_data) values (tests.id('phone'), null, null);
select tests.ok(pg_temp.username_of('phone') = 'nomad_' || left(tests.id('phone')::text, 4), '이메일·메타 없음 → nomad 계열');

-- 긴 이름은 10자로, 겹치면 접미사 포함 15자
select tests.create_user('long1', 'x6@a.com', '{"full_name": "abcdefghijklmnopqrstuvwxyz"}');
select tests.create_user('long2', 'x7@a.com', '{"full_name": "abcdefghijKLMN"}');
select tests.ok(pg_temp.username_of('long1') = 'abcdefghij', '10자로 자름');
select tests.ok(pg_temp.username_of('long2') = 'abcdefghij_' || left(tests.id('long2')::text, 4), '자른 이름이 겹치면 접미사');
select tests.ok(length(pg_temp.username_of('long2')) = 15, '접미사 포함 15자');
select tests.create_user('longko', 'x8@a.com', '{"full_name": "가나다라마바사아자차카타"}');
select tests.ok(pg_temp.username_of('longko') = '가나다라마바사아자차', '한글도 10자');

-- 이미 있는 이름과 대소문자만 달라도 겹친 것으로 봄 (20261222130000부터 대소문자 무시 UNIQUE)
select tests.create_user('case', 'JohnDoe@c.com');
select tests.ok(pg_temp.username_of('case') = 'JohnDoe_' || left(tests.id('case')::text, 4), '대소문자만 달라도 접미사');

-- 아바타: 메타 값이 있으면 그대로, 없으면 dicebear 기본값
select tests.create_user('avatar', 'x9@a.com', '{"avatar_url": "https://lh3.googleusercontent.com/a/x=s96-c"}');
select tests.ok((select avatar_url from profiles where id = tests.id('avatar')) = 'https://lh3.googleusercontent.com/a/x=s96-c', '메타 아바타 사용');
select tests.ok((select avatar_url from profiles where id = tests.id('john1')) = 'https://api.dicebear.com/7.x/avataaars/svg?seed=' || tests.id('john1'), '기본 아바타');

-- 모든 가입이 프로필을 만들었고, 모든 이름이 앱 닉네임 규칙(2~15자 한글·영문·숫자·_)에 맞음
select tests.ok((select count(*) from auth.users) = (select count(*) from profiles), '가입마다 프로필 하나');
select tests.ok(not exists (select 1 from profiles where username is null or username !~ '^[a-zA-Z0-9가-힣_]{2,15}$'),
  '모든 이름이 ^[a-zA-Z0-9가-힣_]{2,15}$');

rollback;
