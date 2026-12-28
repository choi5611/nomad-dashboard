-- 20261228200000_unicode_usernames: 닉네임·@멘션에 모든 나라 글자 (웹 isValidUsername·멘션 강조와 같은 규칙)
begin;

-- 예시 목록: 웹 src/utils/nicknameUtils.test.ts가 이 목록을 그대로 읽어 isValidUsername도 같은 답인지 봄 (웹·DB가 갈라지지 않게)
-- 한 줄에 하나씩 (E'닉네임', 되어야 하면 true). 안 보이는 글자는 \uXXXX·\UXXXXXXXX로
create temp table samples (name text, ok boolean);
insert into samples values
  -- 되어야 함 (회귀): 예전 규칙(영문·숫자·_·가-힣 2~15자)에 맞던 닉네임
  (E'minho', true),
  (E'민호', true),
  (E'Nomad_1a2b', true),
  (E'__', true),
  (E'12', true),
  (E'abcdefghijklmno', true),
  (E'가나다라마바사아자차카타파하가', true),
  -- 되어야 함: 모든 나라 글자
  (E'やまだ', true),
  (E'ユーザー', true),
  (E'山田太郎', true),
  (E'佐々木', true),
  (E'张伟', true),
  (E'สมชาย', true),
  (E'น\u0E49\u0E33', true),
  (E'राहुल', true),
  (E'कृष्ण', true),
  (E'கார்த்திக்', true),
  (E'محمد', true),
  (E'דוד', true),
  (E'Иван', true),
  (E'Иван_2026', true),
  (E'Νίκος', true),
  (E'José', true),
  (E'Müller', true),
  (E'François', true),
  (E'Søren', true),
  (E'Łukasz', true),
  (E'Nguy\u1EC5n', true),
  (E'Taro山田', true),
  (E'minho민호', true),
  (E'\u0915\u093C\u092E\u0930', true),
  -- 엣지: 길이는 코드 포인트로 (UTF-16 두 칸인 한자 확장도 한 글자, 결합 부호도 한 글자)
  (E'\U00020000\U00020001', true),
  (E'น\u0E49\u0E33น\u0E49\u0E33น\u0E49\u0E33น\u0E49\u0E33น\u0E49\u0E33', true),
  (E'น\u0E49\u0E33น\u0E49\u0E33น\u0E49\u0E33น\u0E49\u0E33น\u0E49\u0E33น', false),
  (E'a', false),
  (E'', false),
  (E'abcdefghijklmnop', false),
  (E'가나다라마바사아자차카타파하가나', false),
  (E'\U00020000', false),
  -- 막혀야 함: 띄어쓰기·문장부호·기호·이모지
  (E'ab cd', false),
  (E'ab\u3000cd', false),
  (E'a.b', false),
  (E'a-b', false),
  (E'a!b', false),
  (E'a@b', false),
  (E'#ab', false),
  (E'山田・太郎', false),
  (E'😀😀', false),
  (E'ab😀', false),
  (E'🅰🅱', false),
  -- 막혀야 함: 안 보이는 글자·제어 문자
  (E'a\u200Bb', false),
  (E'a\u200Cb', false),
  (E'a\u200Db', false),
  (E'a\u200Eb', false),
  (E'a\u200Fb', false),
  (E'a\u202Ab', false),
  (E'a\u202Eb', false),
  (E'a\u2066b', false),
  (E'a\u2069b', false),
  (E'a\u2060b', false),
  (E'a\u2064b', false),
  (E'a\uFEFFb', false),
  (E'a\u00ADb', false),
  (E'a\uFE0Fb', false),
  (E'a\U000E0100b', false),
  (E'a\u034Fb', false),
  (E'ab\u0007', false),
  (E'ab\u000A', false),
  (E'\u3164\u3164', false),
  (E'\u115F\u1160', false),
  -- 막혀야 함: 라틴 + 키릴·그리스 섞기 (키릴 а·그리스 Α로 쓴 admin 흉내)
  (E'\u0430dmin', false),
  (E'p\u0430ypal', false),
  (E'\u0391dmin', false),
  (E'IvanИван', false),
  -- 막혀야 함: 한글 자모만·자모 섞기 (예전처럼)
  (E'ㅋㅋ', false),
  (E'민호ㅋ', false),
  -- 막혀야 함: 흉내 내기용 장식 글자·0-9 밖의 숫자·아랍어 늘임표
  (E'ⓐⓑ', false),
  (E'ⅫⅠ', false),
  (E'ℂℍ', false),
  (E'\U0001D41A\U0001D41D\U0001D426\U0001D422\U0001D427', false),
  (E'ａｄｍｉｎ', false),
  (E'ｶﾀｶﾅ', false),
  (E'ﬁne', false),
  (E'\uFEE3\uFEA4\uFEE4\uFEAA', false),
  (E'a\u02BCb', false),
  (E'١٢٣', false),
  (E'०१', false),
  (E'\u0645\u0640\u062D\u0645\u062F', false),
  -- 막혀야 함: NFC가 아닌 모양 (같아 보이는 닉네임을 하나 더 만들지 못하게) · 조합 악센트
  (E'e\u0301mile', false),
  (E'\u0958\u092E\u0930', false),
  (E'\u0627\u0653\u0628', false),
  (E'\u1100\u1161\u1100\u1161', false),
  (E'a\u0301\u0301b', false);

select tests.create_user('probe');
do $$
declare
  s record;
  passed boolean;
