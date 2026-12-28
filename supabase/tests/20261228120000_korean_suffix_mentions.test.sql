-- 20261228120000_korean_suffix_mentions: "@minho님"·"@민호야"처럼 한글 호칭·조사가 붙은 멘션 (todo2 D-81)
--   정확히 맞는 닉네임이 우선, 없으면 뒤 글자가 정해진 호칭·조사일 때만 앞부분 닉네임 (가장 긴 앞부분부터)
begin;

create function pg_temp.mentioned(body text) returns text language sql as $$
  select coalesce(string_agg(p.username, ',' order by p.username collate "C"), '')
  from public.notifications n
  join public.comments c on c.id = n.comment_id
  join public.profiles p on p.id = n.receiver_id
  where c.content = body and n.type = 'mention'
$$;

select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('minho'), tests.create_user('no');
select tests.create_user('kor', null, '{"username": "민호"}');
select tests.create_user('kor2', null, '{"username": "민호야"}');
select tests.create_user('kor3', null, '{"username": "도도"}');
insert into posts (id, author_id, city_id, category, content) values (tests.id('post'), tests.id('bob'), 'seoul', 'tip', '글');

select tests.login(tests.id('alice'));
insert into comments (post_id, author_id, content)
select tests.id('post'), tests.id('alice'), body from unnest(array[
  '@minho님 고마워요', '@minho씨, 확인 부탁', '@민호님이 말한 곳', '@minho한테 물어봐', '@minho님께서 알려 줌', '@도도는 어때?', '@minho에게.',
  '@민호야', '@민호 @민호님 둘 다',
  '@notion 써 봤어?', '@민호네집 갈래', '@minhoo', '@nobody님', '메일 x@minho님 으로', '@no님'
]) body;
select tests.logout();

-- 되어야 함: 호칭·조사(한 개 또는 호칭+조사)를 떼고 앞부분 닉네임
select tests.ok(pg_temp.mentioned('@minho님 고마워요') = 'minho', '"@이름님"');
select tests.ok(pg_temp.mentioned('@minho씨, 확인 부탁') = 'minho', '"@이름씨,"');
select tests.ok(pg_temp.mentioned('@민호님이 말한 곳') = '민호', '"@이름님이" (호칭+조사)');
select tests.ok(pg_temp.mentioned('@minho한테 물어봐') = 'minho', '"@이름한테"');
select tests.ok(pg_temp.mentioned('@minho님께서 알려 줌') = 'minho', '"@이름님께서"');
select tests.ok(pg_temp.mentioned('@도도는 어때?') = '도도', '조사 "는" (닉네임 끝 글자와 같은 "도"도 헷갈리지 않음)');
select tests.ok(pg_temp.mentioned('@minho에게.') = 'minho', '"@이름에게."');
select tests.ok(pg_temp.mentioned('@no님') = 'no', '2자 닉네임 + 님');
-- 정확히 맞는 닉네임이 우선: "민호야"라는 사람이 있으면 그 사람 (민호 아님)
select tests.ok(pg_temp.mentioned('@민호야') = '민호야', '정확히 맞는 닉네임 우선');
-- 같은 사람을 두 번(다른 모양으로) 불러도 알림 한 번
select tests.ok((select count(*) from notifications n join comments c on c.id = n.comment_id
                 where c.content = '@민호 @민호님 둘 다' and n.type = 'mention') = 1, '@민호·@민호님 → 알림 한 번');

-- 막혀야 함: 정해진 글자가 아닌 것으로 끝나는 앞부분 맞추기, 없는 이름, 이메일
select tests.ok(pg_temp.mentioned('@notion 써 봤어?') = '', '"@notion"은 "no"에게 안 감');
select tests.ok(pg_temp.mentioned('@민호네집 갈래') = '', '"@민호네집"은 "민호"에게 안 감');
select tests.ok(pg_temp.mentioned('@minhoo') = '', '"@minhoo"는 "minho"에게 안 감');
select tests.ok(pg_temp.mentioned('@nobody님') = '', '없는 닉네임 + 님');
select tests.ok(pg_temp.mentioned('메일 x@minho님 으로') = '', '이메일 모양은 그대로 멘션 아님');

-- 내부 함수는 직접 못 부름
select tests.ok(not has_function_privilege('authenticated', 'private.mention_target(text)', 'EXECUTE'), 'mention_target은 API에서 못 부름');

rollback;
