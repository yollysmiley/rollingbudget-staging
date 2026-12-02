# Source-only backup generation library. Caller validates connection and owns cleanup.
backup_generate() (
  set -euo pipefail
  umask 077
  local url="$1" recipient="$2" work="$3"
  local -a files
  # Suppress tool output: errors may contain connection details or row data.
  dump() {
    if ! supabase db dump --db-url "$url" "$@" >"$work/tool.log" 2>&1; then
      echo "Database export failed; no artifact published" >&2
      exit 1
    fi
  }
  dump -f "$work/roles.sql" --role-only
  dump -f "$work/schema.sql"
  dump -f "$work/data.sql" --use-copy --data-only -x storage.buckets_vectors -x storage.vector_indexes
  dump -f "$work/history_schema.sql" --schema supabase_migrations
  dump -f "$work/history_data.sql" --use-copy --data-only --schema supabase_migrations
  files=(roles.sql schema.sql data.sql history_schema.sql history_data.sql)
  for f in "${files[@]}"; do test -s "$work/$f"; done
  printf '%s\n' 'Logical export; separate snapshots require a verified write freeze for cutover consistency. Auth configuration, storage objects and managed schema customizations require separate verification.' > "$work/coverage.txt"
  files+=(coverage.txt)
  (cd "$work" && sha256sum "${files[@]}" > SHA256SUMS)
  tar -C "$work" -cf - "${files[@]}" SHA256SUMS | gzip -n | age -r "$recipient" -o "$work/encrypted/backup.tar.gz.age"
  (cd "$work/encrypted" && sha256sum backup.tar.gz.age > backup.tar.gz.age.sha256)
)
