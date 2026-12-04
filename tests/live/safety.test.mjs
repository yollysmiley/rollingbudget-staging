import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requiredSettings, logoutAccepted, assertOwnedFixture, withDownload } from './safety.mjs';
test('settings are validated only when explicitly requested', () => {
  assert.throws(() => requiredSettings({}), /Missing/);
  const env = { STAGING_PUBLISHABLE_KEY:'sb_publishable_fixture', STAGING_TEST_A_EMAIL:'a@example.invalid', STAGING_TEST_A_PASSWORD:'synthetic-a', STAGING_TEST_B_EMAIL:'b@example.invalid', STAGING_TEST_B_PASSWORD:'synthetic-b' };
  assert.deepEqual(requiredSettings(env),env);
  assert.throws(() => requiredSettings({...env,STAGING_PUBLISHABLE_KEY:'sb_secret_fixture'}), /publishable/);
});
test('logout cleanup accepts only success or exact already-ended-session response', () => {
  assert(logoutAccepted(204,null)); assert(logoutAccepted(200,{})); assert(logoutAccepted(403,{code:'session_not_found'}));
  for (const status of [400,401,403,404,429,500]) assert.equal(logoutAccepted(status,{code:'unexpected'}),false);
  assert.equal(logoutAccepted(401,{code:'session_not_found'}),false);
});
test('404 cleanup requires the exact session_not_found code', () => {
  assert.equal(logoutAccepted(404,{code:'session_not_found'}),true);
  for (const body of [null,undefined,{},'Not Found',{code:'not_found'},{code:'invalid_token'},{message:'session_not_found'},{code:'SESSION_NOT_FOUND'}]) {
    assert.equal(logoutAccepted(404,body),false);
  }
  for (const status of [400,401,429,500,503]) assert.equal(logoutAccepted(status,{code:'session_not_found'}),false);
});
test('fixture cleanup requires exact ID, owner and run marker', () => {
  const row={id:'row',user_id:'owner',state:{integrationRun:'run'}};
  assertOwnedFixture(row,'row','owner','run');
  for (const args of [['other','owner','run'],['row','other','run'],['row','owner','other']]) assert.throws(()=>assertOwnedFixture(row,...args));
});
test('download is deleted even when inspection fails', async () => {
  let deleted=false; const file={delete:async()=>{deleted=true;}};
  await assert.rejects(withDownload(file,async()=>{throw new Error('synthetic assertion failure');}));
  assert.equal(deleted,true);
});

test('fixture cleanup reauthenticates and verifies the exact owner before deletion', async () => {
  const { verifiedCleanupSession } = await import('./safety.mjs');
  const account = { user: { id: 'owner-a' }, access_token: 'revoked-original-token' };
  const fresh = { user: { id: 'owner-a' }, access_token: 'new-token' };
  assert.equal(await verifiedCleanupSession(account, async () => fresh), fresh);
  await assert.rejects(verifiedCleanupSession(account, async () => ({
    user: { id: 'owner-b' }, access_token: 'other-token'
  })), /identity mismatch/);
  await assert.rejects(verifiedCleanupSession(account, async () => ({
    user: { id: 'owner-a' }
  })), /identity mismatch/);
});

test('UI-revoked session is not signed out again during cleanup', async () => {
  const { shouldLogoutOriginalSession } = await import('./safety.mjs');
  const loggedOut = new Set(['owner-a']);
  assert.equal(shouldLogoutOriginalSession(loggedOut, 'owner-a'), false);
  assert.equal(shouldLogoutOriginalSession(loggedOut, 'owner-b'), true);
  assert.equal(shouldLogoutOriginalSession(new Set(), 'owner-a'), true);
});

