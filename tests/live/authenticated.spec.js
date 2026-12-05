import { test, expect, devices } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { assertOwnedRecurringFixture, withReleaseContext } from './safety.mjs';
import { createFixtureLifecycle } from './fixture-lifecycle.mjs';

const URL = 'https://phiscfwfuzeptetimdbo.supabase.co';
const YEAR = new Date().getFullYear();
const RUN = randomUUID();
const FIXTURE_ACCOUNT_ID = 'integration-' + RUN;
const recordFailure = code => test.info().annotations.push({ type: 'safe-live-stage', description: code });
const lifecycle = createFixtureLifecycle({ url: URL, year: YEAR, run: RUN, env: process.env,
  transport: (...args) => fetch(...args), recordFailure });
const { api, rows, seed, seedReleaseYears, releaseRulePath } = lifecycle;

const AUTH_STORAGE_KEY = 'rollingbudget_staging_phiscfwfuzeptetimdbo_auth';

async function establishSession(page, account) {
  // Seed the same per-origin storage used by Supabase before the protected app initializes.
  await page.goto('/');
  await page.evaluate(({ key, session }) => {
    localStorage.setItem(key, JSON.stringify(session));
  }, { key: AUTH_STORAGE_KEY, session: account });
  await page.goto('/app/');
  await expect(page.locator('html')).toHaveClass(/budget-authenticated/);
  await expect.poll(() => page.evaluate(id => currentUser?.id === id, account.user.id)).toBe(true);
}

async function switchTo(page, account, label) {
  const result = await page.evaluate(async session => {
    const { error } = await supabaseClient.auth.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token
    });
    return error ? error.message : null;
  }, { access_token: account.access_token, refresh_token: account.refresh_token });
  expect(result).toBeNull();
  await expect.poll(() => page.evaluate(id => currentUser?.id === id, account.user.id)).toBe(true);
  // The year may arrive before its owner-scoped catalog. Do not interact before both are ready.
  await expect.poll(() => page.evaluate(id => accountReadyOwner === id, account.user.id)).toBe(true);
  await expect.poll(() => page.evaluate(id => budgetAccounts.some(account => account.id === id), FIXTURE_ACCOUNT_ID)).toBe(true);
  await expect(page.locator('html')).toHaveClass(/budget-authenticated/);
  if (label) {
    await expect.poll(() => page.evaluate(year => db[year]?.months?.[0]?.income?.[0]?.name, YEAR)).toBe(label);
    await page.evaluate(() => selectMonth(0));
    await expect(page.locator('#incomeBody input:not([type])').first()).toHaveValue(label);
  }
}

async function open(context, account, label) {
  const page = await context.newPage();
  page.on('dialog', dialog => dialog.accept());
  await establishSession(page, account);
  if (label) {
    await expect.poll(() => page.evaluate(year => db[year]?.months?.[0]?.income?.[0]?.name, YEAR)).toBe(label);
    await page.evaluate(() => selectMonth(0));
    await expect(page.locator('#incomeBody input:not([type])').first()).toHaveValue(label);
  }
  return page;
}

test.beforeEach(async ({}, info) => lifecycle.beforeEach(info.title));
test.afterEach(async () => lifecycle.afterEach());

test('authenticated cloud save survives a fresh browser context', async ({ browser, context }) => {
  const account = lifecycle.accounts[0];
  await seed(account, 'CLOUD-SEED');
  const page = await open(context, account, 'CLOUD-SEED');

  const name = page.locator('#incomeBody input:not([type])').first();
  await name.fill('UI-SAVED');
  await name.press('Tab');
  const amount = page.locator('#incomeBody tr:not(.roll-row) input[aria-label="Income amount"]');
  await expect(amount).toHaveCount(1);
  await expect.poll(() => page.evaluate(year => db[year]?.months?.[0]?.income?.[0]?.accountId, YEAR)).toBe(FIXTURE_ACCOUNT_ID);
  await amount.fill('4321.25');
  await amount.press('Tab');
  await expect.poll(() => page.evaluate(year => db[year]?.months?.[0]?.income?.[0]?.amount, YEAR)).toBe(4321.25);

  await expect.poll(async () => (await rows(account))[0]?.budget_data?.months?.[0]?.income?.[0]?.name).toBe('UI-SAVED');
  await expect.poll(async () => (await rows(account))[0]?.budget_data?.months?.[0]?.income?.[0]?.amount).toBe(4321.25);
  await expect.poll(async () => (await rows(account))[0]?.budget_data?.months?.[0]?.income?.[0]?.accountId).toBe(FIXTURE_ACCOUNT_ID);

  const fresh = await browser.newContext({ locale: 'en-US', trace: 'off' });
  try {
    const restored = await open(fresh, account, 'UI-SAVED');
    await expect(restored.locator('#incomeBody tr:not(.roll-row) input[aria-label="Income amount"]')).toHaveValue('4321.25');
    await expect.poll(() => restored.evaluate(year => db[year]?.months?.[0]?.income?.[0]?.accountId, YEAR)).toBe(FIXTURE_ACCOUNT_ID);
    await expect.poll(() => restored.evaluate(year => db[year]?.months?.[0]?.income?.[0]?.amount, YEAR)).toBe(4321.25);
    await expect(restored.locator('#incTotalBadge')).toHaveText('$4,321.25');
  } finally {
    await fresh.close();
  }
});

