# Rolling Budget — CI Responsibilities (Staging)

This document describes the workflows present in staging at the Phase 1 release baseline. See [browser acceptance tests](browser-tests.md) for browser coverage.

## Workflow ownership

| Workflow | Trigger | Responsibility |
| --- | --- | --- |
| `build-staging.yml` (`build`, `deploy`) | PR, staging `main` pushes, manual | Node 24 build, unit/security tests, desktop/mobile Playwright acceptance, and staging Pages deployment from `main` only. Superseded PR runs may be cancelled; main deployments are preserved. |
| `staging-postgres-contracts.yml` (`postgres-contracts`) | PR, staging `main`, manual | Secret-free PostgreSQL 17 disposable database tests: populated upgrade, clean migration replay, owner isolation, recurring constraints and account deletion races. |
| `live-staging-tests.yml` (`integration`) | Staging `main` push or manual dispatch | Protected credentialed staging authentication, RLS, persistence and browser acceptance. The job permits staging `main` only, including manual `workflow_dispatch` runs. Manual dispatch from other branches is skipped. The `staging-live-tests` environment remains required. Verify GitHub environment branch restrictions and reviewer requirements separately; workflow code does not prove those settings. Never grant credentialed execution to arbitrary PR branches. |

The previously documented `authenticated-test-validation.yml` / `validate` check is not present in this baseline. Do not assume a check is required or passing based on historical documentation. **Verify branch protection's actual required check names and recent GitHub Actions runs before changing protection rules or approving a release.**

## Test isolation and secrets

The PR build and PostgreSQL contract jobs use no live staging credentials. The live integration job uses the protected `staging-live-tests` environment and dedicated staging test users; it must never expose secrets to untrusted pull requests. Tests must create and clean up their own records, preserve owner isolation and avoid historical production data. Separate desktop/mobile browser regression coverage is required for navigation and settings changes.

The committed `package-lock.json` supports reproducible `npm ci` installs with npm caching. The live workflow uses `--ignore-scripts`; the main build uses `npm ci --no-audit --no-fund`. Keep build, database and credentialed integration responsibilities distinct.

## Release validation

Before staging is promoted, verify `build`, `postgres-contracts`, and protected `integration` results for the **same approved release commit** (or document an explicit tested equivalent). Check GitHub Pages deployment, branch protection, and production authentication redirects separately; this document is not evidence of those external settings.

## Phase 2C release gates

For the exact candidate SHA, verify successful main-branch build/deploy, PostgreSQL contracts, and protected live integration. Verify environment protection and required branch checks in GitHub Settings; workflow YAML alone cannot prove settings. Confirm staging Supabase migration history, effective owner-scoped RLS and security advisors; require the credentialed mobile Chromium smoke test to pass, record real-device mobile smoke testing, and verify a rollback plan. Do not infer CI success from a skipped job. **Premerge limitation:** PR checks cannot run the credentialed mobile smoke test because protected integration is restricted to staging `main`; after an explicitly approved staging merge, require successful protected integration on that exact commit before considering release promotion.

## Atomic validation increments

Prepare all related application, regression and documentation changes for an independently testable increment before publishing a branch update. When using GitHub's Git data API, create blobs and a tree based on the current head, create one commit with that head as parent, and advance the branch once without force. Do not publish intermediate file-by-file commits solely because the contents API permits them. Verify the branch head before publishing; reconcile concurrent changes rather than overwriting them. Keep separate commits for independently validated increments and corrective changes. Record the exact candidate SHA and wait for required CI results before advancing. Local validation remains required where available; any exception must be explicitly approved. Never use skip-CI markers to evade required checks.

## PR #98 Phase 2 audit baseline

At candidate 7a9b73251008fa815bb06aaa13d9f82dba46af94, build run 45925778747 and PostgreSQL run 45925778822 passed. Log elapsed times were approximately 159 and 23.5 seconds respectively. Build step intervals: Chromium setup 35.5 s, synthetic backup/restore 31.4 s, browser acceptance 74.1 s. Recent successful build workflow creation-to-update intervals were 167, 146 and 161 s; these include scheduling overhead. A recent failed build took 444 s; superseded PR runs were cancelled. These are observations, not performance guarantees.

The owner reported main protection requires build and validate; validate is retired. Recommended replacement is postgres-contracts. Direct protection read returned HTTP 403; the settings change is not independently verified. Preserve both active check names and never use workflow-level path filters that suppress required reporting.