test('integration account cleanup refuses other runs, owners, and names', async () => {
  const { assertOwnedAccountFixture } = await import('./safety.mjs');
  const row = { id: 'integration-run-1', user_id: 'owner-a', name: 'Integration account run-1' };
  assert.doesNotThrow(() => assertOwnedAccountFixture(row, 'integration-run-1', 'owner-a', 'run-1'));
  for (const bad of [
    [{ ...row, id: 'integration-other' }, 'integration-run-1', 'owner-a', 'run-1'],
    [{ ...row, user_id: 'owner-b' }, 'integration-run-1', 'owner-a', 'run-1'],
    [{ ...row, name: 'Personal account' }, 'integration-run-1', 'owner-a', 'run-1'],
    [row, 'integration-run-1', 'owner-a', 'run-2'],
    [null, 'integration-run-1', 'owner-a', 'run-1']
  ]) assert.throws(() => assertOwnedAccountFixture(...bad), /ownership mismatch/);
});

test('release recurring cleanup requires exact owner, run name and known ID', async () => {
  const { assertOwnedRecurringFixture } = await import('./safety.mjs');
  const row = { id: 'rule-a', user_id: 'owner-a', name: 'Release recurring run-a desktop' };
  assert.doesNotThrow(() => assertOwnedRecurringFixture(row, 'owner-a', row.name, 'run-a', 'rule-a'));
  assert.doesNotThrow(() => assertOwnedRecurringFixture(row, 'owner-a', row.name, 'run-a'));
  for (const [candidate, owner, name, run, id] of [
    [row, 'owner-b', row.name, 'run-a', 'rule-a'],
    [row, 'owner-a', row.name, 'run-b', 'rule-a'],
    [row, 'owner-a', row.name, 'run-a', 'rule-b'],
    [{ ...row, id: '' }, 'owner-a', row.name, 'run-a', null],
    [{ ...row, name: 'Personal rule' }, 'owner-a', 'Personal rule', 'run-a', null]
  ]) assert.throws(() => assertOwnedRecurringFixture(candidate, owner, name, run, id), /ownership mismatch/);
});

test('budget fixture cleanup requires exact owner, calendar year, marker and revision', async () => {
  const { assertOwnedBudgetFixture } = await import('./safety.mjs');
  const row = { user_id: 'owner-a', year: 2027, budget_data: { integrationRun: 'run-a' }, updated_at: '2027-01-01T00:00:00Z' };
  assert.doesNotThrow(() => assertOwnedBudgetFixture(row, 'owner-a', 2027, 'run-a'));
  for (const bad of [{ ...row, user_id: 'owner-b' }, { ...row, year: 2028 },
    { ...row, budget_data: { integrationRun: 'run-b' } }, { ...row, updated_at: null }, null]) {
    assert.throws(() => assertOwnedBudgetFixture(bad, 'owner-a', 2027, 'run-a'), /ownership mismatch/);
  }
});

test('cleanup continues independent verified steps but blocks dependent account deletion on failure', async () => {
  const { cleanupFixtureSteps } = await import('./safety.mjs');
  const calls = [];
  const steps = [
    { code: 'BUDGET_CLEANUP', run: async () => { calls.push('first'); throw Error('private failure'); } },
    { code: 'BUDGET_CLEANUP', run: async () => { calls.push('second'); } },
    { code: 'RULE_CLEANUP', run: async () => { calls.push('rule'); } }
  ];
  assert.deepEqual(await cleanupFixtureSteps(steps, async () => calls.push('account')),
    ['BUDGET_CLEANUP', 'ACCOUNT_CLEANUP_BLOCKED']);
  assert.deepEqual(calls, ['first', 'second', 'rule']);
  assert.deepEqual(await cleanupFixtureSteps(steps.slice(1), async () => calls.push('account')), []);
  assert.equal(calls.at(-1), 'account');
  assert.deepEqual(await cleanupFixtureSteps([], async () => { throw Error('private failure'); }), ['ACCOUNT_CLEANUP']);
  assert.deepEqual(await cleanupFixtureSteps([{ code: 'RULE_CLEANUP', run: async () => { throw Error('private'); } }], async () => assert.fail('blocked')),
    ['RULE_CLEANUP', 'ACCOUNT_CLEANUP_BLOCKED']);
});

