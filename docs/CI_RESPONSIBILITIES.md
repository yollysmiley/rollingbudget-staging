# Rolling Budget — CI responsibilities (staging)

This is the current CI contract for the PR #98 candidate, not evidence that the candidate has been deployed. Historical implementation details are retained in Git history and the [changelog](../CHANGELOG.md). See [browser acceptance](browser-tests.md), [live integration](live-staging-tests.md), [backup operations](STAGING_BACKUP.md) and [staging configuration](../STAGING.md).

## Workflow ownership

| Workflow | Trigger | Responsibility |
| --- | --- | --- |
| build-staging.yml | All PRs, main pushes, manual dispatch | One classification job; build and database validation; required postgres-contracts reporting; main-only Pages deployment; same-run protected integration on main pushes. |
| live-staging-tests.yml | Reusable call from primary main push; manual dispatch on main | Protected real authentication, API/B3 owner isolation, authenticated desktop/mobile browser coverage and cleanup. |
| authorized-staging-backup.yml | Manual main dispatch with BACKUP confirmation | Protected encrypted staging export; never a PR activity. |

The standalone PostgreSQL, authenticated-test-validation and historical logout diagnostics workflows are retired. Superseded PR runs may be cancelled; running main deployments are not cancelled by concurrency policy. Do not introduce workflow-level path filters that suppress required checks.

## Classification and required checks

The intended required check names are `build` and `postgres-contracts`. Classification runs once, using the immutable PR base checkout with persisted credentials disabled. The trusted resolver validates exact base/head/merge revisions and merge parents, and requires agreement between the PR diff and base-to-merge diff. Only modifications to regular non-executable files on exact allowlists qualify. Missing trusted code, Git errors, invalid revisions, additions, deletions, renames, permission changes, duplicates, unknown and mixed categories default to full validation. Main pushes and manual dispatch always use full mode. Never execute a PR-supplied classifier to grant exemptions. The invoking workflow is itself PR-controlled; trusted classification is not a complete boundary against malicious workflow edits. The maintainer must review workflow and classifier diffs before merge, and administrator branch-protection enforcement should be enabled.

| Activity | Lightweight | Presentation | Backup | Full |
| --- | --- | --- | --- | --- |
| Classification and required reporting | Yes | Yes | Yes | Yes |
| Checkout and Node 24 setup | No | Yes | Yes | Yes |
| npm ci, live preflight, Chromium, build | No | Yes | No | Yes |
| General Node unit/security suite | No | Yes | No | Yes |
| Targeted backup Node tests | No | No | Yes | No |
| Synthetic backup and restore | No | No | Yes | Yes |
| Desktop/mobile acceptance | No | Yes | No | Yes |
| Disposable PostgreSQL contracts | No | No | No | Yes |

The documentation allowlist is defined by scripts/classify-ci-changes.mjs (20 existing Markdown paths). BRAND_GUIDELINES.md and STAGING_WRITE_FREEZE.md require full validation because tests consume their contents. Presentation is restricted to styles/brand.css, styles/settings.css and styles/homepage.css. Backup mode is restricted to scripts/export-staging-backup.sh; changes to the shared backup library require full validation. Reassess dependencies before expanding these lists.

Build and postgres-contracts run despite failed dependencies to report their gates. Both require successful recognized classification. Full mode requires successful database execution; explicit exemptions require database skipped. Build also requires every selected step to succeed. A green exemption is not evidence that omitted tests executed.

## Regression ownership and isolation

- tests/ci-change-classification.test.mjs and tests/ci-impact-classification.test.mjs cover exact allowlists and malformed inputs; tests/ci-mode-resolution.test.mjs owns simulated resolver contracts; tests/ci-mode-git-integration.test.mjs owns all real Git fixtures.
- tests/ci-required-gates.test.mjs executes the actual Bash gate bodies (30 build and 150 database combinations) and checks upstream bindings. tests/ci-workflows.test.mjs owns workflow structure, protected boundaries and database ordering; tests/ci-classification-workflow.test.mjs owns exemption wiring.
- tests/live-preflight.test.mjs owns shared preflight execution; tests/live/current-ui-contract.test.mjs owns live UI compatibility. tests/settings-ui-contract.test.mjs owns desktop/mobile source contracts; browser Settings and SPA tests remain independent.
- Full database validation uses disposable PostgreSQL 17 with authenticated TCP readiness, populated B3 upgrade, reset and B1 clean replay, B4 owner/recurring constraints, account deletion races and synthetic write-freeze ACL restoration.
- Backup-only Node tests are staging-backup.test.mjs, fixture-postgres-readiness.test.mjs and backup-core.test.mjs. Full mode includes them in the general glob. Full and backup modes use Supabase CLI 2.79.0, Age, independent shell syntax checks, mocked protected export and real synthetic restoration through the shared generator. The real restore verifies both checksums, coverage manifest, records, migration history and owner isolation.
- PR validation uses no live staging credentials. New-user tests start with empty accounts and budget records; create needed fixtures explicitly and clean only run-owned data. Preserve distinct desktop/mobile coverage and never use production data.

## Protected execution and artifacts