The fifth workflow, authorized-staging-backup.yml, is manual, main-only, requires explicit BACKUP confirmation and the staging-backup environment, and uploads ciphertext and checksum only. Keep it separate. Preserve live integration and diagnostics credential boundaries. The legacy ci/staging-browser-tests push trigger remains unchanged pending verification of its consumers.

Phase 3 policy: initially allow only explicitly named documentation paths to qualify for reduced PR validation. Classify the entire PR diff, including old and new paths for renames; unknown, mixed, missing or failed classification requires full validation. Main pushes and manual runs always execute full validation. Keep database contracts intact when selected, and require explicit successful gate reporting for justified exemptions; never treat an unexpected skipped or failed test as success. Review tests/ci-workflows.test.mjs, tests/staging-backup.test.mjs, tests/live/current-ui-contract.test.mjs, both Playwright configurations, synthetic backup/restore scripts and PostgreSQL contracts when changing workflow execution. Add classifier and gate regressions before enabling exemptions. No application behavior or fixtures change in this documentation increment.

## PR #98 Phase 3C — change-aware build gate

The required build job always runs. On pull requests only, it clears .ci-trusted, checks out the immutable pull_request.base.sha separately with persisted credentials disabled, and verifies that directory's Git HEAD matches the expected base SHA. It runs the resolver and classifier from that trusted base, never from the PR head. If either script is absent (including PR #98 before merging), checkout fails, or the SHA differs, the mode remains full.

The trusted resolver uses a read-only GitHub token to enumerate every PR changed file across pages of 100 and requires the returned count to exactly equal GitHub's pull_request.changed_files. It rejects missing metadata, inconsistent pages, API failures and changes exceeding the 3,000-file API limit. The existing exact allowlist permits only modified documentation files to use lightweight mode. Unknown, mixed, renamed, added or removed changes always use full mode.

For justified lightweight PRs, the build check succeeds only after trusted classification and records the exemption in its job summary. Node dependencies, browser setup, unit/security/rendering tests, synthetic backup/restore regression, desktop/mobile acceptance and frontend artifact upload run in full mode. All main pushes and manual dispatches always use full mode; Pages packaging and deployment remain main-only. The PostgreSQL workflow is unchanged in this increment, as are protected credentialed integration and authorized backup boundaries. A successful lightweight check is not evidence that full regression testing executed.

Local validation before this increment: six resolver regression tests, two workflow gate regression tests, Node syntax checks, and YAML parsing passed in an isolated test directory. A full repository checkout is not available locally; the complete Node, desktop/mobile and PostgreSQL suites require GitHub Actions for the new commit.

## PR #98 Phase 3D — PostgreSQL required gate

The classify job reuses the trusted-base resolution steps from build. The database job provisions PostgreSQL 17 only when the decision is not lightweight. The always-running postgres-contracts reporting job requires successful classification and either successful database execution or an explicit lightweight decision with the database job skipped. Failure, cancellation and unexpected skips cannot pass. Existing database assertions, order, synthetic credentials and main/manual full validation are unchanged. Local shell validation exercised all 64 combinations of mode, classification and database outcomes; full repository validation is pending CI. No live credentials are introduced.

## Phase 3E corrective policy

Immutable Git merge parents and both PR and merge diffs replace mutable API pagination. Only regular non-executable file modifications qualify. Missing revisions require full validation. Require independent review of workflow and classifier changes through repository rules/CODEOWNERS; trusted-base code alone cannot protect a PR-controlled workflow. Branch protection and actual lightweight execution remain unverified. The earlier Phase 3D local outcome-count claim was not independently evidenced.

## PR #98 Phase 5A — unified validation

The build-staging workflow owns the shared classify job, build, database, postgres-contracts reporting gate and existing deploy job. The standalone PostgreSQL workflow is retired. Both required check names remain unchanged. Classification runs once; build explicitly rejects unsuccessful or invalid classification. Database assertions and deployment permissions are unchanged. The legacy branch trigger now also runs database validation; its retirement is deferred to the trigger audit. Main/manual full validation and protected live integration remain unchanged. Full local validation is unavailable; the owner explicitly authorized GitHub Actions validation for this increment.

## Phase 5B.2 — advisory impact classification

The standalone impact classifier recognizes modifications exclusively to the three existing brand, settings and homepage CSS files as presentation, and modifications exclusively to the backup export script as backup. Mixed, unknown, incomplete, duplicate, renamed, added or removed paths and non-PR events default to full. No workflow consumes these results yet. Existing documentation classification and all required checks remain unchanged. Before integration, verify immutable diff provenance and test dependencies, including backup and database isolation. Five standalone regression tests and syntax checks passed locally; the owner authorized full repository validation in GitHub Actions for this increment.

