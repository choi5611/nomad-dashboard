-- 사용자 승인(2026-12-29 "백업은 지우고", "qa 시험 신고 지워주고"):
-- 2026-12-22 정리 때 남긴 백업 표 4개(운영 2·2·226·230줄, 12-25부터 매일 백업 저장소에 덤프가 쌓임)와 QA 계정끼리 한 시험 신고를 지운다.
-- private 스키마 자체와 그 안의 다른 표·함수(country_lookups, 차단 판정 등)는 그대로.
-- 2026-12-28 백업 private.direct_messages_nickname_d01_20261228은 2027-01-11까지 남긴다.
drop table if exists private.chat_rooms_owner_fix_20261222;
drop table if exists private.direct_messages_nickname_fix_20261222; -- 운영에서 손으로 만든 표라 마이그레이션 기록엔 없음
drop table if exists private.orphan_anonymous_message_senders_20261222;
drop table if exists private.orphan_direct_messages_20261222;

-- 2026-12-25 QA 시험 신고 한 줄(qa3 → qa4)만 id로 고정해서 지운다. 둘 다 QA(is_test) 계정일 때만 — 혹시 같은 id가 실제 신고면 안 지움.
-- reports를 가리키는 외래키 없음, VPN 확인 대기열(이 행보다 늦게 생김)은 비어 있음(12-29 확인)
delete from public.reports r
using public.profiles a, public.profiles b
where r.id = '3798a98f-1a94-492e-b5e1-8bf0dd17f9fc'
  and a.id = r.reporter_id and b.id = r.target_user_id and a.is_test and b.is_test;