test('account switching loads only the selected account budget', async ({ context }) => {
  const [a, b] = lifecycle.accounts;
  await seed(a, 'ACCOUNT-A');
  await seed(b, 'ACCOUNT-B');
  const page = await open(context, a, 'ACCOUNT-A');

  await switchTo(page, b, 'ACCOUNT-B');
  await expect(page.locator('#incomeBody')).not.toContainText('ACCOUNT-A');

  await switchTo(page, a, 'ACCOUNT-A');
  await expect(page.locator('#incomeBody')).not.toContainText('ACCOUNT-B');
});

test('UI logout clears the signed-in budget before another account is loaded', async ({ context }) => {
  const [a, b] = lifecycle.accounts;
  await seed(a, 'LOGOUT-A');
  await seed(b, 'LOGOUT-B');
  const page = await open(context, a, 'LOGOUT-A');

  // The app uses a branded HTML confirmation dialog, not window.confirm().
  // First verify cancelling leaves the authenticated budget intact.
  await page.locator('#authBtn').click();
  await expect(page.locator('#rbDialogBackdrop')).toBeVisible();
  await expect(page.locator('#rbDialogMessage')).toHaveText('Sign out of your account?');
  await page.locator('#rbDialogCancel').click();
  await expect(page.locator('#rbDialogBackdrop')).toBeHidden();
  await expect(page.locator('html')).toHaveClass(/budget-authenticated/);
  await expect(page.locator('#incomeBody input:not([type])').first()).toHaveValue('LOGOUT-A');

  // Confirm the custom dialog before expecting a redirect.
  await page.locator('#authBtn').click();
  await expect(page.locator('#rbDialogBackdrop')).toBeVisible();
  await page.locator('#rbDialogAccept').click();
  await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:\d+\/$/);
  await expect(page.locator('#publicHeadline')).toContainText('Make room for what matters');
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), AUTH_STORAGE_KEY)).toBeNull();
  await expect(page.locator('#incomeBody')).toHaveCount(0);
  lifecycle.markUiLogout(a.user.id);

  // A signed-out visitor cannot reopen the protected budget.
  await page.goto('/app/');
  await expect(page.locator('#publicHeadline')).toContainText('Make room for what matters');
  await expect(page.locator('#incomeBody')).toHaveCount(0);

  // Authenticate as the other account in the same browser without carrying A's budget.
  await establishSession(page, b);
  await expect.poll(() => page.evaluate(year => db[year]?.months?.[0]?.income?.[0]?.name, YEAR)).toBe('LOGOUT-B');
  await page.evaluate(() => selectMonth(0));
  await expect(page.locator('#incomeBody input:not([type])').first()).toHaveValue('LOGOUT-B');
  await expect(page.locator('#incomeBody')).not.toContainText('LOGOUT-A');
});