## Phase 5B.3 — impact integration

Trusted base resolution requires matching classifications from both immutable diffs. Presentation and backup modes retain all application, unit, security and desktop/mobile browser checks. Only full mode runs PostgreSQL contracts; full and backup modes run synthetic backup/restore. Both required gates reject invalid classification; the PostgreSQL gate accepts skips only for explicit approved modes. Main/manual and unknown changes remain full. New modes cannot activate until the trusted base contains the resolver. Owner authorized CI validation in lieu of full local checkout.

## Phase 5B.4 — executable gate regression

Execute the actual workflow Bash gates in regression tests: 30 classification/mode combinations for build and 150 classification/mode/database combinations for PostgreSQL. Only successful recognized classification is accepted; full requires database success and explicit exemptions require database skipped. Unknown, missing, failed or cancelled results reject. These tests do not simulate GitHub scheduling. Actual exemption execution remains a post-rollout verification requirement. Full local validation exception authorized by owner.

## Phase 5C.2 — shared credential-free authenticated-test preflight

Both the primary build and protected live integration use `npm run test:live-preflight`, backed by `scripts/validate-live-tests.mjs`. The shared preflight syntax-checks the live Playwright config, authenticated spec, safe reporter, safety helpers, API integration script, and B3 account-reference integration script; it discovers authenticated Playwright cases without connecting to live services. The primary build executes live safety tests once as part of the broader unit suite; protected live integration independently runs `tests/live/safety.test.mjs` before credentialed steps. The primary build retains desktop/mobile acceptance and disposable PostgreSQL contracts. Protected live integration remains main-only, with secrets provided only to credentialed steps; no cross-workflow trust boundary is introduced. Shared code standardizes checks but does not eliminate their cross-workflow execution duplication; assess exact-revision dependencies separately in Phase 5C.3.

## Phase 5C.3 — same-run live integration dependency

Automatic main-push live integration is called by build-staging.yml only after build and postgres-contracts succeed in the same run. The local reusable workflow uses the caller revision, requires main and the expected caller for automatic execution, and retains its protected environment and serialized concurrency. Manual main dispatch independently executes syntax, discovery and safety preflight. No PR credentials or inherited secrets are passed. Separate runner installation and staging build remain intentional. Actual protected execution must be verified on main; PR CI cannot exercise it.

## Phase 5C.4A — regression ownership

ci-workflows.test.mjs owns workflow wiring, live integration triggers, dependencies and credential exclusion. ci-classification-workflow.test.mjs owns trusted classification and exemption conditions. live-preflight.test.mjs owns executable validator behavior; live/current-ui-contract.test.mjs owns application and live harness compatibility. Remove repeated assertions only when equivalent or stronger assertions remain. Executable required gates, classifiers, browser and database suites remain unchanged. Local validation exception authorized; CI verification required.

## Phase 5C.4B — Settings regression ownership

`tests/settings-ui-contract.test.mjs` replaces the overlapping desktop-settings-navigation and settings-phase3a source suites. Unique structural assertions remain, including distinct mobile and desktop controls, year placement, shared state, responsive CSS and recurring navigation. Browser tests remain unchanged. Local validation exception authorized; CI verification required.

## Phase 5C.4C — migration regression ownership

The CI workflow contract owns database job isolation, PostgreSQL version and ordered replay invocation. The B1 migration suite retains script safety, schema assertions, tenant-safe foreign keys and the exact migration manifest (which also enforces its count). Executable database and browser coverage is unchanged. Local validation exception authorized; CI verification required.

## Phase 5C.4D.1 — coverage audit corrections

Restore database-scoped PostgreSQL version checks; assert the complete protected integration guard and credential-bearing step inventory. Executable gate tests own Bash behavior; workflow contracts retain structural dependencies. Rename the classification workflow suite to its permanent responsibility. Local validation exception authorized; CI verification required.

## Phase 5D.2 — retire legacy branch trigger

Remove the obsolete ci/staging-browser-tests push trigger. Historical runs on October 30 included duplicate push and PR validation; branch search returned no current match. Main pushes, all pull requests and manual dispatch remain enabled. Required check names, validation jobs, deployment and protected integration conditions are unchanged. The trigger contract now asserts the complete trigger block. Local validation exception authorized; CI verification required.

## Phase 5D.3 — remove generic frontend artifact

The owner confirmed the generic staging-frontend artifact is not required. Remove its upload only; retain dist generation, all selected validation, main-only Pages packaging and seven-day browser failure evidence. Encrypted backup and diagnostic workflows remain unchanged. Local validation exception authorized; CI verification required.

