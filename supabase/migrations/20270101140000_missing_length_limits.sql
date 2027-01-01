-- 길이 제한이 빠져 있던 세 칸 (20261215100100에서 빠짐). 앱을 거치지 않으면 1MB도 들어갔고, 라운지 태그는 목록을 여는 모든 사람에게 내려감
-- 태그는 합쳐서 100자(입력칸 한도와 같음)·50개까지 — 빈 태그만 잔뜩 넣는 것도 막음. 소개 300자, 나만 보는 방 이름은 방 이름과 같은 50자
-- 운영 값은 모두 한도 안 (2027-01-01 확인: 태그 1개 2자, 방 별명 4자, 소개 없음)
-- 되돌리기: alter table public.chat_rooms drop constraint rooms_tags_len; alter table public.profiles drop constraint profiles_bio_len;
--   alter table public.room_members drop constraint room_members_custom_name_len;
alter table public.chat_rooms add constraint rooms_tags_len check (cardinality(tags) <= 50 and char_length(array_to_string(tags, ',', '')) <= 100);
alter table public.profiles add constraint profiles_bio_len check (char_length(bio) <= 300);
alter table public.room_members add constraint room_members_custom_name_len check (char_length(custom_name) <= 50);