test('authenticated mobile navigation and owner isolation survive reload', async ({ browser }) => {
  const [a, b] = lifecycle.accounts;
  await seed(a, 'MOBILE-A');
  await seed(b, 'MOBILE-B');
  const mobile = await browser.newContext({ ...devices['iPhone 13'], trace: 'off', screenshot: 'off', video: 'off' });
  try {
    // Shared authentication helpers can assert the desktop income table; mobile
    // verifies owner-scoped state and its own visible navigation instead.
    const page = await open(mobile, a);
    await expect.poll(() => page.evaluate(year => db[year]?.months?.[0]?.income?.[0]?.name, YEAR)).toBe('MOBILE-A');
    await expect(page.locator('#mobileMenuButton')).toBeVisible();
    await page.locator('#mobileMenuButton').click();
    await page.locator('.mobile-sidebar-nav button[data-mobile-tab="settings"]').click();
    await expect(page).toHaveURL(/[?&]page=settings(?:&|$)/);
    await expect(page.locator('body')).toHaveClass(/mobile-tab-settings/);
    await expect(page.locator('#mobileSettingsPanel')).toBeVisible();
    await expect(page.locator('.mobile-sidebar-nav button[data-mobile-tab="settings"]')).toHaveAttribute('aria-current', 'page');
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/budget-authenticated/);
    await expect.poll(() => page.evaluate(() => currentUser?.id)).toBe(a.user.id);
    await expect(page).toHaveURL(/[?&]page=settings(?:&|$)/);
    await expect(page.locator('body')).toHaveClass(/mobile-tab-settings/);
    await expect(page.locator('#mobileSettingsPanel')).toBeVisible();
    await expect(page.locator('.mobile-sidebar-nav button[data-mobile-tab="settings"]')).toHaveAttribute('aria-current', 'page');
    await switchTo(page, b);
    await expect.poll(() => page.evaluate(year => db[year]?.months?.[0]?.income?.[0]?.name, YEAR)).toBe('MOBILE-B');
    await expect.poll(() => page.evaluate(() => accountReadyOwner)).toBe(b.user.id);
    await expect(page.locator('#mobileSettingsPanel')).toBeVisible();
    await expect(page.locator('#mobileAuthBtn')).toBeVisible();
    await page.locator('#mobileAuthBtn').click();
    await expect(page.locator('#rbDialogInputLabel')).toBeHidden();
    await expect(page.locator('#rbDialogBackdrop')).toBeVisible();
    await page.locator('#rbDialogCancel').click();
    await expect(page.locator('html')).toHaveClass(/budget-authenticated/);
  } finally {
    await mobile.close();
  }
});

async function openRecurringManagerForLogout(page, view) {
  if (view === 'mobile') {
    await page.locator('#mobileMenuButton').click();
    await expect(page.locator('[data-mobile-action="recurring"]')).toBeInViewport();
    await page.locator('[data-mobile-action="recurring"]').click();
  } else {
    await page.locator('#desktopRecurringButton').click();
  }
  await expect(page).toHaveURL(/[?&]page=recurring-rules(?:&|$)/);
  await expect(page.locator('body')).toHaveClass(/recurring-manager-open/);
}

for (const view of ['desktop', 'mobile']) {
  test(view + ' recurring manager logout discards private form and budget state', async ({ browser }) => {
    const [a, b] = lifecycle.accounts;
    await seed(a, 'RULE-LOGOUT-A');
    await seed(b, 'RULE-LOGOUT-B');
    const context = await browser.newContext({
      ...(view === 'mobile' ? devices['iPhone 13'] : devices['Desktop Chrome']),
      trace: 'off', screenshot: 'off', video: 'off'
    });
    try {
      const page = await open(context, a);
      await expect.poll(() => page.evaluate(year => db[year]?.months?.[0]?.income?.[0]?.name, YEAR)).toBe('RULE-LOGOUT-A');
      await openRecurringManagerForLogout(page, view);
      const name = page.locator('[data-recurring-form="' + view + '"] [data-rec-field="name"]');
      await name.fill('PRIVATE-RULE-A');
      await expect(name).toHaveValue('PRIVATE-RULE-A');
      await page.locator(view === 'mobile' ? '#mobileAuthBtn' : '#authBtn').click();
      await expect(page.locator('#rbDialogBackdrop')).toBeVisible();
      await page.locator('#rbDialogAccept').click();
      await expect(page.locator('#publicHeadline')).toBeVisible();
      lifecycle.markUiLogout(a.user.id);
      await expect.poll(() => page.evaluate(key => localStorage.getItem(key), AUTH_STORAGE_KEY)).toBeNull();
      await expect(page.locator('[data-recurring-form]')).toHaveCount(0);
      await page.goto('/app/?page=recurring-rules');
      await expect(page.locator('#publicHeadline')).toBeVisible();
      await establishSession(page, b);
      await expect.poll(() => page.evaluate(year => db[year]?.months?.[0]?.income?.[0]?.name, YEAR)).toBe('RULE-LOGOUT-B');
      await openRecurringManagerForLogout(page, view);
      await expect(name).toHaveValue('');
      await expect.poll(() => page.evaluate(() => JSON.stringify(db).includes('RULE-LOGOUT-A'))).toBe(false);
    } finally {
      await context.close();
    }
  });
}

