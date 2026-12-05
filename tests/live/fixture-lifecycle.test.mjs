import test from 'node:test';
import assert from 'node:assert/strict';
import { createFixtureLifecycle } from './fixture-lifecycle.mjs';
import { RELEASE_PREFLIGHT } from './safety.mjs';

const YEAR = 2030;
const RUN = 'synthetic-run';
const TITLE = 'desktop credentialed recurring dates and January planning survive reload';
const NAME = 'Release recurring ' + RUN + ' desktop';
const tables = RELEASE_PREFLIGHT.map(([table]) => table);

function setup(options = {}) {
  const env = { STAGING_PUBLISHABLE_KEY: 'sb_publishable_synthetic' };
  for (const role of ['A','B','C']) {
    env['STAGING_TEST_' + role + '_EMAIL'] = role + '@example.invalid';
    env['STAGING_TEST_' + role + '_PASSWORD'] = 'synthetic-' + role;
  }
  const db = Object.fromEntries(tables.map(table => [table, []]));
  const calls = [], codes = [], sessions = new Map(), active = new Set();
  const counts = { A: 0, B: 0, C: 0 };
  let witness;
  const reply = (value, status = 200) => new Response(JSON.stringify(value), { status });
  const transport = async (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://synthetic.invalid');
    assert.equal(init.headers.apikey, env.STAGING_PUBLISHABLE_KEY);
    if (url.pathname === '/auth/v1/token') {
      const credentials = JSON.parse(init.body);
      const role = credentials.email[0];
      assert.equal(credentials.email, env['STAGING_TEST_' + role + '_EMAIL']);
      assert.equal(credentials.password, env['STAGING_TEST_' + role + '_PASSWORD']);
      const n = ++counts[role];
      calls.push(['auth', role, n]);
      if (options.authFailure === role && n === 1) return reply({}, 401);
      const owner = role === 'C' && n === 1 && options.duplicate ? 'A' :
        role === 'C' && n === 2 && options.cleanupMismatch ? 'B' : role;
      const token = role + '-' + n;
      const session = { user: { id: owner }, access_token: token, refresh_token: 'refresh-' + token };
      sessions.set(token, { role, owner });
      active.add(token);
      if (role === 'A') witness = session;
      return reply(session);
    }
    const token = init.headers.Authorization?.slice(7);
    const session = sessions.get(token);
    assert.ok(session && active.has(token), 'request must use active synthetic session');
    if (url.pathname === '/auth/v1/logout') {
      assert.equal(url.searchParams.get('scope'), 'local');
      calls.push(['logout', token]);
      active.delete(token);
      return reply({});
    }
    const table = url.pathname.split('/').at(-1);
    assert.ok(tables.includes(table));
    assert.equal(session.role, 'C', 'witness must never reach fixture API');
    assert.equal(session.owner, 'C');
    const method = init.method;
    calls.push([method, table, token, url.searchParams.get('select')]);
    const filters = [...url.searchParams].filter(([key]) => key !== 'select');
    const matches = row => filters.every(([key, value]) => {
      const field = key === 'budget_data->>integrationRun' ? row.budget_data?.integrationRun : row[key];
      return value === 'eq.' + String(field);
    });
    if (method === 'GET') {
      if (token === 'C-2' && url.searchParams.get('select') === 'user_id' &&
          table === 'budget_expense_categories') {
        if (options.finalRead === 'failed') return reply({}, 500);
        if (options.finalRead === 'malformed') return reply(null);
      }
      return reply(db[table].filter(matches));
    }
    if (method === 'POST') {
      const row = JSON.parse(init.body);
      assert.equal(token, 'C-1');
      assert.equal(row.user_id, 'C');
      if (options.partialSeed && table === 'budget_ui_years' && row.year === YEAR + 1) return reply({}, 500);
      row.updated_at ??= 'synthetic-revision';
      db[table].push(row);
      return reply([row], 201);
    }
    assert.equal(method, 'DELETE');
    assert.equal(token, 'C-2');
    assert.equal(url.searchParams.get('user_id'), 'eq.C');
    const deleted = db[table].filter(matches);
    assert.equal(deleted.length, 1, 'cleanup must select exactly one fixture');
    if (table === 'budget_ui_years') {
      assert.equal(url.searchParams.get('budget_data->>integrationRun'), 'eq.' + RUN);
      assert.ok(url.searchParams.has('updated_at'));
    }
    if (table === 'budget_accounts') {
      assert.equal(url.searchParams.get('name'), 'eq.Integration account ' + RUN);
      assert.ok(url.searchParams.has('updated_at'));
      assert.equal(db.budget_ui_years.length, 0);
      assert.equal(db.budget_recurring_rules.length, 0);
    }
    db[table] = db[table].filter(row => !matches(row));
    return reply(deleted);
  };
  const lifecycle = createFixtureLifecycle({ url: 'https://synthetic.invalid', year: YEAR,
    run: RUN, env, transport, recordFailure: code => codes.push(code) });
  return { lifecycle, db, calls, codes, active, get witness() { return witness; } };
}
const writes = state => state.calls.filter(([method]) => ['POST','DELETE'].includes(method));
const finalReads = state => state.calls.filter(([method, , token, select]) =>
  method === 'GET' && token === 'C-2' && select === 'user_id').map(([,table]) => table);
