#!/usr/bin/env bash
set -euo pipefail
umask 077
# No staging access outside the protected manual workflow.
[[ "${GITHUB_REF:-}" == refs/heads/main && "${GITHUB_EVENT_NAME:-}" == workflow_dispatch && "${BACKUP_CONFIRMATION:-}" == BACKUP ]] || exit 1
: "${STAGING_DB_URL:?}" "${BACKUP_RECIPIENT:?}" "${BACKUP_OUTPUT:?}"
# Require the exact staging tenant and session pooler port; never print the URL.
python3 - <<'PY'
import os, urllib.parse
def reject(reason):
    raise SystemExit("Unexpected staging connection configuration: " + reason)

try:
    u = urllib.parse.urlsplit(os.environ['STAGING_DB_URL'])
    port = u.port
except (ValueError, UnicodeError):
    reject("malformed connection string")
if u.scheme not in ('postgres', 'postgresql'):
    reject("invalid connection protocol")
if u.username != 'postgres.phiscfwfuzeptetimdbo':
    reject("incorrect staging project username")
if not u.hostname or not u.hostname.endswith('.pooler.supabase.com'):
    reject("invalid session pooler hostname")
if port != 5432:
    reject("expected session pooler port 5432")
if u.path != '/postgres':
    reject("incorrect database name")
if not u.password:
    reject("missing password")
if urllib.parse.parse_qs(u.query) != {'sslmode': ['require']}:
    reject("expected sslmode=require with no additional query parameters")
PY
# Validate the recipient before connecting to the database.
printf '' | age -r "$BACKUP_RECIPIENT" >/dev/null
# Require a fresh output directory to prevent publishing stale artifacts.
[[ ! -e "$BACKUP_OUTPUT" ]] || exit 1
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/encrypted"
source "$(dirname "${BASH_SOURCE[0]}")/lib/backup-core.sh"
backup_generate "$STAGING_DB_URL" "$BACKUP_RECIPIENT" "$work"
mv "$work/encrypted" "$BACKUP_OUTPUT"

# Temporary hosted CI classification probe; do not merge.
