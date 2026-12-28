-- 닉네임·@멘션에 모든 나라 글자 (일본어 やまだ·ユーザー, 중국어, 태국어 สมชาย·น้ำ, 힌디어 राहुल, 아랍어, 키릴·그리스, é ñ ü, 베트남어 등)
--   웹 src/utils/nicknameUtils.ts와 글자 하나까지 같은 규칙 (nicknameUtils.test가 이 파일의 글자 목록과 비교하고,
--   supabase/tests/20261228200000_unicode_usernames.test.sql의 예시 목록을 웹 테스트도 그대로 읽어 같은 답인지 봄)
--   - 글자: 유니코드 Alphabetic(모든 문자의 글자 + 대부분의 모음 부호) + 0-9 + _
--          + Alphabetic에 없는 인도계(0900-0DFF)·태국·라오·미얀마·크메르 결합 부호(비라마·누크타·성조: "น้ำ"의 ้, "कृष्ण"의 ्)
--     [[:alpha:]]는 정렬 규칙(collation)에 따라 달라서(운영 ICU = 글자만, 테스트 libc = 또 다름) PG 안에 든 유니코드 표를 쓰는 pg_c_utf8로 고정
--   - 길이 2~15 코드 포인트 (예전과 같음), NFC로 정규화된 모양만 (같아 보이는 다른 코드 순서로 같은 닉네임을 하나 더 만들지 못하게)
--   - 글자여도 안 쓰는 블록: 수식 글자·조합 악센트(ʼ ˈ, e+◌́ — é는 NFC로 붙은 한 글자만), 아랍어 늘임표 ـ, 한글 자모(ㅋㅋ·안 보이는 채움 문자, 예전처럼 막음),
--     흉내 내기용 장식·호환 글자(ℂ Ⅻ ⓐ ﬁ ﻣ ａ ｶ 𝐚 🅰 — 웹은 저장 전에 보통 글자로 바꿈). 띄어쓰기·문장부호·기호·이모지·안 보이는 글자(ZWSP·ZWJ·방향 제어·BOM·이체자 선택자)는 글자가 아니라 원래 안 됨
--   - 라틴 글자와 키릴·그리스 글자를 섞은 이름은 막음 (키릴 а로 쓴 "аdmin" 같은 흉내)
--   지금 있는 닉네임(영문·숫자·_·가-힣)은 모두 새 규칙에도 맞음. 중복 검사(username UNIQUE + lower(username) UNIQUE)는 그대로
-- 멘션: 이름 글자는 위 글자 중 닉네임에 쓸 수 있는 것까지("@민호ㅋㅋ" → 민호), @ 바로 앞이 위 글자면 멘션 아님(me@example.com, x@名前, 안녕@minho)
--   notify_on_comment는 20261228120000_korean_suffix_mentions.sql 정의에서 정규식만 바꿈
--
-- 되돌리기:
--   alter table public.profiles drop constraint profiles_username_format,
--     add constraint profiles_username_format check (username ~ '^[a-zA-Z0-9가-힣_]{2,15}$');  (새 규칙으로 만든 닉네임이 있으면 먼저 바꿔야 함)
--   notify_on_comment는 20261228120000_korean_suffix_mentions.sql의 정의로 create or replace

alter table public.profiles
  drop constraint profiles_username_format,
  add constraint profiles_username_format check (
    username is nfc normalized
    and (username collate "pg_c_utf8") ~ '^[[:alpha:]0-9_\u093C\u094D\u0951-\u0954\u09BC\u09CD\u09FE\u0A3C\u0A4D\u0ABC\u0ACD\u0AFD-\u0AFF\u0B3C\u0B4D\u0B55\u0BCD\u0C3C\u0C4D\u0CBC\u0CCD\u0D3B\u0D3C\u0D4D\u0DCA\u0E47-\u0E4E\u0EBA\u0EC8-\u0ECE\u1037-\u103A\u17C9-\u17D3\u17DD]{2,15}$'
    and username !~ '[\u02B0-\u036F\u0640\u1100-\u11FF\u1AB0-\u1AFF\u1DC0-\u1DFF\u2100-\u218F\u2460-\u24FF\u3130-\u318F\uA960-\uA97F\uD7B0-\uD7FF\uFB00-\uFFEF\U0001D400-\U0001D7FF\U0001F100-\U0001F1FF]'
    and not (username ~ '[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]' and username ~ '[\u0370-\u052F\u1C80-\u1C8F\u1F00-\u1FFF]')
  );

create or replace function public.notify_on_comment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_notified uuid[] := array[new.author_id];
  v_target uuid;
  v_mentions int := 0;
begin
  if new.parent_id is not null then
    select author_id into v_target from comments where id = new.parent_id;
    if v_target is not null and not v_target = any(v_notified) then
      insert into notifications (receiver_id, sender_id, type, post_id, comment_id)
      values (v_target, new.author_id, 'reply', new.post_id, new.id);
      v_notified := v_notified || v_target;
    end if;
  end if;

  for v_target in
    select t.id from (
      select private.mention_target(u.tok) as id, min(u.pos) as pos
      from (
        select m[1] as tok, i as pos
        from regexp_matches(new.content collate "pg_c_utf8", '(?<![[:alpha:]0-9_\u093C\u094D\u0951-\u0954\u09BC\u09CD\u09FE\u0A3C\u0A4D\u0ABC\u0ACD\u0AFD-\u0AFF\u0B3C\u0B4D\u0B55\u0BCD\u0C3C\u0C4D\u0CBC\u0CCD\u0D3B\u0D3C\u0D4D\u0DCA\u0E47-\u0E4E\u0EBA\u0EC8-\u0ECE\u1037-\u103A\u17C9-\u17D3\u17DD])@((?:(?![\u02B0-\u036F\u0640\u1100-\u11FF\u1AB0-\u1AFF\u1DC0-\u1DFF\u2100-\u218F\u2460-\u24FF\u3130-\u318F\uA960-\uA97F\uD7B0-\uD7FF\uFB00-\uFFEF\U0001D400-\U0001D7FF\U0001F100-\U0001F1FF])[[:alpha:]0-9_\u093C\u094D\u0951-\u0954\u09BC\u09CD\u09FE\u0A3C\u0A4D\u0ABC\u0ACD\u0AFD-\u0AFF\u0B3C\u0B4D\u0B55\u0BCD\u0C3C\u0C4D\u0CBC\u0CCD\u0D3B\u0D3C\u0D4D\u0DCA\u0E47-\u0E4E\u0EBA\u0EC8-\u0ECE\u1037-\u103A\u17C9-\u17D3\u17DD])+)', 'g') with ordinality as r(m, i)
      ) u
      group by 1
    ) t
    where t.id is not null
    order by t.pos
  loop
    exit when v_mentions >= 5;
    if not v_target = any(v_notified) then
      insert into notifications (receiver_id, sender_id, type, post_id, comment_id)
      values (v_target, new.author_id, 'mention', new.post_id, new.id);
      v_notified := v_notified || v_target;
      v_mentions := v_mentions + 1;
    end if;
  end loop;

  select author_id into v_target from posts where id = new.post_id;
  if v_target is not null and not v_target = any(v_notified) then
    insert into notifications (receiver_id, sender_id, type, post_id, comment_id)
    values (v_target, new.author_id, 'comment', new.post_id, new.id);
  end if;
  return new;
end $$;
