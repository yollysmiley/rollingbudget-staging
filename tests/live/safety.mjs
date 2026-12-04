export function requiredSettings(env) {
  const names = ['STAGING_PUBLISHABLE_KEY', 'STAGING_TEST_A_EMAIL', 'STAGING_TEST_A_PASSWORD', 'STAGING_TEST_B_EMAIL', 'STAGING_TEST_B_PASSWORD'];
  if (names.some(name => !env[name])) throw new Error('Missing live-test settings');
  if (!env.STAGING_PUBLISHABLE_KEY.startsWith('sb_publishable_')) throw new Error('Staging publishable key required');
  return Object.fromEntries(names.map(name => [name, env[name]]));
}
export function logoutAccepted(status, body) {
  return status === 200 || status === 204 || ((status === 403 || status === 404) && body?.code === 'session_not_found');
}
export function assertOwnedFixture(row, id, userId, run) {
  if (row.id !== id || row.user_id !== userId || row.state?.integrationRun !== run) throw new Error('Fixture ownership mismatch; refusing cleanup');
}
export async function withDownload(download, action) {
  try { return await action(download); } finally { await download.delete(); }
}

export async function verifiedCleanupSession(account, signIn) {
  const session = await signIn();
  if (!session?.access_token || session.user?.id !== account.user?.id) {
    throw new Error('Cleanup session identity mismatch; refusing fixture deletion');
  }
  return session;
}

export function shouldLogoutOriginalSession(uiLoggedOutOwners, userId) {
  return !uiLoggedOutOwners.has(userId);
}

export function assertOwnedAccountFixture(row, id, userId, run) {
  if (row?.id !== id || row?.user_id !== userId || row?.name !== 'Integration account ' + run) {
    throw new Error('Account fixture ownership mismatch; refusing cleanup');
  }
}

export function assertOwnedRecurringFixture(row, owner, name, run, expectedId = null) {
  if (!row?.id || row.user_id !== owner || row.name !== name ||
      !['desktop', 'mobile'].some(view => name === 'Release recurring ' + run + ' ' + view) ||
      (expectedId !== null && row.id !== expectedId)) {
    throw new Error('Recurring fixture ownership mismatch; refusing cleanup');
  }
}

export function assertOwnedBudgetFixture(row, owner, year, run) {
  if (row?.user_id !== owner || Number(row?.year) !== year ||
      row?.budget_data?.integrationRun !== run || !row?.updated_at) {
    throw new Error('Budget fixture ownership mismatch; refusing cleanup');
  }
}

// Budget and rule cleanup are independent; account deletion requires all of them.
export async function cleanupFixtureSteps(steps, removeAccount) {
  const failures = [];
  for (const step of steps) {
    try { await step.run(); }
    catch { failures.push(step.code === 'BUDGET_CLEANUP' ? 'BUDGET_CLEANUP' : 'RULE_CLEANUP'); }
  }
  if (failures.length) failures.push('ACCOUNT_CLEANUP_BLOCKED');
  else {
    try { await removeAccount(); }
    catch { failures.push('ACCOUNT_CLEANUP'); }
  }
  return failures;
}

export const RELEASE_PREFLIGHT = Object.freeze([
  Object.freeze(['budget_ui_years', 'FIXTURE_YEARS_NOT_EMPTY']),
  Object.freeze(['budget_accounts', 'FIXTURE_ACCOUNTS_NOT_EMPTY']),
  Object.freeze(['budget_recurring_rules', 'FIXTURE_RULES_NOT_EMPTY']),
  Object.freeze(['budget_expense_categories', 'FIXTURE_CATEGORIES_NOT_EMPTY'])
]);

export async function checkEmptyFixtureRead(readRows, nonemptyCode, recordFailure) {
  let rows;
  try { rows = await readRows(); }
  catch {
    recordFailure('FIXTURE_PREFLIGHT_FAILED');
    throw new Error('Release fixture preflight request failed');
  }
  if (!Array.isArray(rows)) {
    recordFailure('FIXTURE_PREFLIGHT_FAILED');
    throw new Error('Invalid release fixture preflight response');
  }
  if (rows.length !== 0) {
    recordFailure(nonemptyCode);
    throw new Error('Dedicated release fixture owner must be empty');
  }
}

export async function checkEmptyReleaseOwner(readRows, recordFailure) {
  for (const [table, code] of RELEASE_PREFLIGHT) {
    await checkEmptyFixtureRead(() => readRows(table), code, recordFailure);
  }
}

// Keep the primary failure when closing the context also fails.
export async function withReleaseContext(create, execute, currentStage, recordFailure) {
  let context, failed = false;
  try {
    context = await create();
    await execute(context);
  } catch {
    failed = true;
    recordFailure(currentStage());
    throw new Error('Release acceptance stage failed');
  } finally {
    if (context) {
      try { await context.close(); }
      catch {
        recordFailure('FIXTURE_CLEANUP_FAILED');
        if (!failed) throw new Error('Release browser context cleanup failed');
      }
    }
  }
}
