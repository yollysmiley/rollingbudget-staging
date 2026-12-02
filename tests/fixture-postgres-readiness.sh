#!/usr/bin/env bash
# Only used with disposable synthetic PostgreSQL containers.
wait_for_fixture_postgres() {
  local container="$1" attempt
  for ((attempt=1; attempt<=60; attempt++)); do
    if timeout 5s docker exec -e PGPASSWORD=fixture-only -e PGCONNECT_TIMEOUT=2 "$container" psql -X -w -h 127.0.0.1 -U postgres -d postgres -v ON_ERROR_STOP=1 -Atqc 'SELECT 1' >/dev/null 2>&1; then
      return 0
    fi
    if [[ "$(docker inspect --format '{{.State.Running}}' "$container" 2>/dev/null)" != true ]]; then
      break
    fi
    sleep 1
  done
  printf 'Synthetic PostgreSQL readiness failed: %s\n' "$container" >&2
  docker inspect --format 'status={{.State.Status}} exit={{.State.ExitCode}}' "$container" >&2 || true
  return 1
}
