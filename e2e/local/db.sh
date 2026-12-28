#!/usr/bin/env bash
# 로컬 Supabase(`supabase start --workdir e2e`)에 저장소 스키마를 올린다: supabase/baseline.sql + 그 뒤 마이그레이션 (운영 DB와 상관없음)
# 다시 돌리면 새 마이그레이션만 적용. 처음부터 다시: supabase db reset --workdir e2e 뒤 이 스크립트
set -euo pipefail
db=${1:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
root=$(cd "$(dirname "$0")/../.." && pwd)
psql() { PGOPTIONS='-c client_min_messages=warning' command psql "$db" -X -q -v ON_ERROR_STOP=1 "$@"; }
if [ "$(psql -Atc "select count(*) from pg_namespace where nspname = 'private'")" = 0 ]; then
  # migrate.sh가 읽고 쓰는 기록 표 (CLI 자동 마이그레이션을 꺼서 없음)
  # 로컬 스택이 미리 넣은 postgres 기본 권한을 비워 CI 비교용 빈 DB와 같게 (운영 값은 baseline이 다시 넣음). 안 비우면 keep_alive 권한이 운영보다 넓어짐
  for t in tables sequences functions; do
    psql -c "alter default privileges for role postgres in schema public revoke all on $t from anon, authenticated, service_role"
  done
  psql -c 'create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, name text)'
  # supabase_admin 기본 권한 줄은 로컬 postgres 계정이 못 바꿈 (supabase_admin은 이 스키마에 객체를 만들지 않아 테스트와 무관)
  grep -v '^alter default privileges for role supabase_admin ' "$root/supabase/baseline.sql" | psql
fi
PGOPTIONS='-c client_min_messages=warning' bash "$root/supabase/migrate.sh" "$db"
