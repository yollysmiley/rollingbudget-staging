export function requiredSettings(env, release = false) {
  const names = ['STAGING_PUBLISHABLE_KEY', 'STAGING_TEST_A_EMAIL', 'STAGING_TEST_A_PASSWORD', 'STAGING_TEST_B_EMAIL', 'STAGING_TEST_B_PASSWORD'];
  if (release) names.push('STAGING_TEST_C_EMAIL', 'STAGING_TEST_C_PASSWORD');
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

export function fixtureRoles(title) {
  if (title === 'desktop credentialed recurring dates and January planning survive reload' ||
      title === 'mobile credentialed recurring dates and January planning survive reload') return ['C'];
  if (title === 'authenticated cloud save survives a fresh browser context') return ['A'];
  if ([
    'account switching loads only the selected account budget',
    'UI logout clears the signed-in budget before another account is loaded',
    'authenticated mobile navigation and owner isolation survive reload',
    'desktop recurring manager logout discards private form and budget state',
    'mobile recurring manager logout discards private form and budget state',
    'UI logout propagates to another tab without retaining account budget'
  ].includes(title)) return ['A', 'B'];
  throw new Error('Unknown authenticated scenario role');
}

export function credentialForRole(settings, role) {
  if (!['A', 'B', 'C'].includes(role)) throw new Error('Unknown fixture credential role');
  const email = settings['STAGING_TEST_' + role + '_EMAIL'];
  const password = settings['STAGING_TEST_' + role + '_PASSWORD'];
  if (!email || !password) throw new Error('Missing fixture role credentials');
  return { email, password };
}

export function assertDistinctFixtureOwners(sessions) {
  const ids = [...sessions.values()].map(session => session?.user?.id);
  if (!ids.length || ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) {
    throw new Error('Fixture identities must be distinct');
  }
}

// Only selected, preflight-approved sessions that attempted fixture creation may delete.
export function mayCleanupFixture(account, selected, eligible, attempted) {
  return !!account?.user?.id && selected.includes(account) &&
    eligible.has(account.user.id) && attempted.has(account.user.id);
}