async function seed(state) {
  const scope = await state.lifecycle.seedReleaseYears(state.lifecycle.releaseOwner, YEAR, YEAR + 1, NAME);
  state.db.budget_recurring_rules.push({ id: 'rule-id', user_id: 'C', name: NAME });
  scope.id = 'rule-id';
}

test('shared lifecycle isolates release writes, verifies cleanup credentials and revokes every session', async () => {
  const s = setup();
  await s.lifecycle.beforeEach(TITLE);
  assert.deepEqual(s.lifecycle.accounts.map(a => a.user.id), ['C']);
  await assert.rejects(s.lifecycle.seed(s.witness, 'not eligible'), /not authorized/);
  await assert.rejects(s.lifecycle.seedReleaseYears(s.witness, YEAR, YEAR + 1, NAME), /not authorized/);
  assert.deepEqual(writes(s), []);
  await seed(s);
  await s.lifecycle.afterEach();
  assert.deepEqual(s.calls.filter(c => c[0] === 'auth'), [['auth','A',1],['auth','B',1],['auth','C',1],['auth','C',2]]);
  assert.deepEqual(writes(s).map(c => c.slice(0,3)), [
    ['POST','budget_accounts','C-1'],['POST','budget_ui_years','C-1'],['POST','budget_ui_years','C-1'],
    ['DELETE','budget_ui_years','C-2'],['DELETE','budget_ui_years','C-2'],
    ['DELETE','budget_recurring_rules','C-2'],['DELETE','budget_accounts','C-2']
  ]);
  assert.deepEqual(finalReads(s), tables);
  assert.ok(tables.every(table => s.db[table].length === 0));
  assert.equal(s.active.size, 0);
  assert.deepEqual(s.codes, []);
});

test('shared lifecycle rejects duplicate identity and partial authentication without fixture access', async () => {
  for (const options of [{ duplicate: true }, { authFailure: 'C' }]) {
    const s = setup(options);
    await assert.rejects(s.lifecycle.beforeEach(TITLE), /authentication failed/);
    await s.lifecycle.afterEach();
    assert.deepEqual(s.codes, ['FIXTURE_AUTH_FAILED']);
    assert.ok(s.calls.every(c => ['auth','logout'].includes(c[0])));
    assert.equal(s.active.size, 0);
  }
});

test('shared lifecycle refuses occupied release preflight without deleting existing rows', async () => {
  const s = setup();
  s.db.budget_accounts.push({ id: 'unrelated', user_id: 'C' });
  await s.lifecycle.beforeEach(TITLE);
  await assert.rejects(s.lifecycle.seedReleaseYears(s.lifecycle.releaseOwner, YEAR, YEAR + 1, NAME), /must be empty/);
  await s.lifecycle.afterEach();
  assert.deepEqual(writes(s), []);
  assert.equal(s.db.budget_accounts.length, 1);
  assert.deepEqual(s.codes, ['FIXTURE_ACCOUNTS_NOT_EMPTY']);
  assert.equal(s.active.size, 0);
});

test('shared lifecycle cleans partial release setup and verifies final baseline', async () => {
  const s = setup({ partialSeed: true });
  await s.lifecycle.beforeEach(TITLE);
  await assert.rejects(s.lifecycle.seedReleaseYears(s.lifecycle.releaseOwner, YEAR, YEAR + 1, NAME), /creation failed/);
  await s.lifecycle.afterEach();
  assert.deepEqual(finalReads(s), tables);
  assert.ok(tables.every(table => s.db[table].length === 0));
  assert.deepEqual(s.codes, ['FIXTURE_SETUP_FAILED']);
  assert.equal(s.active.size, 0);
});

test('shared lifecycle rejects residual rows and failed or malformed final reads, revoking sessions', async () => {
  for (const mode of ['occupied','failed','malformed']) {
    const s = setup({ finalRead: mode });
    await s.lifecycle.beforeEach(TITLE);
    await seed(s);
    if (mode === 'occupied') s.db.budget_expense_categories.push({ id: 'unrelated', user_id: 'C' });
    await assert.rejects(s.lifecycle.afterEach(), /cleanup failed/);
    assert.deepEqual(finalReads(s), tables);
    assert.deepEqual(s.codes, [mode === 'occupied' ? 'FIXTURE_CATEGORIES_NOT_EMPTY' : 'FIXTURE_PREFLIGHT_FAILED', 'FIXTURE_CLEANUP_FAILED']);
    assert.equal(s.db.budget_expense_categories.length, mode === 'occupied' ? 1 : 0);
    assert.equal(s.active.size, 0);
  }
});

test('shared lifecycle refuses deletion with mismatched cleanup identity and revokes that session', async () => {
  const s = setup({ cleanupMismatch: true });
  await s.lifecycle.beforeEach(TITLE);
  await seed(s);
  await assert.rejects(s.lifecycle.afterEach(), /cleanup failed/);
  assert.equal(writes(s).filter(c => c[0] === 'DELETE').length, 0);
  assert.equal(s.db.budget_ui_years.length, 2);
  assert.ok(s.calls.some(c => c[0] === 'logout' && c[1] === 'C-2'));
  assert.equal(s.active.size, 0);
  assert.deepEqual(s.codes, ['FIXTURE_CLEANUP_FAILED']);
});
