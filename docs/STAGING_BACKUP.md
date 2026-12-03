# Authorized staging backup

No production connection is permitted. Configure the staging-backup GitHub environment restricted to main, with STAGING_DB_URL (staging session pooler, port 5432, sslmode=require) and BACKUP_RECIPIENT (public Age recipient). Keep the private identity outside GitHub. Configuration, freeze, dispatch and restoration each require separate owner approval. Verify write freeze and capture original grants before dispatching Authorized staging backup with BACKUP. Never paste credentials into chat or logs.

Download encrypted-staging-backup within seven days. Verify the outer SHA256 checksum, decrypt with the owner-controlled Age identity on a trusted machine, and verify the inner SHA256SUMS. Age and checksum tools do not require Docker. Keep ciphertext and sidecar in protected offline storage; never upload plaintext or the private key. Record recovery evidence privately.

The export includes roles, schema, data and migration history. Separate exports require a consistent freeze; managed Auth settings, Storage objects and schema customizations require separate inventory. CI exercises mocked export failures and real CLI export/restore of synthetic PostgreSQL 17 fixtures only. It does not restore the actual staging archive. Actual recovery requires a separately approved isolated restore environment and secure access to decrypted data; do not restore over staging or production. Stop before migrations if recovery cannot be verified or an explicit alternative recovery gate is not approved. No production safeguards are changed.

The protected entry point validates authorization and connection configuration before sourcing scripts/lib/backup-core.sh. The library generates the existing encrypted archive contract; the synthetic restoration regression now calls the same library with disposable loopback PostgreSQL fixtures and verifies both checksums and the coverage manifest.

Full and backup CI modes run the targeted recovery activities; presentation and lightweight modes omit executable backup/restore. The protected export remains independent of PR CI. See [CI responsibilities](CI_RESPONSIBILITIES.md).
