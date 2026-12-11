# Changelog

## Unreleased

- Issue #114 (114-A/B): add the independently verified Supabase JS 2.120.0 development-only dependency, locked package integrity and browser executable manifest; verify installed SDK bytes and reject mismatches before handing immutable verified content to callers. Add credential-free filesystem regressions and mandatory installed-package verification. Protected runner integration and actual SDK Chromium acceptance remain pending; no application or workflow changes.

- Issue #60 Phase 2B.2: retain irreversible probe uncertainty across delayed browser observations and recheck the request lifecycle after asynchronous header reads; add credential-free timeout regression coverage.

- Issue #60 Phase 2B.2: require exact intended account identity in successful and stale CAS mutation evidence; add negative credential-free regressions for update and delete responses.

- Issue #60 Phase 2B.2 review: reject ambiguous mutation responses and unsafe profiles/preferences, bound browser operations, preserve uncertain rows for recovery while revoking sessions, and validate complete scenario inventories and returned row identities.

- Issue #60 Phase 2B.2: add protected account-storage service concurrency scenarios, scoped token-only SDK clients, deterministic real mutation barriers and exact response/cleanup checks; expand credential-free orchestration and syntax regressions. Correct the synthetic CAS transport to match and mutate atomically; retain the exactly-one-winner assertion and reject late barrier requests. Reuse existing protected API stage; no application, database schema, workflow, credentials or production changes. Protected runtime evidence pending reviewed staging main.


- Issue #60 Phase 2B.1 F-03A: preserve rejected authentication tokens for cleanup independently of accepted session identity and observed refresh; split negative-path regressions and assert exact revocation attempts and zero remaining active synthetic tokens.

- Issue #60 Phase 2B.1 review F-01–F-06: serialize fixture close against pending setup, constrain destinations and redirects, correlate session IDs and observe refreshed tokens, configure separate browser viewports, distinguish scenario diagnostics and expand failure-path regressions.

- Issue #60 Phase 2B.1: add isolated account-only concurrency fixture infrastructure, independent same-owner sessions, distinct read-only witness, four-table empty preflight, exact revision-scoped cleanup and credential-free safety regressions. Extend live syntax preflight; no application, schema, workflow or production changes. Protected concurrency scenarios remain pending.

- Issue #60 Phase 2A: align the existing secondary-authentication readiness regression with owner/session-epoch guards and add catalog initialization boundary assertions. Preserve render ordering, verified identity checks and browser acceptance; no application changes.

- Issue #60 Phase 2A: fix account-manager busy and editor lifecycle across auth boundaries using session epochs and operation identities; preserve owner-scoped CAS, reject obsolete completion/confirmation, and add desktop/mobile overlapping and A-B-A regressions. No schema or production changes.

- Issue #60 Phase 2A review: correct rejected checkbox interaction, assert incoming-owner control readiness, cover delayed rejected mutation responses and restore mock client during teardown. Test-only changes pending CI; application fixes require separate approval.

- Issue #60 Phase 2A: extend credential-free account revision regressions for desktop/mobile stale mutations, reload/retry, owner-switch responses and conditional deletion races. No application, database or protected credential changes.

- PR #98 Phase 3E: replace mutable PR API enumeration with immutable Git revision checks and reject duplicate records and file-mode changes.

- PR #98 Phase 3D: separate PostgreSQL classification, disposable database execution and required result reporting; preserve all database contracts and fail on unexpected skips. No application or production changes.

- PR #98 Phase 3C: introduce trusted-base, fail-closed PR diff enumeration and optional documentation-only validation in the existing required build job; add resolver and workflow regression tests. Full main/manual and non-documentation validation, desktop/mobile browser coverage, synthetic backup checks, and protected credentials remain unchanged. PostgreSQL conditional execution remains a separate phase; production unchanged.

- PR #98 Phase 3B: add a conservative, fail-closed CI change classifier and isolated unit tests. Documentation-only classification is not yet connected to workflows; all existing build, browser, database and credential boundaries remain unchanged. No production changes.

