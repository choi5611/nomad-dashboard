-- 20261229020000_drop_old_backups_and_qa_report: 12-22 백업 표 4개를 지우고, 다른 private 표·12-28 백업은 남기고, QA끼리 신고는 없음
begin;

select tests.ok(to_regclass('private.chat_rooms_owner_fix_20261222') is null
  and to_regclass('private.direct_messages_nickname_fix_20261222') is null
  and to_regclass('private.orphan_anonymous_message_senders_20261222') is null
  and to_regclass('private.orphan_direct_messages_20261222') is null, '12-22 백업 표 4개는 없음');
-- 회귀: private 스키마를 통째로 지우거나 이름 패턴으로 지우지 않았는지 (12-28 백업은 2027-01-11에 지울 때 이 줄도 고침)
select tests.ok(to_regclass('private.country_lookups') is not null, 'private의 다른 표는 그대로');
select tests.ok(to_regclass('private.direct_messages_nickname_d01_20261228') is not null, '12-28 백업은 2027-01-11까지 남음');
select tests.ok((select count(*) = 0 from public.reports r
                 join public.profiles a on a.id = r.reporter_id join public.profiles b on b.id = r.target_user_id
                 where a.is_test and b.is_test), 'QA 계정끼리 한 시험 신고는 없음');

rollback;
