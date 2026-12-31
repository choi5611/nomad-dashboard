-- 기존 규칙(마이그레이션 이전부터 운영에 있던 것 포함): XP는 DB 트리거만 준다
--   글 +10 / 글 삭제 -10과 그 글이 받은 좋아요 XP(작성자, D-85) / 받은 좋아요 +2, 취소 -2(자기 글 좋아요는 0) / 방문 인증 +50(도시마다 한 번) / 도시 발견 +100
--   빼는 것은 0 아래로 안 내려감. 사용자는 xp·badges를 직접 못 바꿈. 댓글 +5/-5는 20261221223100 테스트에 있음
begin;

create function pg_temp.xp(name text) returns int language sql as $$
  select xp from public.profiles where id = tests.id(name)
$$;
-- 앱이 넣는 글은 id를 정할 수 없어 본문으로 찾음
create function pg_temp.post(body text) returns uuid language sql as $$
  select id from public.posts where content = body
$$;
-- 막혀야 함: RLS로 0행이거나 권한 오류 (grant를 더 좁혀도 같은 뜻)
create function pg_temp.blocked(sql text) returns void language plpgsql as $$
declare n int;
begin
  begin
    execute sql;
    get diagnostics n = row_count;
  exception when insufficient_privilege then
    return;
  end;
  if n <> 0 then
    raise exception 'FAIL 막혀야 하는데 %행  <- %', n, sql;
  end if;
end $$;

-- 준비 (postgres): 공식 도시 서울 (postgres가 넣은 도시는 XP 없음)
select tests.create_user('alice'), tests.create_user('bob'), tests.create_user('carol');
insert into cities (name, display_name, lat, lng, timezone, country_code, currency_code)
  values ('seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul', 'KR', 'KRW');
-- 방문 인증은 서버가 정한 나라의 도시만 (20261223100000): 한국에서 접속한 것으로
update profiles set country_code = 'KR' where id in (tests.id('alice'), tests.id('bob'));
select tests.ok(pg_temp.xp('alice') = 0 and pg_temp.xp('bob') = 0 and pg_temp.xp('carol') = 0, '가입 직후 XP 0');

-------------------------------------------------------------------------------
-- 되어야 함
-------------------------------------------------------------------------------
-- 글 +10 (WritePostForm.tsx 모양)
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'tip', 'alice 글1')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 10, '글 작성 +10');

-- 남이 누른 좋아요 +2, 누른 사람은 0 (usePostLike.ts 모양)
select tests.login(tests.id('bob'));
select tests.expect_rows($$insert into likes (post_id, user_id) values (pg_temp.post('alice 글1'), tests.id('bob'))$$, 1);
select tests.login(tests.id('carol'));
select tests.expect_rows($$insert into likes (post_id, user_id) values (pg_temp.post('alice 글1'), tests.id('carol'))$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 14 and pg_temp.xp('bob') = 0 and pg_temp.xp('carol') = 0, '좋아요 2개 → 작성자 +4, 누른 사람 0');

-- 좋아요 취소 -2, 다시 누르면 +2 (누르고 빼기를 반복해도 남는 것 없음)
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from likes where post_id = pg_temp.post('alice 글1') and user_id = tests.id('bob')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 12, '좋아요 취소 -2');
select tests.login(tests.id('bob'));
select tests.expect_rows($$insert into likes (post_id, user_id) values (pg_temp.post('alice 글1'), tests.id('bob'))$$, 1);
select tests.expect_rows($$delete from likes where post_id = pg_temp.post('alice 글1') and user_id = tests.id('bob')$$, 1);
select tests.expect_rows($$insert into likes (post_id, user_id) values (pg_temp.post('alice 글1'), tests.id('bob'))$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 14, '좋아요 눌렀다 뺐다 반복 → 지금 눌린 수만큼만');

-- 방문 인증 +50 (DashboardOverlay.tsx 모양, city_id는 소문자 표시 이름)
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into visits (user_id, city_id) values (tests.id('alice'), 'seoul')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 64, '방문 인증 +50');

