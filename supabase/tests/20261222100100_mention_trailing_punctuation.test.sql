-- 20261222100100_mention_trailing_punctuation: 댓글 멘션 알림(notify_on_comment)
--   닉네임 글자(영문·숫자·_·한글)까지만 이름으로 읽음 → "@이름." "@이름," 처럼 뒤에 붙은 문장부호가 있어도 알림
--   앞이 영문·숫자·_ 이면(이메일 a@b.com) 멘션 아님. 한 사람에게 한 번, 본인 제외, 답글 → 멘션 → 글 작성자 순서는 그대로
begin;

-- 그 본문 댓글로 'mention' 알림을 받은 사람 닉네임 (쉼표로, 이름순, 없으면 빈 문자열)
create function pg_temp.mentioned(body text) returns text language sql as $$
  select coalesce(string_agg(p.username, ',' order by p.username collate "C"), '')
  from public.notifications n
  join public.comments c on c.id = n.comment_id
  join public.profiles p on p.id = n.receiver_id
  where c.content = body and n.type = 'mention'
$$;

-- 준비: 글은 bob, 댓글은 alice가 앱처럼 로그인해서 씀
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('minho'), tests.create_user('gmail');
select tests.create_user('kor', null, '{"username": "김민호"}');
select tests.create_user('under', null, '{"username": "mi_nho"}');
select tests.create_user('long');
update profiles set username = 'abcdefghijklmno' where id = tests.id('long'); -- 닉네임 최대 15자 (가입 자동 닉네임은 10자라 직접)
insert into posts (id, author_id, city_id, category, content) values (tests.id('post'), tests.id('bob'), 'seoul', 'tip', '글');

select tests.login(tests.id('alice'));
insert into comments (post_id, author_id, content)
select tests.id('post'), tests.id('alice'), body from unnest(array[
  '고마워 @minho.', '@minho, 이거 봐', '대박 @minho!', '참고 (@minho) 부탁', '줄 끝 @minho', E'@minho\n다음 줄', '@minho? 맞아?',
  '@김민호. 고마워요', '@mi_nho.', '@abcdefghijklmno.', '@minho @minho.', '@minho, @김민호!', '@minho.kim 이라고 써도',
  '@minho 안녕', '안녕@minho', '@nobody.', '연락은 test@gmail.com 으로', 'minho@gmail.com', '@abcdefghijklmnop', '나 @alice.', '@bob.'
]) body;
select tests.logout();

-- 되어야 함: 문장 끝·문장부호·괄호·줄 끝
select tests.ok(pg_temp.mentioned('고마워 @minho.') = 'minho', '"@이름." (마침표)');
select tests.ok(pg_temp.mentioned('@minho, 이거 봐') = 'minho', '"@이름," (쉼표)');
select tests.ok(pg_temp.mentioned('대박 @minho!') = 'minho', '"@이름!"');
select tests.ok(pg_temp.mentioned('참고 (@minho) 부탁') = 'minho', '"(@이름)"');
select tests.ok(pg_temp.mentioned('줄 끝 @minho') = 'minho', '본문 끝');
select tests.ok(pg_temp.mentioned(E'@minho\n다음 줄') = 'minho', '줄 끝');
select tests.ok(pg_temp.mentioned('@minho? 맞아?') = 'minho', '"@이름?"');

-- 엣지: 한글·밑줄·최대 길이(15자), 같은 사람 두 번, 여러 명, 점 뒤에 글자가 이어지면 점 앞까지가 이름
select tests.ok(pg_temp.mentioned('@김민호. 고마워요') = '김민호', '한글 닉네임 + 마침표');
select tests.ok(pg_temp.mentioned('@mi_nho.') = 'mi_nho', '밑줄 닉네임 + 마침표');
select tests.ok(pg_temp.mentioned('@abcdefghijklmno.') = 'abcdefghijklmno', '15자 닉네임 + 마침표');
select tests.ok((select count(*) from notifications n join comments c on c.id = n.comment_id
                 where c.content = '@minho @minho.' and n.type = 'mention') = 1, '같은 사람 두 번 → 알림 한 번');
select tests.ok(pg_temp.mentioned('@minho, @김민호!') = 'minho,김민호', '여러 명 (쉼표·느낌표)');
select tests.ok(pg_temp.mentioned('@minho.kim 이라고 써도') = 'minho', '"@minho.kim" → minho (닉네임에 점이 없음)');

-- 기존 동작 그대로: 공백 뒤 멘션. 한글 바로 뒤 @는 20261228200000부터 이메일처럼 멘션 아님 (@ 앞이 어느 나라든 글자면)
select tests.ok(pg_temp.mentioned('@minho 안녕') = 'minho', '공백으로 끝나는 멘션');
select tests.ok(pg_temp.mentioned('안녕@minho') = '', '한글 바로 뒤 @는 멘션 아님');

-- 막혀야 함: 없는 이름, 이메일 주소, 더 긴 이름의 앞부분, 본인
select tests.ok(pg_temp.mentioned('@nobody.') = '', '없는 닉네임 → 알림 없음');
select tests.ok(pg_temp.mentioned('연락은 test@gmail.com 으로') = '', '이메일(test@gmail.com)은 gmail 멘션 아님');
select tests.ok(pg_temp.mentioned('minho@gmail.com') = '', '이메일 앞부분의 닉네임도 멘션 아님');
select tests.ok(pg_temp.mentioned('@abcdefghijklmnop') = '', '16자 이름은 15자 닉네임의 멘션이 아님');
select tests.ok(pg_temp.mentioned('나 @alice.') = '', '본인 멘션 → 알림 없음');

-- 글 작성자를 멘션하면 멘션 알림 하나만 (댓글 알림과 중복 없음), 멘션 없는 댓글은 글 작성자에게 댓글 알림
select tests.ok((select string_agg(n.type, ',') from notifications n join comments c on c.id = n.comment_id
                 where c.content = '@bob.' and n.receiver_id = tests.id('bob')) = 'mention', '글 작성자 멘션 → mention 하나');
select tests.ok((select string_agg(n.type, ',') from notifications n join comments c on c.id = n.comment_id
                 where c.content = '@nobody.' and n.receiver_id = tests.id('bob')) = 'comment', '멘션 없으면 글 작성자에게 comment');

rollback;
