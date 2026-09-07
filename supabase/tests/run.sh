#!/usr/bin/env bash
#
# Runs every migration then every test against a throwaway Postgres. Touches nothing
# real — no Supabase project, no credentials, no network.
#
#   ./supabase/tests/run.sh
#
# Needs Docker running (OrbStack). Each test file asserts inside a transaction and
# rolls back, so they neither depend on nor affect each other.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
NAME="wt-pgtest-$$"

docker ps >/dev/null 2>&1 || { echo "Docker is not running. Start OrbStack and retry."; exit 1; }

docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD=pg postgres:17-alpine >/dev/null
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT
# -h 127.0.0.1, NOT the default socket. The postgres image runs a TEMPORARY server during
# initdb that listens on the socket only, so a socket-based pg_isready reports ready, the
# migrations start, and then that server shuts down mid-run — "terminating connection due
# to administrator command". Over TCP, ready means the real server.
until docker exec "$NAME" pg_isready -U postgres -q -h 127.0.0.1 2>/dev/null; do sleep 0.4; done

run() { docker exec -i "$NAME" psql -v ON_ERROR_STOP=1 -U postgres -q "$@"; }

run < "$ROOT/supabase/tests/auth-stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "-- migration $(basename "$f")"
  run < "$f"
done

failed=0
for f in "$ROOT"/supabase/tests/*.sql; do
  case "$(basename "$f")" in auth-stub.sql) continue ;; esac
  echo "== $(basename "$f")"
  if ! out=$(run < "$f" 2>&1); then failed=1; fi
  echo "$out" | grep -E 'PASSED|FAILED|ERROR' || true
  echo "$out" | grep -q 'FAILED\|ERROR' && failed=1 || true
done

[ "$failed" -eq 0 ] && echo && echo "all green" || { echo; echo "FAILURES ABOVE"; exit 1; }