Automatic main-push live integration depends on successful same-run build and postgres-contracts. It does not repeat credential-free preflight and safety tests already executed in that run. Manual live dispatch on main runs its own preflight and safety tests. Both use separate runner setup, npm ci --ignore-scripts and staging build, the staging-live-tests environment, serialized concurrency and step-scoped secrets. The caller explicitly maps only the seven named staging test secrets, declared required in workflow_call; the called job resolves their environment-scoped values from staging-live-tests. Do not use secrets: inherit or copy credentials to repository scope. Required declarations check mapping presence, not nonempty values; existing harness validation rejects missing values. Live captures and artifact uploads are disabled; temporary browser output is removed even on failure.

Pages packaging runs only on main non-PR events. Deployment requires both successful same-run gates, with Pages/id-token write permissions confined to deployment. Deployment and automatic live integration are independent downstream jobs: deployment can precede integration success. Manual primary dispatch on main can deploy but does not automatically call live integration; use the separate manual live workflow when needed.

Browser evidence is retained seven days only when browser acceptance fails. Generic staging-frontend uploads are retired. Authorized backup remains a separate main-only manually confirmed workflow, scoped to staging-backup, with encrypted archive and checksum retained seven days. No plaintext, keys or live diagnostics are uploaded.

## Release and rollout requirements

Before merging PR #98, verify actual main protection requires both build and postgres-contracts, a pull request and up-to-date branches; remove retired required checks. The sole maintainer must review workflow/classifier changes and exact-candidate CI evidence before explicitly authorizing merge; independent review is recommended if additional maintainers become available. Verify explicit main-only environment restrictions, administrator bypass disabled and environment-scoped secret placement for staging-live-tests and staging-backup. YAML alone cannot prove repository settings. Both required check names were confirmed through the branch API on December 2, 2026; detailed protection settings and complete environment configuration still require maintainer verification.

### Approved single-maintainer policy

Required environment reviewers and wait timers may remain disabled for both staging environments while the project has one maintainer. This is an explicitly approved exception to independent approval, not an exception to automated gates, branch restrictions or credential isolation. Administrator bypass should be disabled. Automatic live integration requires successful same-run build and postgres-contracts; manual live integration retains independent preflight. Authorized backup requires explicit owner authorization and manual BACKUP confirmation; freeze, configuration and restoration approvals remain separate. Do not bypass failed checks or use credentials on PR branches. Reassess the reviewer policy if additional maintainers join. No claim is made that the documented settings have all been applied.

After explicit owner merge approval, verify the initial main run, exact SHA, both required gates, Pages deployment and protected integration including authenticated mobile smoke, logout and cleanup. Deployment success alone is not release approval. Once trusted classifier code is on main, use temporary PRs for documentation, CSS, backup, application and mixed changes; compare actual job/step results against the matrix, require both reporting gates, no protected execution and one automatic primary run per candidate. Close without merging and remove temporary branches. Record run URLs and intentional skips. Real Git tests do not prove hosted exemption behavior.

Before production promotion, confirm exact approved staging release SHA, successful protected integration, staging migration history, effective owner RLS, security advisors, real-device mobile smoke, target auth redirects and a reviewed rollback plan. No production changes or real backup restoration are authorized by this CI work.

## Atomic validation increments

Review impacted application and regression tests before committing. Update affected assertions and run relevant tests, lint/type checks and full local suite where supported. Document unavailable checks and obtain explicit exceptions; never bypass required checks or weaken meaningful coverage. Prepare one independently testable increment, create blobs/tree/commit based on current head and advance once without force. Verify exact head and required CI before advancing. Report application files, reviewed/changed tests, local results, hosted results and outstanding risks. Do not merge without explicit approval.

## Historical evidence

PR #98 initial audit at 7a9b73251008fa815bb06aaa13d9f82dba46af94: build run 45925778747 and PostgreSQL run 45925778822 passed; observed job times approximately 159 and 23.5 seconds. These are historical observations, not performance guarantees. The old API-pagination classifier design was replaced by immutable Git diffs. The earlier Phase 3D local outcome-count claim was not independently evidenced; do not treat it as validation. Historical phase-by-phase notes remain in the parent revision of this documentation and CHANGELOG.md.

The latest verified pre-documentation candidate 1a1e4bd86df02cc4d95e6c7f6cf467316b81331f passed full hosted run 46988616600, including classification, Node tests, synthetic recovery, desktop/mobile and PostgreSQL contracts. Deploy and protected integration were intentionally skipped. Hosted reduced modes and protected main runtime remain unverified. Local executable tests for that increment were not run under the approved exception.

The live safe reporter emits only approved scenario titles, statuses and fixed diagnostic codes; raw assertion messages, stacks and values are not read or printed. This does not guarantee suppression of all runner or application output.

Post-merge run 47039290792 passed both required checks and Pages deployment but failed protected integration before authentication because STAGING_PUBLISHABLE_KEY was unavailable. The corrective named mapping follows GitHub reusable workflow guidance; actual protected execution remains required to establish recovery.

Issue #55 release acceptance uses separately provisioned staging user C. Only the authenticated browser step receives C credentials; API/B3 retain A/B only. A/B identity witnesses in release scenarios cannot write or clean up fixtures. Reject duplicate authenticated owner IDs and require C to return to an empty four-table baseline. See live-staging-tests.md for secure provisioning and cleanup. PR validation remains credential-free and main-only environment rules are unchanged.