test('release owner preflight is read-only, fail-closed and identifies each nonempty catalog', async () => {
  const { checkEmptyReleaseOwner, RELEASE_PREFLIGHT } = await import('./safety.mjs');
  const expected = [
    ['budget_ui_years', 'FIXTURE_YEARS_NOT_EMPTY'],
    ['budget_accounts', 'FIXTURE_ACCOUNTS_NOT_EMPTY'],
    ['budget_recurring_rules', 'FIXTURE_RULES_NOT_EMPTY'],
    ['budget_expense_categories', 'FIXTURE_CATEGORIES_NOT_EMPTY']
  ];
  assert.deepEqual(RELEASE_PREFLIGHT, expected);
  for (const [index, [blocked, code]] of expected.entries()) {
    const reads = [], failures = [];
    await assert.rejects(checkEmptyReleaseOwner(async table => {
      reads.push(table);
      return table === blocked ? [{ private: 'never report this' }] : [];
    }, value => failures.push(value)), /must be empty/);
    assert.deepEqual(reads, expected.slice(0, index + 1).map(([table]) => table));
    assert.deepEqual(failures, [code]);
  }
  const reads = [], failures = [];
  await checkEmptyReleaseOwner(async table => { reads.push(table); return []; }, code => failures.push(code));
  assert.deepEqual(reads, expected.map(([table]) => table));
  assert.deepEqual(failures, []);
});

test('release preflight refuses failed or malformed reads without leaking response details', async () => {
  const { checkEmptyReleaseOwner } = await import('./safety.mjs');
  for (const read of [async () => { throw Error('private secret'); }, async () => null, async () => ({ length: 0 })]) {
    const failures = [];
    await assert.rejects(checkEmptyReleaseOwner(read, code => failures.push(code)), error => !error.message.includes('private'));
    assert.deepEqual(failures, ['FIXTURE_PREFLIGHT_FAILED']);
  }
});

test('reserved year distinguishes occupied records from malformed or failed reads', async () => {
  const { checkEmptyFixtureRead } = await import('./safety.mjs');
  for (const [read, expected] of [
    [async () => [{ private: 'synthetic' }], 'FIXTURE_YEARS_NOT_EMPTY'],
    [async () => null, 'FIXTURE_PREFLIGHT_FAILED'],
    [async () => { throw Error('synthetic private'); }, 'FIXTURE_PREFLIGHT_FAILED']
  ]) {
    const codes = [];
    await assert.rejects(checkEmptyFixtureRead(read, 'FIXTURE_YEARS_NOT_EMPTY', code => codes.push(code)));
    assert.deepEqual(codes, [expected]);
  }
  await checkEmptyFixtureRead(async () => [], 'FIXTURE_YEARS_NOT_EMPTY', () => assert.fail('unexpected failure'));
});

test('release context records setup, body and cleanup failures without masking primary failure', async () => {
  const { withReleaseContext } = await import('./safety.mjs');
  for (const [createFails, bodyFails, closeFails, expected, message] of [
    [true, false, false, ['FIXTURE_SETUP_FAILED'], 'Release acceptance stage failed'],
    [false, true, false, ['RECURRING_PERSISTENCE_FAILED'], 'Release acceptance stage failed'],
    [false, false, true, ['FIXTURE_CLEANUP_FAILED'], 'Release browser context cleanup failed'],
    [false, true, true, ['RECURRING_PERSISTENCE_FAILED', 'FIXTURE_CLEANUP_FAILED'], 'Release acceptance stage failed'],
    [false, false, false, [], null]
  ]) {
    const codes = [], calls = [];
    let stage = 'FIXTURE_SETUP_FAILED';
    const run = () => withReleaseContext(async () => {
      calls.push('create');
      if (createFails) throw Error('private setup');
      return { close: async () => { calls.push('close'); if (closeFails) throw Error('private close'); } };
    }, async () => {
      calls.push('body');
      stage = 'RECURRING_PERSISTENCE_FAILED';
      if (bodyFails) throw Error('private body');
    }, () => stage, code => codes.push(code));
    if (message) await assert.rejects(run, { message });
    else await run();
    assert.deepEqual(codes, expected);
    assert.deepEqual(calls, createFails ? ['create'] : ['create', 'body', 'close']);
  }
});

