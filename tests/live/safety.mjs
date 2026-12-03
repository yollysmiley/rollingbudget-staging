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