- Phase C: extend isolated desktop/mobile category deletion regressions and document database reference integrity and release sequencing. No application or migration changes.

- Align six frontend files and six integrity migrations with accepted production release for #92; staging migration and deployment require separate approval.

- Harden the staging freeze runbook with bounded locking, effective column and anonymous permission checks, maintenance and recovery gates, and synthetic PostgreSQL regression coverage.

- Document staging-only write-freeze preparation, owner authorization gates, exact observed budget-table ACL baseline, and reversible SQL drafts. No database changes, backup or workflow dispatch.


- Add staging-only authorized encrypted backup and synthetic CLI restoration regression. No application or database changes; actual backup and recovery require separate approval.

- Correct protected mobile integration assertions to use owner-scoped state instead of desktop-only income controls; verify Settings query-route, selected navigation and visible panel survive refresh. The credentialed suite remains main-only and requires postmerge validation before release promotion.

- Stabilize the mobile January projection persistence regression by waiting for authenticated budget hydration and the saved value after reload, without changing the expected $180 projection.

- Remove the obsolete PR #89 credentialed live-test branch exception; retain automatic and manual live staging runs on `main` only, with workflow eligibility regression coverage and updated CI instructions.

- Add credentialed mobile Chromium smoke coverage for authenticated navigation, refresh, owner switching, and branded confirmation cancellation in the protected staging integration suite.

- Phase 2C: reconcile browser/CI release documentation, record read-only staging migration/RLS/security-advisor findings, and add a release and rollback checklist. Production unchanged; obsolete manual live-test branch exception and credentialed mobile smoke coverage remain open gates.

- Permit manually dispatched protected live staging integration tests on PR #89's approved validation branch, without exposing credentials to arbitrary PR runs; add workflow eligibility regression coverage and update CI responsibilities.

- Fix branded confirmation dialogs displaying the prompt-only “Value” label by honoring hidden controls; add distinct desktop and mobile Playwright regressions. No deletion or sign-out behavior changes.

- Phase 2B: fix live authenticated logout acceptance to interact with the branded confirmation dialog, verify cancellation preserves the current budget, and assert the exact public homepage after confirmed sign-out. Strengthen the logout regression contract; no application or database changes.

- Fix live staging logout redirect race: wait for Supabase sign-out completion before navigating to the public homepage, retain immediate in-memory budget clearing, and strengthen authenticated logout plus source-contract regressions. No schema changes.

- Phase 1 release baseline corrections: reconcile three expense-category SQL filenames with applied staging migration versions (20261117071635, 20261117071637, 20261117071639) without changing SQL or deployed databases; update the exact migration-manifest regression and CI responsibility documentation. No production changes. CI execution and branch-protection verification remain pending.

- Phase A2: share owner/year-scoped optimistic cloud revision writes between regular budget saves and explicit reconciliation; reject stale revisions, preserve insert-only first saves, and add revision contract unit tests. No schema or UI changes.\n- Phase A1 test correction: remove obsolete historical-year navigation scenario; retain rolling three-year desktop/mobile coverage and independent cloud-conflict preservation tests.\n- Phase A1 (staging, pending validation): restrict desktop/mobile year selection and session restoration to current calendar year plus two future years, while retaining historical/cloud conflict records for recovery; align unit and browser regressions.\n

- PR #71 Phase 5 migration-history reconciliation: align three staging SQL filenames with already-applied Supabase migration versions (accounts 20261114221703, recurring rules 20261115043822, B3 account protection 20261117024033). SQL contents and live database/history remain unchanged; add exact manifest regression coverage. Verified staging columns, constraints and owner-scoped policies before repository-only rename. Live credentialed acceptance remains pending after a failed workflow run.

- PR #71 Phase 4: extend independent desktop/mobile Playwright regression coverage for account deletion cancellation, blocked recurring-reference deletion, status messaging, and settings route persistence after refresh. Successful dependency-removal deletion remains covered by credentialed Phase 3 API acceptance. No application UI changes.