test('release credentials are mandatory only for release scenarios and never fall back to A/B', async () => {
  const { credentialForRole } = await import('./safety.mjs');
  const env = { STAGING_PUBLISHABLE_KEY: 'sb_publishable_fixture',
    STAGING_TEST_A_EMAIL: 'a@example.invalid', STAGING_TEST_A_PASSWORD: 'a',
    STAGING_TEST_B_EMAIL: 'b@example.invalid', STAGING_TEST_B_PASSWORD: 'b',
    STAGING_TEST_C_EMAIL: 'c@example.invalid', STAGING_TEST_C_PASSWORD: 'c' };
  assert.equal(requiredSettings(env).STAGING_TEST_C_EMAIL, undefined);
  for (const missing of ['STAGING_TEST_C_EMAIL', 'STAGING_TEST_C_PASSWORD']) {
    assert.throws(() => requiredSettings({ ...env, [missing]: '' }, true), /Missing/);
  }
  assert.deepEqual(credentialForRole(requiredSettings(env, true), 'C'), { email: 'c@example.invalid', password: 'c' });
  assert.throws(() => credentialForRole(requiredSettings(env), 'C'), /Missing/);
  assert.throws(() => credentialForRole(env, 'D'), /Unknown/);
});

test('all nine scenarios select explicit fixture roles and unknown scenarios fail closed', async () => {
  const { fixtureRoles } = await import('./safety.mjs');
  const { readFileSync } = await import('node:fs');
  const spec = readFileSync(new URL('./authenticated.spec.js', import.meta.url), 'utf8');
  const titles = [...spec.matchAll(/\btest\('([^']+)', async/g)].map(match => match[1]);
  const dynamic = spec.match(/for \(const view of \['desktop', 'mobile'\]\) \{\s*test\(view \+ '([^']+)'/);
  assert.ok(dynamic);
  titles.push(...['desktop', 'mobile'].map(view => view + dynamic[1]));
  assert.equal(titles.length, 9);
  for (const title of titles) {
    const expected = title.includes('credentialed recurring dates') ? ['C'] :
      title.startsWith('authenticated cloud save') ? ['A'] : ['A', 'B'];
    assert.deepEqual(fixtureRoles(title), expected);
  }
  assert.throws(() => fixtureRoles('unknown'), /Unknown/);
});

test('actual authenticated owner IDs must be distinct across A, B and C', async () => {
  const { assertDistinctFixtureOwners } = await import('./safety.mjs');
  const sessions = (...ids) => new Map(ids.map((id, i) => [['A','B','C'][i], { user: { id } }]));
  assert.doesNotThrow(() => assertDistinctFixtureOwners(sessions('a','b','c')));
  for (const ids of [['a','a','c'], ['a','b','a'], ['a','b','b'], ['a','b',''], []]) {
    assert.throws(() => assertDistinctFixtureOwners(sessions(...ids)), /distinct/);
  }
});

test('cleanup requires selected session, completed preflight and attempted writes', async () => {
  const { mayCleanupFixture } = await import('./safety.mjs');
  const a = {user:{id:'a'}}, c = {user:{id:'c'}};
  assert.equal(mayCleanupFixture(c,[c],new Set(['c']),new Set(['c'])),true);
  assert.equal(mayCleanupFixture(a,[c],new Set(['a','c']),new Set(['a','c'])),false);
  assert.equal(mayCleanupFixture(c,[c],new Set(),new Set(['c'])),false);
  assert.equal(mayCleanupFixture(c,[c],new Set(['c']),new Set()),false);
  assert.equal(mayCleanupFixture({...c},[c],new Set(['c']),new Set(['c'])),false);
});
