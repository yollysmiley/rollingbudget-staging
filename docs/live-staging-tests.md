# Live staging auth and database tests

The live workflow tests the current staging application from this repository. The UI stores each year in `public.budget_ui_years`; it does not use the legacy Release 2 `public.budget_data` table. The two tables remain separate and no migration or import is performed by these tests.

## One-time setup

Create GitHub environment `staging-live-tests` with an explicit selected-branch restriction to `main`. Under the approved [single-maintainer policy](CI_RESPONSIBILITIES.md#approved-single-maintainer-policy), required reviewers and wait timers may remain disabled; disable administrator bypass. Verify the settings separately. Add environment secrets `STAGING_PUBLISHABLE_KEY`, `STAGING_TEST_A_EMAIL`, `STAGING_TEST_A_PASSWORD`, `STAGING_TEST_B_EMAIL`, and `STAGING_TEST_B_PASSWORD`. Use two dedicated staging Supabase users with password sign-in enabled and confirmed test emails. Never paste passwords into chat.

The API ownership test reserves year 2199 for synthetic fixtures. Both test accounts must have no row for year 2199. The browser acceptance tests use the current calendar year, which must also be empty for both dedicated accounts. Existing records are checked before fixture creation; the tests fail rather than overwrite them. Do not use these accounts for normal manual testing while the workflow is running.

## What is tested

- Real password authentication and refresh using ordinary user sessions and the staging publishable key.
- Row-level security on `budget_ui_years`: each account can read/update its own year, cannot read/update/delete the other account's row, cannot insert for another owner, and cannot change row ownership.
- Anonymous access is denied.
- The current staging UI can save an authenticated budget to the cloud and restore it in a fresh browser context.
- Switching between the two accounts loads only the selected account's budget.
- Signing out clears the signed-in budget view before another account is loaded.

The legacy `budget_data` table is intentionally not used by this UI acceptance suite. Its schema and records remain untouched.

## Run and safety

After review and merge to `main`, open Actions > Live staging auth and database tests > Run workflow, select `main`, then dispatch the reviewed revision. No independent environment approval is required under the single-maintainer policy. Automatic main pushes invoke the protected reusable workflow only after the same-run build and PostgreSQL reporting gate succeed. Manual main dispatch runs its own credential-free preflight. Do not run credentialed code from an untrusted branch.

Fixtures are inserted only into the reserved years and are tagged with a unique integration-run marker. Cleanup verifies the exact test owner and run marker before deleting reserved-year fixtures; browser and B3 tests also create and clean up run-owned account or recurring-rule fixtures. If cleanup fails or a runner is interrupted, inspect those exact year rows before rerunning. No admin key, traces, screenshots, videos, auth-state files, or downloaded user data are uploaded.

This workflow is staging-only. It does not change production configuration, users, provider settings, database policies, or existing budget records.


Live browser acceptance now establishes each dedicated synthetic account session in the browser's staging-only Supabase auth storage before visiting `/app/`. Logout checks the public homepage and verifies that reopening `/app/` remains blocked until another test account authenticates. No production accounts or data are used.

Phase 5D.4A adds desktop/mobile recurring-manager logout with an unsaved private form and cross-tab logout propagation without refresh. Both use existing isolated A/B fixtures and owner-verified cleanup. Live execution requires the protected main environment; PR preflight only discovers these tests.

The historical logout-diagnostics workflow is retired. Use the existing protected live integration on staging main for the current logout scenarios. Successful protected execution is required before production promotion. Do not enable sensitive captures or upload raw diagnostic output.

The safe reporter recognizes all nine current authenticated browser scenarios by explicit title allowlist. It suppresses raw stdout/stderr and infrastructure details and emits fixed diagnostic codes for failed, timed-out, interrupted or unknown results. Raw assertion messages, stacks and received values are not printed. Never include credentials or user data in assertions; other runner output is not guaranteed safe.


## Secure failure investigation

1. Record the exact candidate SHA, workflow run ID, attempt, failing job and safe test title/status. Confirm that the run targets staging main and the protected environment, not production or a PR branch.
2. Distinguish setup or preflight failures, authentication/RLS failures, browser assertions and cleanup failures. Use the approved scenario title, status and fixed diagnostic code to locate the failing test in source; reproduce with synthetic data. Do not copy raw logs into public issues or chat. Other runner output may contain sensitive data.
3. Reproduce syntax/discovery failures with `npm run test:live-preflight` and synthetic unit failures with `node --test tests/live/*.test.mjs` in a complete checkout. Use ordinary credential-free desktop/mobile browser tests for UI reproduction. Do not enable live traces, screenshots, video, raw reporters, auth-state exports or artifact uploads.
4. For a real authentication or isolation failure, inspect the current staging code and protected environment configuration. Keep credentials scoped to the existing integration steps. Do not bypass RLS, use a service-role key, change production, or run credentialed tests on an untrusted branch.
5. Before rerunning, confirm fixture cleanup and that no other protected integration is active. Dispatch only the reviewed main revision through the protected workflow. Record the actual candidate SHA and result; a skipped job or PR discovery is not runtime evidence.

## Interrupted-run fixture recovery

Use the dedicated staging test users only. Stop and investigate if ownership or run identity cannot be established. Never delete all records for a user, clear a table, or remove records based solely on a year or a name prefix.

| Suite | Expected fixtures | Required verification |
| --- | --- | --- |
| API ownership | budget_ui_years, year 2199 | Exact owner, year and budget_data.integrationRun; inspect any unexpected negative-test insert separately |
| Browser acceptance | budget_ui_years, current calendar year (and next year for release scenarios); budget_accounts | Exact owner, year and run marker; account ID integration- plus the same run UUID and name Integration account plus that UUID |
| B3 account references | budget_accounts and budget_recurring_rules | Exact tracked fixture IDs, owner and run-specific names from the B3 harness |

If cleanup was interrupted, establish the run identity from verified staging fixture metadata and the failed run's known fixture scope. If ambiguous, escalate to the staging maintainer rather than guessing. Reauthenticate as the exact dedicated owner and verify identity before recovery. Remove only verified run-owned dependent budget/rule records before their account records, confirm the exact fixtures are absent, and revoke the recovery session. Do not remove unrelated references to make account deletion succeed. The API negative tests also attempt unauthorized inserts in years 2198 and 2197; unexpected success is a security failure requiring separate investigation, not permission to delete arbitrary rows. Confirm reserved years are empty before rerunning. Record recovery outcome without publishing identifiers, tokens or budget data.

## Retired diagnostic secret

The historical logout-diagnostics.yml workflow is removed in PR #98. TRACE_DIAGNOSTICS_PASSPHRASE is not referenced by the three remaining workflow files in the audited candidate. This is not proof that the secret is absent or unused elsewhere. After an explicitly approved merge, an authorized maintainer should check repository, environment and applicable organization secret metadata, maintained branches, reusable workflows and external consumers. Verify retention or recovery needs for any previously encrypted diagnostic artifacts. Remove the obsolete secret only with separate approval after confirming no remaining consumer or recovery dependency. Do not read, export or rotate unrelated credentials. Keep the staging test credentials and STAGING_DB_URL intact.

## Release evidence

Before production promotion, require successful protected integration on the approved staging release SHA, including all nine authenticated browser scenarios and the API/B3 checks. Verify desktop/mobile recurring-manager logout and cross-tab logout results individually. Record the run and SHA, confirm cleanup succeeded and do not treat PR preflight as runtime validation.

For automatic main-push integration, the same-run build and PostgreSQL gates must succeed first; credential-free preflight and safety tests are not repeated. Main Pages deployment is independently gated and can finish before live integration. Manual primary workflow dispatch does not invoke protected integration; use the separate manual live workflow. See [CI responsibilities](CI_RESPONSIBILITIES.md) for rollout evidence requirements.

The automatic caller explicitly maps the seven named staging test secrets and the reusable workflow declares each required. The called job retains staging-live-tests, which supplies the environment-scoped values. No repository-level copies or broad inheritance are needed. A required declaration checks the mapping, not the secret value; the runtime harness still rejects missing settings. PR checks verify wiring but cannot establish actual credential delivery. See https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows.

## Issue #55 release persistence coverage

Two additional protected browser scenarios create a bounded quarterly rule through the distinct desktop/mobile forms, verify exact real API rule dates, amount and owner-linked occurrences, reload the recurring route, then select the next calendar year and explicitly confirm January projection ($500 December fixture income minus four $80 occurrences = $180). Verify the saved cloud balance, selected year and January after reload, unchanged source budget and no out-of-range target occurrences. Both years are explicitly seeded with run-marked synthetic documents (target empty); this tests saving a future-year plan, not first insertion. Before either new scenario writes, the selected dedicated test owner must have no budget years, accounts, recurring rules or expense categories. Cleanup checks exact owner/year/run marker for both reserved calendar years and exact owner/run-specific rule name and ID before deleting the rule and then the account. The seven existing browser scenarios now use the same dynamically selected calendar year; API/B3 reserved fixtures remain unchanged. An interrupted run requires exact verification of current and next calendar-year rows and the run-specific rule name/ID; never delete unrelated data. PR discovery and synthetic safety tests are credential-free; live execution remains main-only.

For release assurance, verify the Pages deployment revision against the intended staging main SHA and independently request /app/?page=overview, budget, recurring-rules and settings on the deployed Pages origin. Confirm authenticated route access and refresh in an authorized staging browser; unauthenticated redirects alone are not authenticated acceptance. Record exact run/deployment links, individual live scenarios, cleanup and any remaining blockers in #55 before closure.

Review corrections L-01–L-05: each budget and rule cleanup step proceeds independently after exact ownership checks, with fixed failure categories; account deletion is blocked if any dependent cleanup fails. Budget DELETE predicates include owner/year/run marker and observed revision; account DELETE includes owner/id/run-specific name and observed revision. The cleanup session is revoked in finally. Both release scenarios assert the visible January opening balance using the desktop KPI or mobile Plan month strip. The future year remains explicitly seeded with the run marker because a first UI insert cannot guarantee the same marker without test-only application changes; first-insert coverage is not claimed here. The existing mocked first-save tests remain authoritative for that path until separately approved safe credentialed coverage exists.

## Issue #55 fixture preflight diagnostics

Main run 47051299757 failed both new release scenarios before observed rule/category requests or fixture POSTs. Staging aggregate inspection found no remaining marked fixture types; the exact configured owner baseline is not yet established. Keep the all-four-table empty-owner requirement. The release scenario checks the actual authenticated selected owner by ordinary owner-scoped GETs before any fixture write; nonempty or malformed reads fail closed. Do not remove legacy accounts to make preflight pass. The maintainer must verify both dedicated users in the protected environment and provision genuinely empty dedicated test users if necessary under separate authorization; never copy credentials into chat or move them to PR scope. No existing records or secret settings are changed by this correction.

The safe reporter emits only fixed allowlisted stage annotations for known failed scenarios, in addition to generic failure status. Distinguish auth, each nonempty catalog, failed preflight read, setup, recurring persistence, route restoration, January projection and cleanup. No raw errors, response bodies, IDs, counts, values or tokens are emitted. Successful/skipped tests do not emit stages. Credential-free regressions exercise refusal of every nonempty catalog, malformed/failed reads, stage allowlisting and suppression. Protected runtime remains required after approved merge. Do not claim the underlying fixture mismatch is resolved merely because PR checks pass.

The credential-free Node regression suite now launches the pinned Playwright runner in an isolated temporary project, with no browser, web server, live test imports or staging credential environment. Intentional failures in setup, test body (including simultaneous context cleanup failure), and afterEach must produce exactly the approved safe reporter lines and a failing child exit code; synthetic sensitive output must be absent. The parent regression succeeds only if those expectations hold and removes temporary files in finally. Common reserved-year preflight distinguishes nonempty rows from malformed/failed reads. Context creation and closure are covered by fixed setup/cleanup diagnostics without masking a primary failure. The existing protected acceptance suite remains unchanged in scope.

## Dedicated release owner C (Issue #55)

Main run 47434266174 confirmed FIXTURE_ACCOUNTS_NOT_EMPTY on both release scenarios. Provision a new confirmed staging Auth user C with a unique controlled test email and generated password; do not use the application manually or populate any records. Add STAGING_TEST_C_EMAIL and STAGING_TEST_C_PASSWORD only to the existing GitHub staging-live-tests environment (main-only, no admin bypass); preserve A/B and all existing secrets. Enter passwords directly in the dashboards, never chat or source. The caller explicitly maps seven required names; C values are available only in the authenticated browser step, not API/B3 or PR jobs. Missing C values fail release scenarios safely. The cloud-save test uses A, the six other existing browser cases use A/B; release scenarios authenticate A/B solely as identity witnesses, verify actual owner IDs are pairwise distinct, and allow fixture writes only for C. All four C tables must be empty before fixture creation and again after exact run-owned cleanup; unexpected rows block acceptance rather than being deleted. Preflight-rejected and witness-only sessions are logged out without fixture deletion. Keep nine scenario titles and assertions unchanged. Verify protected runtime after approved merge; do not promote or close #55 until all acceptance criteria pass.

### Shared lifecycle integration regression (I-01 / I-02)

The protected browser hooks delegate to `tests/live/fixture-lifecycle.mjs`; the credential-free Node integration tests execute that same module with injected in-memory transport, synthetic credentials and a non-real origin. They check A/B witness-only auth, C-only seed and deletion, exact cleanup credential role and owner predicates, partial auth/duplicate identity, occupied preflight refusal, partial fixture creation recovery, final four-table reads, residual unrelated records, failed/malformed final reads, and logout of all acquired sessions, including a mismatched cleanup session. No real network, browser or staging secrets are needed by these tests. UI acceptance assertions and all nine scenario titles remain intact. Protected runtime still requires actual C provisioning and approved main execution.

## Issue #60 Phase 2B.1 account-only fixture infrastructure

The new account concurrency fixture is credential-free tested infrastructure, not a new protected browser scenario. It acquires two independent password sessions for dedicated owner A and one distinct B witness, requires both owners to have empty four-table baselines, and creates only uniquely identified run-owned account rows. B is read-only in the fixture harness. Future scenarios must use the returned exact permitted names for rename/retry and close their separate browser contexts before fixture cleanup. The harness tracks attempted inserts before sending them, reauthenticates as A for cleanup, refuses dependent records or unknown names, uses exact owner/id/name/revision predicates, verifies returned rows and empty baselines, and revokes each acquired session. Interrupted recovery requires verified owner, exact run-specific ID and permitted name; do not delete by prefix or remove unrelated records. No new live scenario titles are registered in this increment; the existing nine-title reporter and protected workflows remain unchanged. Actual staging concurrency execution is deferred to Phase 2B.2/2B.3.

### Phase 2B.1 review corrections F-01–F-06

Protected calls require the exact staging Supabase origin and reject redirects; synthetic transport is explicitly opted in at synthetic.invalid. Close prevents new setup, drains accepted setup operations and returns the same result on repeated calls. Auth-response JWT session_id/sub claims correlate distinct sessions (not independent signature verification). Future browser callers must observe refreshed sessions with observeSession before context teardown; already-ended logout uses the existing exact session_not_found contract. Unobserved token rotation or expiration remains a protected-runtime integration concern and must fail cleanup rather than be ignored. Desktop/mobile contexts specify distinct viewport and touch settings; the helper does not enable recording. Scenario-body failures have a separate fixed diagnostic code. No protected scenarios are added in this increment.

### F-03A rejected authentication response cleanup

Track every acquired access token independently from accepted session identities. Only a response accepted into the session registry may substitute its latest observed refresh token during logout. Rejected responses with duplicate or malformed identities retain their own token for revocation. Deduplicate only identical access tokens; do not collapse distinct rejected tokens by claimed session ID. Separate synthetic regressions verify partial auth, duplicate session/access/refresh identifiers and malformed preflight, with exact logout attempts, zero remaining active tokens and no fixture writes. Live auth provider revocation semantics remain subject to protected runtime validation.

## Issue #60 Phase 2B.2 — protected account-storage concurrency

The existing protected API test entry point invokes the new account concurrency suite only after its original checks and cleanup pass. No workflow, environment, secret, permission, or required-check changes. The runner also checks the staging repository, main ref, push/manual event and corresponding approved workflow ref before authentication. PR CI performs syntax and synthetic scenario validation only; protected execution requires reviewed main.

The suite reuses the account-only fixture from Phase 2B.1: A1 and A2 are independent A sessions, B is a distinct witness, both owners must be empty across the four current tables, and only tracked account rows are created. The test opens a local route-served execution page in each separate Chromium context; it does not load the budgeting UI, create years or categories, or change deployed assets. It imports the actual built account-storage module and reuses the existing application's Supabase JS CDN source. A token-only client supplies the original ordinary-user access token with no persistence or refresh; it never receives a password or refresh token. Token expiration fails the test. The browser fetch and interception boundaries independently enforce the staging origin, exact owner scope, allowed account IDs/names, read-only witness, revision predicate and allowed tables/methods. Mutation responses must be real, successful HTTP responses with the exact expected row counts. No captures, downloaded auth state, raw responses or credentials are emitted.

Fixed scenario codes: ACCOUNT_EMPTY_BASELINE, ACCOUNT_STALE_RENAME, ACCOUNT_STALE_INCLUSION, ACCOUNT_STALE_DELETE, ACCOUNT_CAS_READ_WRITE_RACE, ACCOUNT_COMPETING_MUTATIONS, ACCOUNT_WITNESS_ISOLATION and ACCOUNT_CONCURRENCY_CLEANUP. The suite tests reload/retry, cross-field preservation, stale operations against deleted accounts, deterministic post-preflight races, exactly one winning competing mutation, revision change even after field restoration, and cross-owner reads. Each barrier holds the real request after the service read, validates method/id/revision, times out and rejects late requests rather than passing them through, and is disposed after the service operation settles. The runner drains and closes clients before verified fixture cleanup and logout; both primary and cleanup failures are recorded using fixed codes. No dependent records are deleted. Existing nine authenticated UI scenarios and B3 tests remain unchanged. Actual UI conflict/owner switching and legacy migration acceptance remain later phases.

Validate the complete hosted PR suite before merge, then inspect all scenario codes and cleanup results on the protected post-merge workflow. Do not treat credential-free passing tests as evidence of real Data API concurrency. The Phase 2B.2-only local validation exception does not extend to later phases.

### Phase 2B.2 corrective safety

Uncertain dispatched mutations or unresolved browser teardown poison the probe and suppress automated row cleanup; the fixture still attempts session revocation and fails the run. Recover only after establishing quiescence and exact fixture ownership; an empty read alone does not prove completion. Scenario reads compare the full run-owned inventory, including unchanged collateral rows, and mutations verify exact returned identity. No broad cleanup is authorized.

A delayed browser uncertainty observation must never clear an already-poisoned probe after a call deadline. The interception boundary rechecks lifecycle state after asynchronous header reads before permitting dispatch. Shortened call deadlines are restricted to synthetic regression mode.

### Issue #114: verified SDK dependency and integrity loader (114-A/B)

The development-only SDK is pinned to 2.120.0. Acquisition evidence: workflow [48714320135](https://github.com/yollysmiley/rollingbudget-staging/actions/runs/48714320135), attempt 1, artifact 16487301347, archive SHA-256 `d20b869ec21b913555c263018ecb359512fc8d4ca516167297806be394a92f9a`. The registry signature audit, publisher provenance and independent tarball/browser-byte comparison passed. The upstream publishing run is [46412944028](https://github.com/supabase/supabase-js/actions/runs/46412944028). The added `tslib` 2.8.1 dependency has verified registry integrity/signature but no build provenance; that residual limitation is recorded. The temporary acquisition workflow has been removed; retain evidence independently of artifact expiration.

`tests/live/account-concurrency-sdk-integrity.json` records the reviewed version, package integrity and executable SHA-256. `loadVerifiedSdk()` checks the project and lockfile, installed package identity, local regular-file paths and executable hash, then returns immutable verified script content. It does not execute the package, acquire credentials, or download a fallback. npm's locked installation verifies the tarball; the loader checks the actual browser bytes against the reviewed digest. The checked-out repository and its integrity metadata are trusted inputs; this is not protection against arbitrary modification of the trusted checkout or runner process.

This increment does not yet switch the protected runner away from the CDN. Do not authorize protected execution until 114-C integration, 114-D genuine SDK request-contract regressions and 114-E review are complete. The deployed application SDK is outside this change. Future SDK updates require independently verified acquisition evidence and a reviewed lockfile/manifest update, not a digest calculated from an untrusted installation.
