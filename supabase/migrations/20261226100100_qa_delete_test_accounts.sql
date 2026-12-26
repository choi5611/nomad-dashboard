-- 탈퇴(D-57) 운영 시험용 계정 2개 (qa-del1·qa-del2@example.com, 닉네임 qa_del1·qa_del2). 사용자 위임 2026-12-23 ("db에 계정을 새로 만들어서 확인")
-- 시험에서 두 계정 모두 화면·함수로 탈퇴해 사라지는 것이 정상. 비밀번호는 다른 QA 계정과 같고 저장소 밖에 보관, 여기에는 bcrypt 해시만
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', ('aaaaaaaa-0000-4000-8000-0000000000d' || n)::uuid,
  'authenticated', 'authenticated', 'qa-del' || n || '@example.com',
  '$2a$10$4r1wqJZyXem6SL2Km1twPeO/wzqJuDumUJGsepPc41Gacv3Ja1Yli', now(),
  '{"provider":"email","providers":["email"]}', jsonb_build_object('username', 'qa_del' || n), now(), now(),
  '', '', '', ''
from generate_series(1, 2) n
on conflict (id) do nothing;

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select u.id::text, u.id, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now()
from auth.users u
where u.id in (select ('aaaaaaaa-0000-4000-8000-0000000000d' || n)::uuid from generate_series(1, 2) n)
on conflict do nothing;