test('UI logout propagates to another tab without retaining account budget', async ({ context }) => {
  const [a, b] = lifecycle.accounts;
  await seed(a, 'TAB-LOGOUT-A');
  await seed(b, 'TAB-LOGOUT-B');
  const first = await open(context, a, 'TAB-LOGOUT-A');
  const second = await context.newPage();
  await second.goto('/app/');
  await expect(second.locator('html')).toHaveClass(/budget-authenticated/);
  await expect.poll(() => second.evaluate(year => db[year]?.months?.[0]?.income?.[0]?.name, YEAR)).toBe('TAB-LOGOUT-A');
  await second.evaluate(() => selectMonth(0));
  await expect(second.locator('#incomeBody input:not([type])').first()).toHaveValue('TAB-LOGOUT-A');
  await first.locator('#authBtn').click();
  await expect(first.locator('#rbDialogBackdrop')).toBeVisible();
  await first.locator('#rbDialogAccept').click();
  await expect(first.locator('#publicHeadline')).toBeVisible();
  lifecycle.markUiLogout(a.user.id);
  // Do not reload the second tab: propagation must occur automatically.
  await expect(second.locator('#publicHeadline')).toBeVisible();
  await expect(second.locator('#incomeBody')).toHaveCount(0);
  await expect.poll(() => second.evaluate(key => localStorage.getItem(key), AUTH_STORAGE_KEY)).toBeNull();
  await second.goto('/app/');
  await expect(second.locator('#publicHeadline')).toBeVisible();
  await establishSession(second, b);
  await expect.poll(() => second.evaluate(year => db[year]?.months?.[0]?.income?.[0]?.name, YEAR)).toBe('TAB-LOGOUT-B');
  await second.evaluate(() => selectMonth(0));
  await expect(second.locator('#incomeBody input:not([type])').first()).toHaveValue('TAB-LOGOUT-B');
  await expect.poll(() => second.evaluate(() => JSON.stringify(db).includes('TAB-LOGOUT-A'))).toBe(false);
});

async function assertReleaseReady(page, owner) {
  await expect(page.locator('html')).toHaveClass(/budget-authenticated/);
  await expect.poll(() => page.evaluate(() => currentUser?.id)).toBe(owner);
  await expect.poll(() => page.evaluate(() => accountReadyOwner)).toBe(owner);
}

function releaseOccurrences(budget, name) {
  return budget?.months?.flatMap((month, index) => month.fixed.filter(entry => entry.name === name)
    .map(entry => [index, entry.recurringRuleId, entry.occurrenceId, entry.amount, entry.dueDay])) ?? null;
}

async function checkReleaseOccurrences(page, account, year, name, expected) {
  await expect.poll(async () => releaseOccurrences((await rows(account, year))[0]?.budget_data, name)).toEqual(expected);
  await expect.poll(() => page.evaluate(({ year, name }) =>
    db[year]?.months?.flatMap((month, index) => month.fixed.filter(entry => entry.name === name)
      .map(entry => [index, entry.recurringRuleId, entry.occurrenceId, entry.amount, entry.dueDay])) ?? null,
    { year, name })).toEqual(expected);
}