-- 도시 발견 +100 (useStore.ts 모양)
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into cities (name, display_name, lat, lng, country_code, timezone, currency_code, priority) values ('tbilisi', 'Tbilisi', 41.7151, 44.8271, 'KR', 'Asia/Tbilisi', 'GEL', 3)$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 164, '도시 발견 +100');

-------------------------------------------------------------------------------
-- 엣지: 자기 글 좋아요는 XP 없음 (누르기·취소 모두)
-------------------------------------------------------------------------------
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into likes (post_id, user_id) values (pg_temp.post('alice 글1'), tests.id('alice'))$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 164, '자기 글 좋아요 +0');
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from likes where post_id = pg_temp.post('alice 글1') and user_id = tests.id('alice')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 164, '자기 글 좋아요 취소 -0');

-------------------------------------------------------------------------------
-- 막혀야 함: 같은 보상 두 번, 남의 이름으로 보상, XP 직접 조작
-------------------------------------------------------------------------------
select tests.login(tests.id('bob'));
-- 같은 글에 좋아요 두 번
select tests.expect_error($$insert into likes (post_id, user_id) values (pg_temp.post('alice 글1'), tests.id('bob'))$$, '23505');
-- carol 이름으로 좋아요 (carol의 좋아요 취소·재등록으로 XP 흔들기)
select tests.expect_error($$insert into likes (post_id, user_id) values (pg_temp.post('alice 글1'), tests.id('carol'))$$, 'row-level security');
-- 남의 좋아요 지우기·옮기기
select pg_temp.blocked($$delete from likes where user_id = tests.id('carol')$$);
select pg_temp.blocked($$update likes set user_id = tests.id('bob') where user_id = tests.id('carol')$$);
-- 남의 글 지우기 (작성자 XP -10 시키기)
select pg_temp.blocked($$delete from posts where id = pg_temp.post('alice 글1')$$);
-- 남 이름으로 글 쓰기 (남에게 +10)
select tests.expect_error($$insert into posts (author_id, city_id, category, content) values (tests.id('carol'), 'seoul', 'tip', 'carol인 척')$$, 'row-level security');
-- 남의 방문 인증 (남에게 +50)
select tests.expect_error($$insert into visits (user_id, city_id) values (tests.id('carol'), 'seoul')$$, 'row-level security');
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 164 and pg_temp.xp('bob') = 0 and pg_temp.xp('carol') = 0, '막힌 시도 뒤 XP 그대로');
select tests.ok((select count(*) from likes where post_id = pg_temp.post('alice 글1')) = 2, '막힌 시도 뒤 좋아요 2개 그대로');

-- 같은 도시 두 번 방문, 없는 도시, 대소문자가 다른 도시 이름
select tests.login(tests.id('alice'));
select tests.expect_error($$insert into visits (user_id, city_id) values (tests.id('alice'), 'seoul')$$, '23505');
select tests.expect_error($$insert into visits (user_id, city_id) values (tests.id('alice'), 'atlantis')$$, 'unknown city');
select tests.expect_error($$insert into visits (user_id, city_id) values (tests.id('alice'), 'Seoul')$$, 'unknown city');
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 164, '중복·없는 도시 방문은 XP 없음');

-- XP·뱃지 직접 쓰기: 본인 것도 남의 것도 권한 오류
select tests.login(tests.id('bob'));
select tests.expect_error($$update profiles set xp = 99999 where id = tests.id('bob')$$, 'permission denied for table profiles');
select tests.expect_error($$update profiles set xp = 0 where id = tests.id('alice')$$, 'permission denied for table profiles');
select tests.expect_error($$update profiles set xp = 99999, bio = 'x' where id = tests.id('bob')$$, 'permission denied for table profiles');
select tests.expect_error($$update profiles set badges = '["gold"]' where id = tests.id('bob')$$, 'permission denied for table profiles');
-- 예전 클라이언트가 쓰던 XP 증가 RPC는 없어야 함
select tests.expect_error($$select public.increment_xp(tests.id('bob'), 100)$$, '42883');
select tests.login_anon();
select tests.expect_error($$update profiles set xp = 0$$, 'permission denied for table profiles');
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 164 and pg_temp.xp('bob') = 0, '직접 쓰기 시도 뒤 XP 그대로');
select tests.ok((select badges from profiles where id = tests.id('bob')) = '[]', '뱃지 그대로');

