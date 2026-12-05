# Browser acceptance tests

In full and presentation CI modes, the staging build runs Node unit/security/contract regressions and Playwright desktop and mobile Chromium suites against a freshly built local `dist/` site. The suites live in `tests/browser/budget.spec.js` (desktop) and `tests/browser/mobile.spec.js` (mobile). Test counts must be obtained from the current Playwright `--list` output rather than historical fixed totals.

Browser fixtures mock or block Supabase requests; these tests validate UI behavior, not real Supabase authorization or persistence. The protected `live-staging-tests.yml` workflow separately runs real staging authentication, owner isolation, persistence, and authenticated desktop acceptance. The same protected live suite includes a credentialed mobile Chromium smoke test for sidebar navigation, Settings query-route persistence across reload, owner isolation, and dialog cancellation; this does not replace a real-device Safari smoke test. The mobile test checks mobile-visible panels and owner-scoped state rather than hidden desktop income-table controls. The protected workflow runs only on staging `main`, so this credentialed smoke test is not executed by PR checks; it must be verified on the approved staging main commit before release promotion.

Run locally: `npm ci`, `npx playwright install chromium`, `node scripts/build-staging.mjs`, `node --test tests/*.test.mjs tests/live/*.test.mjs`, and `npm run test:e2e`. Python 3 is required for the Playwright local server. CI retains browser failure artifacts for seven days only when browser acceptance fails. Lightweight and backup-only PRs omit browser acceptance; see [CI responsibilities](CI_RESPONSIBILITIES.md).

Mobile Playwright uses Chromium device emulation; it does not validate iOS Safari. Before production promotion, manually smoke-test sign-in/sign-out, Overview/Plan/Recurring Rules/Settings navigation, account isolation, expense-category changes, and cloud reload on a real mobile browser. Record device, browser, commit, result and issues.

## Recurring Rules Manager coverage

The recurring-rules manager has separate desktop table and mobile card layouts. Browser coverage verifies frequency-based month placement, disabling newly generated entries, preserving legacy manually stored budget entries when a legacy rule is disabled, mobile layout visibility, and narrow-viewport overflow.


## Recurring manager navigation regression

Desktop and mobile browser tests verify the manager has no Back to budget control and the app header remains visible. Mobile acceptance coverage opens the manager and navigates to Plan, Settings, and Overview through the sidebar without a page refresh.


## Email confirmation page

The confirmation page is built as a separate static route and tested on desktop and mobile Chromium. Browser tests stub the Supabase client to cover successful session detection and invalid or expired links without contacting the staging Auth API or creating real users. Live email delivery and a real inbox confirmation still require a staging smoke test.

Settings structural regression ownership: `tests/settings-ui-contract.test.mjs` covers desktop and mobile DOM contracts, year controls, shared state and responsive CSS. Browser Settings and SPA acceptance remain independent behavioral checks.

## Recurring reload synchronization

Navigation completion is not authenticated budget readiness. After reload, await `expectAuthenticatedBudget(page)` before reading budget state, then poll the actual expected persisted data rather than accepting missing years or increasing timeouts. The desktop quarterly and mobile monthly recurring tests deliberately hold the next mocked cloud-year discovery across a real reload, verify that the authenticated gate stays closed and budget state is empty, explicitly release the read, and assert exact saved occurrences, calendar dates, amounts, identities and no duplicates. The desktop case retains bounded quarterly dates and verifies disabling preserves entries; the mobile case retains an open-ended monthly rule and verifies its null end date and both responsive views after reload. Both compare the generated recurringRuleId and embedded occurrence identifier against the independently persisted owner-scoped rule. The fixture clears its one-shot marker and releases any held response even if reload or barrier detection fails. Both tests assert the recurring query route, visible rule list and active navigation without clicking back into the manager after refresh. The mock is opt-in and isolated to the test page. These tests do not replace credentialed release acceptance (#55); account concurrency (#60) remains separate.

Targeted repeat command after building staging: `npx playwright test -g 'desktop recurring rule dates are saved|mobile automatic recurring backfill persists' --repeat-each=20 --retries=0` (40 executions, two distinct projects). Follow with the full regression suite. Record actual results and do not conceal failures with retries.

Issue #55 also requires the protected credentialed recurring-date and January planning reload cases on both interfaces. Mocked coverage and PR test discovery are not live or deployed-site acceptance; see [live staging tests](live-staging-tests.md).

Protected release acceptance also checks visible January opening balance independently in desktop KPI and mobile Plan month strip. The target year is seeded empty with a run marker for safe cleanup; first-save insertion is covered by existing mocked scenarios, not claimed as credentialed coverage.

## Account revision concurrency (#60 Phase 2A)

Credential-free desktop and mobile account-manager cases exercise stale rename, inclusion and deletion through their distinct controls, verify the conflict status and unchanged remote row, reload the authoritative catalog, then retry successfully. Additional scenarios delay a committed mock mutation response across the auth owner-switch callback and assert the incoming owner catalog and status are not overwritten. Tests explicitly seed synthetic accounts after an empty baseline; no real Auth or database requests. Unit coverage includes a deletion race after the revision preflight and cross-context recovery after stale edits/removal. Real Supabase concurrency remains Phase 2B. Pending owner-switch control readiness is a separate investigation if a stale disabled state is reproduced.

PR #111 review corrections: rejected inclusion toggles use a single normal click and assert restored state, conflict message, unchanged remote row and successful reload/retry. Owner-switch scenarios cover both committed and zero-row CAS responses for rename, inclusion and removal; assert the incoming owner's existing rendered controls are enabled before any navigation that could hide a stale disabled state. Held responses release once and the fixture restores the original client method in teardown. A control-readiness failure requires application investigation and separate approval; do not weaken the test to pass.

Owner-switch lifecycle correction (#60): retain all 12 enabled-control assertions. Additional desktop/mobile scenarios hold an obsolete rejected account response while a newer UI rename is pending (A-B and A-B-A), assert the current lock and catalog remain intact, reject a duplicate action, then release the current response and verify persisted state. Account editor tests use unfinished rename/create forms and verify they reset across owner switches and return. These are credential-free browser scenarios, not real staging concurrency acceptance.