## Phase 5D.4A — logout coverage restoration

Add current recurring-manager desktop/mobile and cross-tab authenticated logout scenarios. Preserve existing live tests and disabled sensitive captures. Historical diagnostics remains unchanged pending protected runtime validation and retirement approval. Local validation exception authorized.

## Phase 5D.4B — retire historical logout diagnostics

Remove the obsolete manual workflow; its historical implementation remains in Git history. Protected live integration remains main-only, with existing credential scope and cleanup unchanged. Successful execution of the replacement desktop/mobile recurring-manager and cross-tab logout tests in the protected environment is required before production promotion; PR preflight is not runtime evidence. Do not enable raw sensitive captures or upload them. Leave the historical encryption secret unchanged pending a separate consumer audit. Local validation exception authorized.

## Phase 5D.4C.1 — secure reporter

Recognize all seven authenticated browser scenarios, preserve output suppression and bounded pattern redaction, and exercise the reporter with synthetic unit tests in the existing live unit-test glob. No protected workflow or credential changes. Local validation exception authorized.

## Phase 5D.4C.2 — secure troubleshooting

See [live staging test operations](live-staging-tests.md) for failure triage, exact-owner fixture recovery, retired diagnostic secret prerequisites and protected runtime release evidence. This documentation-only increment does not alter workflows, tests, secrets or application behavior. Local validation exception authorized.

## Phase 5E.2A — real Git classification fixtures

Exercise the resolver with disposable SHA-1 Git repositories, actual two-parent merge commits, all three exemptions, full-mode changes, unsafe file types and permissions, unexpected merge content, wrong parents, checkout and non-PR events. Retain existing simulated and gate tests. These fixtures do not prove hosted workflow exemption execution. Local smoke validation used reconstructed modules; exact repository suite remains a CI requirement under the authorized exception.

## Phase 5E.2B — documentation dependencies

The exact-path allowlist covers 20 existing Markdown files. Exclude `docs/BRAND_GUIDELINES.md` (desktop acceptance reads approved branding content) and `docs/STAGING_WRITE_FREEZE.md` (synthetic PostgreSQL verification extracts and executes SQL). Source reference scans found no other direct Markdown inputs. This is a static review, not proof of absence of all indirect dependencies. Reassess whenever a test or build starts consuming documentation. New paths, mixed changes and non-PR events remain full. Local execution was not performed under the approved exception; CI must validate the exact candidate.

## Phase 5E.2C — backup-only validation

Backup mode retains checkout, Node setup, targeted `node --test tests/staging-backup.test.mjs`, pinned Supabase CLI, shell syntax checks, mocked export and real synthetic CLI restore. It omits npm install, live preflight, Chromium, frontend build, general unit suite and desktop/mobile acceptance. Full and presentation modes retain the frontend suite; full mode includes backup tests once via the general glob. No protected workflow or credentials change. Local executable validation not performed under the approved exception; hosted backup-mode validation remains outstanding.

## Phase 5E.3 — deployment integrity

The Pages deployment job requires successful same-run `build` and `postgres-contracts` jobs and retains its main-only, non-PR eligibility. A failed, cancelled or skipped prerequisite blocks deployment. Packaging remains in the build job; protected integration remains independently gated by both checks. Required check names, permissions and environment are unchanged. Local executable validation was not performed under the approved exception; hosted main deployment behavior remains to be verified after authorized rollout.

## Restore readiness correction

Synthetic restore waits for authenticated TCP SQL readiness, with at most 60 attempts and a five-second command timeout. Failure reports only container status and exit code; existing cleanup and restore assertions remain. Each shell script is syntax-checked independently. Mocked readiness tests run in full and backup modes.

## Increment B — CI responsibility cleanup

Browser failure artifacts are collected only when the browser acceptance step fails, not when earlier setup or backup validation fails. The disposable PostgreSQL service health check uses authenticated TCP SQL against migration_replay; existing retry limits and synthetic isolation remain unchanged.

## Shared backup restoration integration

The synthetic CLI restore regression uses scripts/lib/backup-core.sh with disposable loopback PostgreSQL fixtures. It verifies the complete archive, both checksums, restored records, migration history and owner isolation. Protected entry-point tests remain separate; no workflow or credential boundary changes. Local validation exception authorized if needed.

## Phase 5E.1 — classification and gate hardening

Real disposable Git merge fixtures supplement simulated resolver tests. Duplicate documentation records fail closed. Required gate contracts verify exact dependency conditions and upstream result bindings alongside executable Bash decision tests. Hosted exemption and protected runtime verification remain rollout requirements.
