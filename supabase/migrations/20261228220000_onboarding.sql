-- 가입 뒤 한 화면 온보딩 (todo2 D-47 2안 + D-59 1안): 닉네임 확인 + 이용약관·개인정보 처리방침 동의 + 만 14세 이상 확인을 한 번에 받고 시각을 남긴다
-- onboarded_at이 비어 있으면(아직 안 함) 웹·앱이 닫을 수 없는 창을 띄움. 새 가입자와 이미 가입한 사람 모두 비어 있어 다음 방문 때 한 번 봄
-- 두 칸 모두 서버만 씀: profiles는 칸 단위 UPDATE 권한만 있어 새 칸은 사용자가 원래 못 씀 (terms_version·terms_accepted_at과 같음)
-- 읽기는 프로필처럼 공개(테이블 SELECT)라 D-27 3단계에서 공개 칸 목록에 넣지 않는다 (본인은 get_my_profile = select *로 읽음)
alter table public.profiles add column onboarded_at timestamptz, add column age_confirmed_at timestamptz;

-- 오류: not_authenticated / 닉네임 규칙 위반은 CHECK profiles_username_format(23514), 다른 사람과 겹치면 unique(23505),
-- 30일 안에 이미 바꾼 닉네임을 또 바꾸면 enforce_username_cooldown 문구 그대로 (웹은 셋 다 이미 안내 문구가 있음)
-- 이미 마친 사람이 다시 불러도(두 번 누름·다른 탭) 아무것도 바꾸지 않음: 처음 동의·확인 시각이 남고, 닉네임은 설정에서 바꾸는 길로만
create function public.complete_onboarding(p_username text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  update public.profiles
     set username = p_username,
         -- 지금 시행 중인 문서 버전 = 칸 기본값 (문서를 고칠 때 새 마이그레이션이 기본값을 바꿈, 20261228160000). 버전 사본을 따로 두지 않음
         terms_version = default,
         terms_accepted_at = now(),
         age_confirmed_at = now(),
         onboarded_at = now()
   where id = auth.uid() and onboarded_at is null;
end $$;

revoke all on function public.complete_onboarding(text) from public, anon;
grant execute on function public.complete_onboarding(text) to authenticated;

-- QA 테스트 계정 5개(20261222110000)와 탈퇴 시험 계정 2개(20261226100100, 남아 있으면)는 운영 확인용이라 온보딩을 마친 것으로 둠 (창에 막히지 않게)
-- 운영자 계정이라 동의·나이 확인 시각은 비워 둠
update public.profiles set onboarded_at = now()
 where id in (select ('aaaaaaaa-0000-4000-8000-00000000000' || n)::uuid from generate_series(1, 5) n
              union all
              select ('aaaaaaaa-0000-4000-8000-0000000000d' || n)::uuid from generate_series(1, 2) n);

-- 되돌리기: drop function public.complete_onboarding(text); alter table public.profiles drop column onboarded_at, drop column age_confirmed_at;