- PR #71 Phase 3: add credentialed two-user live staging account-reference acceptance (active/disabled/future/historical rules, cross-owner FK/RLS, nullable account, explicit dependency removal and owner-scoped cleanup); wire into the protected live workflow, with draft-branch manual execution pending verification. No production changes.

- PR #71 Phase 2: extend disposable PostgreSQL B3 contracts for disabled, future and historical recurring account references, atomic failed deletions, explicit dependency removal, and both orderings of concurrent rule creation/account deletion. No deployed database writes.

- PR #71 Phase 1: rebase the draft B3/B4 live acceptance effort onto staging main and consolidate overlapping proposed B4 PostgreSQL checks with the already-merged B4 suite; dedicated live acceptance and additional concurrency assertions remain pending. No production or schema changes.

- B4 (staging PR #72): introduce secret-free PostgreSQL 17 two-owner RLS tests for all four budget tables, cross-owner insert/update/delete denials, and recurring full-date/leap-day constraints; preserve the existing frontend and production data.
- B3 (staging PR #73): guard global recurring-rule account references before deletion; add a forward-only tenant-safe account FK, disposable populated-upgrade/recovery tests, and independent desktop/mobile deletion-confirmation regressions. No production changes.

- Staging A3 account-switch hardening: hide previous-user budget while asynchronous year/account catalog loading runs, block rendering and edits until the verified owner's accounts are ready, and add independent desktop/mobile delayed-catalog plus credentialed integration regressions. No production changes.

- PR #70 (staging, issue #52): document a shared owner-scoped write, conflict, retry, and partial-success contract; preserve account catalog revisions for compare-and-set edits/deletions; prevent stale account updates and cross-session UI write contamination. Add synthetic two-context revision tests and independent desktop/mobile stale-account regressions. No database or production changes.

- PR #69 (staging, issue #46): block in-memory budget edits during active cloud reconciliation on desktop and mobile; conditionally migrate legacy income with owner/year cloud revisions; match generated recurring entries one-to-one during year copying. Added reload, stale-revision, migration/year-copy, and duplicate-copy regressions. No database or production changes.

- B1 staging PR #68: add a disposable PostgreSQL 17 clean migration replay with owner-scoped policy, index and constraint checks; record applied migration IDs and exact staging/source SQL fingerprints plus safe non-destructive repair guidance. No staging or production database writes.

- Phase A2 correction review (staging PR #45): require a cloud-verified, conflict-free source year for manual plan copying and January projection; protect cloud reconciliation against invalid snapshots, missing backups, account switches and concurrent edits; persist owner-scoped recurring retry ranges across browser sessions, auto-retry on sign-in, and distinguish a confirmed cloud budget save from deferred recurring backfill. Expand desktop/mobile recovery regressions. No production changes.

- Phase A2 numeric due-day update (staging only): replace free-text due inputs for fixed/variable expenses, loans and credit cards with 1–31 selectors; persist nullable integer `dueDay`, normalize recognized legacy ordinals without changing financial values, preserve unrecognized dates for review, and use nominal due days with calendar month-end clamping for recurring schedules and year copying. Add an additive staging `budget_recurring_rules.due_day` migration, backfill existing rule versions, and remove incompatible first-of-month constraints for Start/End dates while retaining legacy text columns for backward compatibility. Update desktop/mobile, unit, and schema regression coverage. Production remains unchanged.

- Phase A2 step 4 (staging): preserve generated recurring entries when copying manual plans into future years, avoid exact scheduled duplicates, serialize year-planning actions, roll back unsaved browser-storage failures, and backfill global rules when a local-only year is first inserted through cloud reconciliation. Correct the isolated Supabase browser fixture to avoid silently seeding cloud rows; extend unit and desktop/mobile tests for first-save, recovery, idempotency and failure paths. No schema or production changes.

- Phase A2 step 3: opt-in December-to-January projected opening balance with confirmation, nonzero manual opening protection, and desktop/mobile and unit regression tests. No schema changes.

- Phase A2 steps 1–2 (staging): add a pure year-plan copy module and distinct desktop/mobile **Copy Previous Year’s Plan** actions, requiring confirmation and protecting existing entries, recurring occurrences, historical debt balances, and account assignments. Add unit and responsive browser regression coverage. No schema changes.

- Phase A1 (staging): automatically expose the current year plus two future years, discover all older saved and owner-scoped unsynced years, preserve diverged local budgets instead of choosing by timestamps, remember the selected year per user/session, and move distinct desktop/mobile year selectors outside Settings. Remove manual New Year controls, apply global recurring rules after a virtual year's first successful cloud save, and update impacted unit/browser regression tests. No database schema changes.

- Staging: wait for the mobile navigation drawer to finish entering the viewport before SPA route test clicks; add explicit desktop/mobile recurring date-field acceptance tests and a staging build guard against reintroducing Due day / Start month controls. The live site still requires a successful staging deployment to receive these changes.

- PR #42 Phase 5 staging: harden recurring-cloud snapshot comparison for PostgreSQL jsonb key reordering and equivalent timestamptz representations, preserving nanosecond-precise revision checks and conditional updates. Add unit, desktop, and mobile regression coverage and document remaining pre-merge live-staging verification.

- PR #42 Phase 4 staging: show owner-scoped recurring sync results (added, already present, possible duplicates and deferred years) separately on desktop/mobile, persist incomplete date ranges within the session and provide safe retry that re-reads authoritative cloud data and preserves existing conflict checks. No manual preview or apply controls restored.

- PR #42 Phase 3 staging: connect future-effective recurring edits and reactivation to automatic missing-entry synchronization; disabling preserves existing entries. Display upcoming changes in distinct desktop/mobile views, synchronize global rules on new budget-year creation, and prevent accidentally replacing an existing year. Add service and browser regression tests.

- PR #42 staging: restrict automatic recurring backfill to owner-saved cloud years, explicitly save only the selected eligible year on rule creation, pin cloud revisions during synchronization, and preserve unsynced local changes with conflict recovery. Added service and desktop/mobile regression coverage. Existing saved entries are never rewritten; no production changes.

- Temporarily permitted protected manual live integration on PR #33 for pre-merge verification; restored the workflow's main-only execution gate before merging.

- Adopt the committed npm v3 lockfile in all staging CI workflows with `npm ci` and lockfile-keyed npm download caching; retain `--ignore-scripts` for secret-free and credentialed live validation. No change to required check names or deployment gates.

- Harden staging live integration account cleanup with run/owner/name verification before deletion, checked DELETE results and post-delete absence; add regression tests for ownership mismatches. Document CI workflow ownership and safe prerequisite for a future lockfile/cache change.

- Separate live authenticated persistence fixtures from legacy migration: seed a run-scoped modern account and `amount`/`accountId` income, verify Supabase persistence and fresh-context restoration, and clean up only the test-owned account after deleting its budget. Dedicated browser and unit migration regressions continue to cover legacy CPM/USAA records.
- Reduce staging CI duplication by running live safety unit tests in the primary build only, cancel superseded PR builds without cancelling main deployments, and retain Playwright reports on failure rather than every successful run. Required `build` and `validate` checks remain unchanged; live credentialed workflow remains isolated.
- Staging: seed legacy accounts only when referenced by budget data; allow empty catalogs and unassigned income, and align desktop/mobile income-entry fields. Added regression tests.
- Harden account migration against missing legacy accounts and local cache failures; enable editable account-linked income amounts and add regression coverage.

- Strengthen legacy-income migration browser regression by asserting both editable income rows render after reload; preserve account split, totals, metadata and idempotency checks.

- Automatically migrate legacy CPM/USAA income to account-linked entries after authenticated data loading; preserve source amounts and metadata, create a pre-migration local backup, and skip already-migrated records. Removed manual Split Income UI and updated Playwright and unit regression tests.

- Phase 3 acceptance corrections: safeguard mixed-source legacy income with explicit splitting, simplify new income account assignment, show account selection for all recurring rule types, and initialize accounts on authenticated refresh. Added regression coverage.

- Phase 3 (in progress): introduced account-aware rolling totals and exclusion handling, including legacy CPM/USAA income compatibility and regression tests. Dynamic transaction account selectors and recurring-rule migration are still pending.

- Phase 2 Accounts Manager: distinct desktop and mobile Settings interfaces, authenticated account CRUD, guarded deletion, bundled browser account modules, and regression tests. Account inclusion affects totals only after the account-aware budgeting phase.
- Phase 1 account storage: added user-scoped `budget_accounts` SQL migration with RLS, idempotent legacy account initialization helpers, and regression tests. Existing year documents remain untouched until the account-aware UI is ready. Staging database application is pending verification.


- Added isolated account-model helpers and unit tests for legacy income migration, exclusion totals, and referenced-account removal safeguards. Not yet integrated into the budget UI or cloud persistence.

- Staging draft PR #31: moved desktop year selection, New Year, Auto-Cascade and Recurring Rules controls into a Settings view; added navigation contract tests. Dynamic account management remains unimplemented.

- Corrected public homepage Forgot Password to request an email and send a Supabase recovery link rather than navigating directly to the token-only reset page; updated desktop/mobile regression coverage.

- Fixed staging password recovery callback timing so delayed Supabase events do not immediately appear expired; added recovery token-hash verification and desktop/mobile regression tests. No production changes.

- Restored the approved Rolling Budget logo, purple styling, responsive spacing, and account-mode navigation in public sign-in and registration dialogs, with desktop/mobile regression tests.
- Corrected the invalid logout URL assertion syntax in live authenticated acceptance.

- Updated live authenticated acceptance to bootstrap Supabase sessions before entering the protected `/app/` route, verify cloud restore and account isolation, and assert public-homepage redirects after logout.

- Fixed browser sign-out regression tests to explicitly accept native confirmation dialogs and added desktop/mobile coverage for cancelling sign-out.

- Fixed the simulated auth client to persist sign-out state across page navigation, preventing the public homepage from immediately re-authenticating after logout.

- Updated remaining signed-out browser assertions for authenticated owner-scoped storage, account status, and desktop/mobile sign-out navigation.

- Updated desktop and mobile browser acceptance tests to use an isolated simulated signed-in Supabase client, while separately asserting public homepage behavior and anonymous app redirects.

- Added a public responsive Rolling Budget homepage and an authenticated app entry at `/app/`. Unauthenticated app visitors are redirected to the homepage and sign-out clears the rendered budget. The legacy app URL remains guarded for compatibility.

- Serialized staging cloud saves per account and year using immutable budget snapshots to prevent earlier edits overwriting later ones. Show an accessible warning when cloud sync fails while preserving local data; added ordering and failure regression tests and strengthened authenticated save assertions.

- Avoid attempting a second logout of a browser-revoked Supabase session in the live authenticated test teardown. Keep owner-verified fixture cleanup, and report the failing teardown phase without exposing tokens or budget data. Added regression coverage.

- Fixed live authenticated browser fixture cleanup after UI logout by signing in again with the dedicated test account, verifying the original owner, deleting only rows marked by the current test run, and signing out the cleanup session. Added regression coverage for identity mismatches.

- Corrected authenticated browser regression tests to target the CPM income field explicitly and verify logout removes signed-in account data without assuming all baseline table inputs disappear.

- Hardened staging PostgreSQL default privileges for objects created by the `postgres` migration role in the exposed `public` schema. New tables, sequences, and functions no longer grant access to client roles by default; new functions no longer inherit PUBLIC EXECUTE. Existing table grants, row policies, and budget records are unchanged. Added migration and regression coverage.

- Improved live staging integration setup diagnostics to identify the failing stage and safe HTTP status/code without logging credentials, tokens, or response payloads.

- Added a desktop-only Back to Overview control to the Recurring Rules Manager and fixed Auto-Cascade label contrast in the dark header; retained the mobile sidebar navigation and added desktop/mobile regression assertions.

- Added a branded staging password-reset page, routed Forgot Password emails to it, validated recovery sessions before password updates, and added desktop/mobile regression coverage.
- Added a branded staging email-confirmation page, routed new signups to it, and added desktop/mobile coverage for successful, invalid, and expired confirmation links.

- Aligned authenticated staging API and browser integration tests with the current redesigned dashboard and `budget_ui_years` storage table; legacy Release 2 `budget_data` remains untouched.
- Removed the unused pinned production-repository checkout from the live staging workflow so builds and tests use the exact staging application revision.
- Replaced obsolete Release 2 browser assertions with coverage for authenticated cloud save/restore, account switching isolation, and logout clearing.
- Updated live-test documentation to state the reserved fixture years and current test scope.

- Added the Rolling Budget brand guidelines as the reference for logo construction, color palette, typography, and brand voice.
- Updated Sign In, Create Account, and Forgot Password dialogs with the official three-bar logo, clearer copy, inline feedback, and responsive controls.
- Moved Recurring Rules and Year Management into the mobile navigation sidebar and simplified the Settings view to account and cloud-sync access.
- Standardized mobile navigation and authentication touch targets; added desktop and mobile regression coverage for the new behavior.

- Removed the Recurring Rules Manager back button; users return to Overview, Plan, or Settings through the navigation menu. Kept navigation accessible while the manager is open.
- Added a dedicated Recurring Rules Manager with distinct desktop table and mobile card views.
- Added monthly, every-two-months, quarterly, every-six-months, and annual frequencies; removed the end-month field.
- Added enable/disable controls and regression coverage for frequency placement, legacy-rule safety, and mobile overflow.

- CI Phase 5A: consolidate secret-free application and PostgreSQL validation with one classification job, preserving required check names and regression assertions.

- CI Phase 5B.2: add advisory impact classifier and regression tests; no workflow execution changes.

- CI Phase 5B.3: integrate trusted impact classification and explicit PostgreSQL and backup exemptions; retain browser coverage.

- CI Phase 5B.4: add executable required-gate regression matrix and unsafe impact-diff scenarios.

- CI Phase 5C.2: centralize credential-free live-test preflight and cover all six live harness sources; retain separate protected live preflight and credential boundaries. Add executable unit and workflow-contract regression coverage.

- CI Phase 5C.3: depend on same-run required checks for automatic main live integration; retain manual preflight and protected credentials.

- CI Phase 5C.4A: consolidate repeated workflow contract assertions and document regression ownership; retain executable and application coverage.

- CI Phase 5C.4B: consolidate Settings source contracts; preserve separate desktop/mobile browser acceptance.

- CI Phase 5C.4C: consolidate migration workflow assertions and retain exact migration manifest and database security coverage.

- CI Phase 5C.4D.1: strengthen scoped regression contracts, remove duplicate literal gate assertions and rename classification workflow suite.

- CI Phase 5D.2: retire the legacy staging browser-test branch push trigger while retaining main, PR and manual validation.

- CI Phase 5D.3: remove redundant generic frontend upload while preserving Pages packaging and browser failure evidence.

- CI Phase 5D.4A: add authenticated recurring-manager logout and cross-tab session isolation regression scenarios.

- CI Phase 5D.4B: retire historical logout diagnostics; preserve protected integration and require runtime validation before production promotion.

- CI Phase 5D.4C.1: update authenticated safe reporter allowlist and add synthetic output-safety regression tests.

- CI Phase 5D.4C.2: document secure authenticated failure triage, fixture recovery and diagnostic secret retirement prerequisites.

- CI Phase 5E.2A: add real Git repository classification regression fixtures without changing trusted classifier behavior.

- CI Phase 5E.2B: refine exact documentation exemptions, restore full validation for branding guidelines, retain write-freeze SQL validation and extend classifier and real Git regression coverage.

- CI Phase 5E.2C: isolate backup-only validation from unrelated frontend setup and acceptance while retaining targeted security and synthetic recovery checks.

- CI Phase 5E.3: require successful build and PostgreSQL contract gates before staging Pages deployment; retain main-only eligibility and add deployment wiring regression coverage.

- Fix synthetic PostgreSQL TCP readiness, safe startup diagnostics and independent backup shell syntax checks; add four executable readiness tests.

- Restrict browser failure artifacts to failed browser acceptance and require TCP SQL readiness for the disposable migration database.

- Extract shared backup generation library while preserving protected export guards and archive format; add executable failure-path coverage.

- Exercise shared backup generation in the synthetic CLI restoration regression; preserve restoration and owner isolation assertions and verify the coverage manifest.

- Harden CI classification with duplicate-record rejection, real Git merge fixtures and exact required gate wiring regression assertions.

- Reconcile the authoritative staging CI contract, browser, backup, live integration and rollout guidance with the consolidated workflows; preserve historical changelog and Git history. Hosted reduced-mode and protected runtime verification remain rollout requirements.

- Document the approved single-maintainer staging environment policy: independent environment reviewers are optional while there is one maintainer; preserve automated gates, explicit main-only restrictions, credential isolation and manual backup authorization. No workflow or repository settings changed.

- Consolidate real Git resolver fixtures, suppress raw authenticated assertion details in favor of fixed diagnostic codes, align desktop/mobile integration naming and document residual workflow trust boundaries.

- Correct automatic reusable live integration by explicitly mapping the five required environment secret names and declaring them required; retain main-only protected execution, manual dispatch and exact credential-scope regression checks.

- Strengthen recurring-rule reload regression coverage after hosted probe #106: wait for authenticated hydration, explicitly hold/release mock cloud discovery on desktop and mobile, verify full calendar dates and exact saved occurrences, preserve disable-rule entries, and assert automatic recurring-route restoration and active navigation without reopening the manager. Preserve open-ended mobile coverage, verify occurrence ownership against the persisted rule, and clean up held discovery even when navigation or barrier detection fails. No application behavior changed; related to #55.

- Extend protected staging browser acceptance for #55 with distinct desktop/mobile real recurring-date and future-year January projection persistence, exact owner/run-scoped cleanup, and safe reporter coverage. No workflow, application or schema changes; live validation remains main-only.

- Harden live browser cleanup with independent verified fixture steps and dependency-safe account deletion, conditional revision/name predicates, dynamic calendar years and visible January balance assertions. Retain marked seeded future-year fixture for safe cleanup; document first-insert limitation. No application or credential-boundary changes.

- Add fail-closed release fixture preflight and allowlisted protected browser failure-stage diagnostics for #55; retain all nine acceptance scenarios and sensitive-output suppression. Document dedicated empty-owner provisioning and unresolved runtime verification. No application, schema, secret or workflow changes.

- Verify safe live-stage annotation delivery through real credential-free Playwright lifecycle failures; complete release context failure boundaries and distinguish occupied reserved years. Preserve all protected acceptance assertions and fail-closed cleanup. No workflow or application changes.

- Isolate the two protected release acceptance scenarios on dedicated staging user C for #55, preserve A/B and existing assertions, verify distinct authenticated owner identities, enforce empty baseline before and after run-owned cleanup, and scope C secrets to the protected browser step. Update workflow contracts, safety regressions and provisioning documentation; no application or database changes.

- Add credential-free integration tests for the shared authenticated fixture lifecycle (I-01/I-02), including identity and mutation boundaries, partial setup recovery, final empty-owner verification and revocation of mismatched cleanup sessions. Preserve the nine protected UI scenarios and protected credential scope.