begin
  for s in select * from samples loop
    begin
      update public.profiles set username = s.name where id = tests.id('probe');
      raise exception using errcode = 'PT001'; -- 되돌려서 다음 예시도 첫 바꾸기(30일 제한 없음)로
    exception
      when sqlstate 'PT001' then passed := true;
      when check_violation then passed := false;
    end;
    if passed is distinct from s.ok then
      raise exception 'FAIL 닉네임 "%" (%) 서버 % / 기대 %', s.name,
        (select string_agg(to_hex(ascii(ch)), ' ') from regexp_split_to_table(s.name, '') ch), passed, s.ok;
    end if;
  end loop;
end $$;

-- 멘션: 모든 나라 글자 닉네임에 알림, @ 바로 앞이 글자·숫자·_ 면 멘션 아님
create function pg_temp.mentioned(body text) returns text language sql as $$
  select coalesce(string_agg(p.username, ',' order by p.username collate "C"), '')
  from public.notifications n
  join public.comments c on c.id = n.comment_id
  join public.profiles p on p.id = n.receiver_id
  where c.content = body and n.type = 'mention'
$$;

select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('minho');
select tests.create_user('kor', null, '{"username": "민호"}');
select tests.create_user('yamada'), tests.create_user('somchai'), tests.create_user('nam'),
       tests.create_user('ivan'), tests.create_user('jose'), tests.create_user('rahul');
-- 가입 자동 닉네임은 영문·한글만 남겨서, 첫 바꾸기로 (postgres)
update profiles set username = v.name from (values
  ('yamada', 'やまだ'), ('somchai', 'สมชาย'), ('nam', E'น\u0E49\u0E33'), ('ivan', 'Иван'), ('jose', 'José'), ('rahul', 'राहुल')
) v(who, name) where profiles.id = tests.id(v.who);
insert into posts (id, author_id, city_id, category, content) values (tests.id('post'), tests.id('bob'), 'seoul', 'tip', '글');

select tests.login(tests.id('alice'));
insert into comments (post_id, author_id, content)
select tests.id('post'), tests.id('alice'), body from unnest(array[
  '@やまだ こんにちは', '@สมชาย สวัสดี', E'(@น\u0E49\u0E33)', '@Иван, привет', '@José!', '@राहुल जी', '@やまだ@สมชาย',
  'x@やまだ', 'メール@やまだ', '1@สมชาย', E'น\u0E49@สมชาย', 'me@example.com', '안녕@minho', E'@\U0001D426\U0001D422\U0001D427\U0001D421\U0001D428',
  '@민호ㅋㅋ 웃겨', '@minho님 고마워요'
]) body;
select tests.logout();

-- 되어야 함: 일본어·태국어(성조 부호 포함)·키릴·악센트 라틴·데바나가리 닉네임 멘션
select tests.ok(pg_temp.mentioned('@やまだ こんにちは') = 'やまだ', '일본어 닉네임');
select tests.ok(pg_temp.mentioned('@สมชาย สวัสดี') = 'สมชาย', '태국어 닉네임');
select tests.ok(pg_temp.mentioned(E'(@น\u0E49\u0E33)') = E'น\u0E49\u0E33', '태국어 성조 부호(้)가 있는 닉네임, 괄호 안');
select tests.ok(pg_temp.mentioned('@Иван, привет') = 'Иван', '키릴 닉네임 + 쉼표');
select tests.ok(pg_temp.mentioned('@José!') = 'José', '악센트 라틴 + 느낌표');
select tests.ok(pg_temp.mentioned('@राहुल जी') = 'राहुल', '데바나가리 닉네임');
-- 엣지: 멘션 바로 뒤에 붙은 @는 앞이 글자라 멘션 아님 (예전 "@a@b"와 같음)
select tests.ok(pg_temp.mentioned('@やまだ@สมชาย') = 'やまだ', '두 번째 @는 앞이 글자');

-- 막혀야 함: @ 바로 앞이 어느 나라든 글자·숫자·결합 부호면 멘션 아님
select tests.ok(pg_temp.mentioned('x@やまだ') = '', '영문 바로 뒤 @');
select tests.ok(pg_temp.mentioned('メール@やまだ') = '', '가나 바로 뒤 @');
select tests.ok(pg_temp.mentioned('1@สมชาย') = '', '숫자 바로 뒤 @');
select tests.ok(pg_temp.mentioned(E'น\u0E49@สมชาย') = '', '태국어 성조 부호 바로 뒤 @');
select tests.ok(pg_temp.mentioned('안녕@minho') = '', '한글 바로 뒤 @ (예전엔 멘션이었음, 이제 이메일처럼 봄)');
select tests.ok(pg_temp.mentioned(E'@\U0001D426\U0001D422\U0001D427\U0001D421\U0001D428') = '', '수학 굵은 글자 𝐦𝐢𝐧𝐡𝐨는 minho가 아님');

-- 회귀: 닉네임에 못 쓰는 자모에서 이름이 끊김, 한글 호칭(D-81)은 그대로
select tests.ok(pg_temp.mentioned('@민호ㅋㅋ 웃겨') = '민호', '"@민호ㅋㅋ" → 민호');
select tests.ok(pg_temp.mentioned('@minho님 고마워요') = 'minho', '"@이름님" 그대로');

-- 중복 검사(lower(username) UNIQUE)는 다른 글자에도: 키릴 대소문자는 같은 닉네임, 가나·한자는 그대로 비교
select tests.expect_error($$update profiles set username = 'иван' where id = tests.id('minho')$$, '23505');
select tests.expect_error($$update profiles set username = 'やまだ' where id = tests.id('minho')$$, '23505');

rollback;
