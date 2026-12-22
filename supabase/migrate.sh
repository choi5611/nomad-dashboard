#!/usr/bin/env bash
# supabase/migrations/*.sql 중 대상 DB의 supabase_migrations.schema_migrations에 기록이 없는 것만 파일 이름(=버전) 순으로 적용한다.
# 파일 하나 = 트랜잭션 하나: 적용과 기록을 같이 커밋하고, 실패하면 둘 다 롤백돼 다음 실행(고친 파일 포함)에서 다시 시도된다.
# 사용: bash supabase/migrate.sh <psql 접속 문자열>   (CI migrate job은 운영, db-test job은 운영 스키마를 올린 빈 postgres에)
set -euo pipefail
db=${1:?psql 접속 문자열이 필요함}
dir=$(dirname "$0")/migrations
psql() { command psql "$db" -X -q -v ON_ERROR_STOP=1 "$@"; }

# 기록을 남기기 전(main push의 git diff로 고르던 때)에 운영에 이미 적용된 버전. 이미 있으면 아무 일 없음
# 이 목록 밖의 파일이 옛 방식으로 운영에 들어갔다면 여기에 추가해야 다시 적용되지 않는다 (CI db-test의 "Check seed list"가 검사)
psql -c "insert into supabase_migrations.schema_migrations (version, name) values
  ('20261101090001', 'notifications_comment_id'),
  ('20261101090002', 'realtime_rooms_publication'),
  ('20261101090003', 'visits_respect_private_log'),
  ('20261101090004', 'friend_requests_pending_only'),
  ('20261101090005', 'xp_farming_guards'),
  ('20261101090006', 'storage_upload_limits'),
  ('20261101090007', 'profiles_created_at'),
  ('20261101090008', 'cleanup_dead_db_objects'),
  ('20261101090009', 'notifications_via_triggers'),
  ('20261101090010', 'anonymous_lounge_messages'),
  ('20261215100000', 'room_invite_friends_only_block_system_prefix'),
  ('20261215100100', 'rate_limit_and_length_limits'),
  ('20261215100200', 'storage_delete_policy_and_mime_types'),
  ('20261221214457', 'restrict_update_columns'),
  ('20261221223000', 'handle_new_user_unique_name'),
  ('20261221223100', 'comment_xp_reclaim_own_only'),
  ('20261221230000', 'restrict_insert_columns'),
  ('20261221233000', 'lounge_privacy'),
  ('20261222090000', 'room_owner_transfer_and_delete'),
  ('20261222090100', 'group_history_after_join'),
  ('20261222090200', 'delete_own_message_5min'),
  ('20261222100000', 'lounge_owner_privacy'),
  ('20261222100100', 'mention_trailing_punctuation'),
  ('20261222110000', 'qa_test_accounts')
on conflict (version) do nothing"

applied=$(psql -Atc 'select version from supabase_migrations.schema_migrations')
n=0
# 버전이 14자리 고정이라 glob 정렬이 로캘과 상관없이 버전 순
for f in "$dir"/*.sql; do
  base=$(basename "$f" .sql)
  if [[ ! $base =~ ^([0-9]{14})_([a-z0-9_]+)$ ]]; then
    echo "::error file=$f::마이그레이션 파일 이름은 <14자리 버전>_<소문자·숫자·_>.sql 이어야 함"
    exit 1
  fi
  v=${BASH_REMATCH[1]} name=${BASH_REMATCH[2]}
  grep -qx "$v" <<<"$applied" && continue
  # 파일 안의 COMMIT이 바깥 트랜잭션을 끝내면 적용과 기록이 따로 커밋될 수 있음
  if grep -qiE '^[[:space:]]*(commit|rollback)[[:space:]]*;' "$f"; then
    echo "::error file=$f::마이그레이션 파일에 COMMIT/ROLLBACK을 넣지 말 것 (트랜잭션은 이 스크립트가 감쌈)"
    exit 1
  fi
  echo "적용: $f"
  # 결과 행은 출력하지 않음 (공개 저장소 CI 로그)
  psql -o /dev/null --single-transaction -f "$f" \
    -c "insert into supabase_migrations.schema_migrations (version, name) values ('$v', '$name')"
  n=$((n + 1))
done
echo "적용한 마이그레이션: ${n}개"
