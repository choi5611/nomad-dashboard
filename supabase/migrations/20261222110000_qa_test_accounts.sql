-- QA 테스트 계정 5개 (qa1~qa5@example.com, 닉네임 qa_tester1~5). 사용자 승인 2026-12-22
-- 기능 확인용. 비밀번호는 저장소 밖에 보관하고 여기에는 bcrypt 해시만 둔다. 이메일 확인 완료 상태로 만들어 메일이 나가지 않는다
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', ('aaaaaaaa-0000-4000-8000-00000000000' || n)::uuid,
  'authenticated', 'authenticated', 'qa' || n || '@example.com',
  '$2a$10$4r1wqJZyXem6SL2Km1twPeO/wzqJuDumUJGsepPc41Gacv3Ja1Yli', now(),
  '{"provider":"email","providers":["email"]}', jsonb_build_object('username', 'qa_tester' || n), now(), now(),
  '', '', '', ''
from generate_series(1, 5) n
on conflict (id) do nothing;

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select u.id::text, u.id, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now()
from auth.users u
where u.id in (select ('aaaaaaaa-0000-4000-8000-00000000000' || n)::uuid from generate_series(1, 5) n)
on conflict do nothing;