-------------------------------------------------------------------------------
-- 엣지: 글 삭제
-------------------------------------------------------------------------------
-- 작성자가 지우면 -10과 받은 좋아요 XP(남이 누른 2개 × 2)도 회수, 글에 달린 좋아요는 함께 지워짐 (D-85, 20261228140000)
-- 자기 좋아요는 받은 XP가 없어 빼지 않음, 함께 지워지는 좋아요가 한 번 더 빼지 않음 (정확히 -14)
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into likes (post_id, user_id) values (pg_temp.post('alice 글1'), tests.id('alice'))$$, 1);
select tests.expect_rows($$delete from posts where id = pg_temp.post('alice 글1')$$, 1);
select tests.logout();
select tests.ok(not exists (select 1 from likes), '글 삭제로 좋아요도 지워짐');
select tests.ok(pg_temp.xp('alice') = 150, '글 삭제 -10, 받은 좋아요 XP -4 (자기 좋아요 0, 두 번 안 깎음): ' || pg_temp.xp('alice'));
select tests.ok(pg_temp.xp('bob') = 0 and pg_temp.xp('carol') = 0, '좋아요 누른 사람 XP 그대로');

-- 0 아래로 안 내려감: 좋아요 취소, 글 삭제
update profiles set xp = 0 where id = tests.id('alice');
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'tip', 'alice 글2')$$, 1);
select tests.login(tests.id('bob'));
select tests.expect_rows($$insert into likes (post_id, user_id) values (pg_temp.post('alice 글2'), tests.id('bob'))$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 12, '글 +10, 좋아요 +2');
update profiles set xp = 1 where id = tests.id('alice');
select tests.login(tests.id('bob'));
select tests.expect_rows($$delete from likes where post_id = pg_temp.post('alice 글2')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 0, 'XP 1에서 좋아요 취소 → 0');
update profiles set xp = 5 where id = tests.id('alice');
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from posts where id = pg_temp.post('alice 글2')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 0, 'XP 5에서 글 삭제 → 0');
-- 엣지: 좋아요가 많아 회수할 양이 XP보다 커도 0에서 멈춤
select tests.login(tests.id('alice'));
select tests.expect_rows($$insert into posts (author_id, city_id, category, content) values (tests.id('alice'), 'seoul', 'tip', 'alice 글3')$$, 1);
select tests.login(tests.id('bob'));
select tests.expect_rows($$insert into likes (post_id, user_id) values (pg_temp.post('alice 글3'), tests.id('bob'))$$, 1);
select tests.login(tests.id('carol'));
select tests.expect_rows($$insert into likes (post_id, user_id) values (pg_temp.post('alice 글3'), tests.id('carol'))$$, 1);
select tests.logout();
update profiles set xp = 12 where id = tests.id('alice');
select tests.login(tests.id('alice'));
select tests.expect_rows($$delete from posts where id = pg_temp.post('alice 글3')$$, 1);
select tests.logout();
select tests.ok(pg_temp.xp('alice') = 0, 'XP 12에서 좋아요 2개 받은 글 삭제(-14) → 0');

-- 서비스 키·대시보드(auth.uid() 없음)로 넣고 지운 글도 작성자에게 +10/-10 (현재 동작)
insert into posts (id, author_id, city_id, category, content) values (tests.id('svc'), tests.id('carol'), 'seoul', 'tip', '서비스 키 글');
select tests.ok(pg_temp.xp('carol') = 10, '서비스 키 글 +10');
insert into likes (post_id, user_id) values (tests.id('svc'), tests.id('bob'));
select tests.ok(pg_temp.xp('carol') = 12, '서비스 키 글에 받은 좋아요 +2');
delete from posts where id = tests.id('svc');
select tests.ok(pg_temp.xp('carol') = 0, '운영자(서비스 키) 삭제도 글 -10, 받은 좋아요 -2: ' || pg_temp.xp('carol'));
select tests.ok(pg_temp.xp('bob') = 0, '좋아요 누른 사람 XP 그대로');

rollback;