async function releasePersistence(browser, view) {
  const account = lifecycle.releaseOwner, year = YEAR, next = year + 1;
  const name = 'Release recurring ' + RUN + ' ' + view;
  const start = year + '-01-10', end = year + '-12-31';
  const scope = await seedReleaseYears(account, year, next, name);
  const mobile = view === 'mobile';
  let stage = 'FIXTURE_SETUP_FAILED';
  await withReleaseContext(() => browser.newContext({
    ...(mobile ? devices['iPhone 13'] : devices['Desktop Chrome']),
    trace: 'off', screenshot: 'off', video: 'off'
  }), async context => {
    const page = await open(context, account);
    await assertReleaseReady(page, account.user.id);
    stage = 'RECURRING_PERSISTENCE_FAILED';
    if (mobile) {
      await page.locator('#mobileMenuButton').click();
      await page.locator('[data-mobile-tab="plan"]').click();
    } else await page.locator('#desktopBudgetButton').click();
    const yearSelect = page.locator(mobile ? '#mobileActiveYearSelect' : '#activeYearSelect');
    await yearSelect.selectOption(String(year));
    await openRecurringManagerForLogout(page, view);
    const form = page.locator('[data-recurring-form="' + view + '"]');
    await form.locator('[data-rec-field="name"]').fill(name);
    await form.locator('[data-rec-field="amount"]').fill('80');
    await form.locator('[data-rec-field="startDate"]').fill(start);
    await form.locator('[data-rec-field="endDate"]').fill(end);
    await form.locator('[data-rec-field="frequency"]').selectOption('quarterly');
    await page.locator(mobile ? '#recurringMobileView' : '#recurringDesktopView')
      .getByRole('button', { name: 'Add rule' }).click();
    const list = page.locator(mobile ? '#mobileRulesList' : '#desktopRulesList');
    await expect(list).toContainText(name);
    await expect.poll(async () => (await api(releaseRulePath(account.user.id, name), account)).length).toBe(1);
    const [rule] = await api(releaseRulePath(account.user.id, name), account);
    assertOwnedRecurringFixture(rule, account.user.id, name, RUN);
    scope.id = rule.id;
    expect([rule.start_date, rule.end_date, rule.frequency, Number(rule.amount)]).toEqual([start, end, 'quarterly', 80]);
    const expected = ['01','04','07','10'].map(month =>
      [Number(month)-1, rule.id, JSON.stringify([rule.id, year + '-' + month + '-10']), 80, 10]);
    await checkReleaseOccurrences(page, account, year, name, expected);
    stage = 'ROUTE_RESTORATION_FAILED';
    await page.reload();
    await assertReleaseReady(page, account.user.id);
    await expect(page).toHaveURL(/[?&]page=recurring-rules(?:&|$)/);
    await expect(page.locator(mobile ? '[data-mobile-action="recurring"]' : '#desktopRecurringButton')).toHaveAttribute('aria-current', 'page');
    await expect(list).toBeVisible();
    stage = 'RECURRING_PERSISTENCE_FAILED';
    await expect(list).toContainText(name);
    await expect(list).toContainText(start);
    await expect(list).toContainText('Quarterly');
    if (!mobile) await expect(list).toContainText(end);
    expect(await api(releaseRulePath(account.user.id, name), account)).toEqual([rule]);
    await checkReleaseOccurrences(page, account, year, name, expected);
    const source = (await rows(account, year))[0].budget_data;
    stage = 'JANUARY_PROJECTION_FAILED';

    if (mobile) {
      await page.locator('#mobileMenuButton').click();
      await page.locator('[data-mobile-tab="plan"]').click();
    } else await page.locator('#desktopBudgetButton').click();
    await yearSelect.selectOption(String(next));
    const projection = page.locator(mobile ? '#mobileProjectJanuary' : '#desktopProjectJanuary');
    await expect(projection).toBeVisible();
    await projection.click();
    await expect(page.locator('#rbDialogMessage')).toContainText('$180.00');
    await page.locator('#rbDialogAccept').click();
    await expect.poll(async () => (await rows(account, next))[0]?.budget_data?.months?.[0]?.recordedLeftover).toBe(180);
    await expect(projection).toBeHidden();
    stage = 'ROUTE_RESTORATION_FAILED';
    await page.reload();
    await assertReleaseReady(page, account.user.id);
    await expect(page).toHaveURL(/[?&]page=budget(?:&|$)/);
    stage = 'JANUARY_PROJECTION_FAILED';
    await expect(yearSelect).toHaveValue(String(next));
    await expect.poll(() => page.evaluate(() => selectedIdx)).toBe(0);
    await expect.poll(() => page.evaluate(y => db[y]?.months?.[0]?.recordedLeftover, String(next))).toBe(180);
    await expect(projection).toBeHidden();
    const opening = mobile
      ? page.locator('#rollingStrip .month-pill.active .m-sub')
      : page.locator('#kpiGrid .kpi-card').filter({ hasText: 'Rolled In From Last Month' }).locator('.kpi-val');
    await expect(opening).toBeVisible();
    await expect(opening).toHaveText(mobile ? 'In: $180.00' : '$180.00');
    await checkReleaseOccurrences(page, account, year, name, expected);
    expect((await rows(account, year))[0].budget_data).toEqual(source);
    expect(releaseOccurrences((await rows(account, next))[0]?.budget_data, name)).toEqual([]);
  }, () => stage, recordFailure);
}

test('desktop credentialed recurring dates and January planning survive reload', async ({ browser }) => {
  await releasePersistence(browser, 'desktop');
});

test('mobile credentialed recurring dates and January planning survive reload', async ({ browser }) => {
  await releasePersistence(browser, 'mobile');
});
