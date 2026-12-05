import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountConcurrencyFixture, withAccountConcurrencyContexts } from './account-concurrency-fixture.mjs';
import { RELEASE_PREFLIGHT } from './safety.mjs';

const jwt = (owner, id, version = 1) => 'synthetic.' +
  Buffer.from(JSON.stringify({ sub: owner, session_id: id, version })).toString('base64url') + '.synthetic';
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

function setup(options = {}) {
  const env = { STAGING_PUBLISHABLE_KEY: 'sb_publishable_synthetic',
    STAGING_TEST_A_EMAIL: 'a@example.invalid', STAGING_TEST_A_PASSWORD: 'a',
    STAGING_TEST_B_EMAIL: 'b@example.invalid', STAGING_TEST_B_PASSWORD: 'b' };
  const db = Object.fromEntries(RELEASE_PREFLIGHT.map(([table]) => [table, []]));
  const active = new Map(), calls = [], codes = [];
  let sequence = 0;
  const reply = (value, status = 200) => new Response(JSON.stringify(value), { status });
  const transport = async (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://synthetic.invalid');
    assert.equal(init.redirect, 'error');
    if (url.pathname === '/auth/v1/token') {
      const role = JSON.parse(init.body).email[0];
      const n = ++sequence;
      if (options.authGate && n === 1) await options.authGate.promise;
      if (options.authFailure === n) return reply({}, 401);
      const owner = options.duplicate && role === 'b' ? 'a' :
        options.cleanupMismatch && n === 4 ? 'b' : role;
      const id = options.duplicateSession && n === 2 ? 'session-1' : 'session-' + n;
      const token = options.duplicateToken && n === 2 ? jwt(owner, 'session-1', 1) : jwt(owner, id, n);
      active.set(token, owner);
      calls.push(['auth', owner, token]);
      return reply({ user: { id: owner }, access_token: token, refresh_token: 'refresh-' + (options.duplicateRefresh && n === 2 ? 1 : n) });
    }
    const token = init.headers.Authorization.slice(7);
    assert.ok(active.has(token));
    const owner = active.get(token);
    if (url.pathname === '/auth/v1/logout') {
      assert.equal(url.searchParams.get('scope'), 'local');
      if (options.logoutFailure) return reply({}, 500);
      calls.push(['logout', token]);
      active.delete(token);
      return reply({});
    }
    const table = url.pathname.split('/').at(-1);
    assert.ok(Object.hasOwn(db, table));
    const filters = [...url.searchParams].filter(([key]) => key !== 'select');
    const matches = row => row.user_id === owner && filters.every(([key, value]) => value === 'eq.' + row[key]);
    calls.push([init.method, table, owner]);
    if (init.method === 'GET') return options.malformed ? reply(null) : reply(db[table].filter(matches));
    assert.equal(owner, 'a', 'witness must never write');
    if (init.method === 'POST') {
      if (options.unresolvedInsert) {
        options.unresolvedInsert.promise.then(() => db.budget_accounts.push(JSON.parse(init.body)));
        throw new Error('synthetic disconnected insert');
      }
      if (options.insertGate) await options.insertGate.promise;
      const row = { ...JSON.parse(init.body), updated_at: 'revision-1' };
      assert.equal(row.user_id, owner);
      db[table].push(row);
      if (options.lostInsert) return reply({}, 500);
      return reply([row], 201);
    }
    assert.equal(init.method, 'DELETE');
    assert.equal(table, 'budget_accounts');
    for (const key of ['id', 'user_id', 'name', 'updated_at']) assert.ok(url.searchParams.has(key));
    if (options.race) db[table].forEach(row => { row.updated_at = 'new-revision'; });
    const deleted = db[table].filter(matches);
    db[table] = db[table].filter(row => !matches(row));
    return reply(deleted);
  };
  const fixture = createAccountConcurrencyFixture({ url: 'https://synthetic.invalid', synthetic: true, env, transport,
    recordFailure: code => codes.push(code) });
  return { fixture, db, active, calls, codes, env, transport };
}
const writes = s => s.calls.filter(([method]) => ['POST', 'DELETE'].includes(method));

test('independent same-owner sessions and distinct witness; multiple renamed fixtures clean up exactly', async () => {
  const s = setup();
  const sessions = await s.fixture.start();
  assert.equal(sessions.owner.user.id, sessions.peer.user.id);
  assert.notEqual(sessions.owner.access_token, sessions.peer.access_token);
  assert.notEqual(sessions.witness.user.id, sessions.owner.user.id);
  const a = await s.fixture.seed(), b = await s.fixture.seed();
  assert.notEqual(a.id, b.id);
  s.db.budget_accounts[0].name = a.names[1];
  s.db.budget_accounts[0].updated_at = 'revision-2';
  s.db.budget_accounts[0].included = false;
  await s.fixture.close();
  assert.deepEqual(s.db.budget_accounts, []);
  assert.equal(s.active.size, 0);
  assert.deepEqual(s.codes, []);
  assert.equal(writes(s).length, 4);
});

test('occupied baseline for either owner and any table refuses all writes', async () => {
  for (const [table, code] of RELEASE_PREFLIGHT) {
    for (const owner of ['a', 'b']) {
      const s = setup();
      s.db[table].push({ user_id: owner, id: 'unrelated' });
      await assert.rejects(s.fixture.start(), /must be empty/);
      await assert.rejects(s.fixture.seed(), /not authorized/);
      await s.fixture.close();
      assert.deepEqual(writes(s), []);
      assert.equal(s.db[table].length, 1);
      assert.deepEqual(s.codes, [code]);
      assert.equal(s.active.size, 0);
    }
  }
});

test('duplicate owner identity refuses preflight and revokes sessions', async () => {
  const s = setup({ duplicate: true });
  await assert.rejects(s.fixture.start(), /authentication failed/);
  await s.fixture.close();
  assert.deepEqual(s.calls.filter(c => !['auth', 'logout'].includes(c[0])), []);
  assert.equal(s.active.size, 0);
});

test('lost insert response still permits exact tracked cleanup', async () => {
  const s = setup({ lostInsert: true });
  await s.fixture.start();
  await assert.rejects(s.fixture.seed(), /creation failed/);
  await s.fixture.close();
  assert.equal(s.db.budget_accounts.length, 0);
  assert.equal(s.active.size, 0);
  assert.deepEqual(s.codes, ['FIXTURE_SETUP_FAILED']);
});

test('cleanup refuses unexpected name, missing revision, wrong cleanup identity and revision race', async () => {
  for (const mode of ['name', 'revision', 'identity', 'race', 'dependent']) {
    const s = setup({ cleanupMismatch: mode === 'identity', race: mode === 'race' });
    await s.fixture.start();
    await s.fixture.seed();
    if (mode === 'name') s.db.budget_accounts[0].name = 'unrelated';
    if (mode === 'revision') delete s.db.budget_accounts[0].updated_at;
    if (mode === 'dependent') s.db.budget_ui_years.push({ user_id: 'a', year: 2030 });
    await assert.rejects(s.fixture.close(), /cleanup failed/);
    assert.equal(s.db.budget_accounts.length, 1);
    assert.equal(s.active.size, 0);
    assert.equal(s.codes.at(-1), 'FIXTURE_CLEANUP_FAILED');
    assert.equal(writes(s).filter(c => c[0] === 'DELETE').length, mode === 'race' ? 1 : 0);
  }
});

test('independent contexts close on success, partial setup and body failure', async () => {
  for (const mode of ['success', 'open', 'body', 'close']) {
    const closed = [], opened = [], codes = [], contextOptions = [];
    let count = 0;
    const browser = { newContext: async options => {
      contextOptions.push(options);
      const id = ++count;
      return { id, close: async () => { closed.push(id); if (mode === 'close' && id === 2) throw Error('private'); } };
    } };
    const run = () => withAccountConcurrencyContexts(browser, { owner: 'a1', peer: 'a2', witness: 'b' },
      async (context, session) => {
        opened.push([context.id, session]);
        if (mode === 'open' && context.id === 2) throw Error('private');
        return context.id;
      }, async pages => {
        assert.deepEqual(pages, [1,2,3]);
        if (mode === 'body') throw Error('private');
      }, code => codes.push(code), mode === 'success' ? 'mobile' : 'desktop');
    if (mode === 'success') await run(); else await assert.rejects(run, /context failed/);
    assert.deepEqual(closed, mode === 'open' ? [2,1] : [3,2,1]);
    assert.deepEqual(opened, mode === 'open' ? [[1,'a1'],[2,'a2']] : [[1,'a1'],[2,'a2'],[3,'b']]);
    assert.deepEqual(codes, mode === 'success' ? [] : [mode === 'close' ? 'FIXTURE_CLEANUP_FAILED' :
      mode === 'body' ? 'ACCOUNT_CONCURRENCY_FAILED' : 'FIXTURE_SETUP_FAILED']);
    for (const options of contextOptions) {
      assert.equal(options.isMobile, mode === 'success');
      assert.equal(options.hasTouch, mode === 'success');
      assert.equal(options.viewport.width, mode === 'success' ? 390 : 1280);
      assert.equal(options.baseURL, 'http://127.0.0.1:4174');
      assert.equal(options.recordVideo, undefined);
      assert.equal(options.recordHar, undefined);
    }
  }
});

test('close drains pending authentication and inserts and rejects new setup', async () => {
  const authGate = deferred();
  const a = setup({ authGate });
  const start = a.fixture.start();
  const close = a.fixture.close();
  assert.equal(a.fixture.close(), close);
  await assert.rejects(a.fixture.start(), /already started/);
  authGate.resolve();
  await start;
  await close;
  assert.equal(a.active.size, 0);
  const insertGate = deferred();
  const b = setup({ insertGate });
  await b.fixture.start();
  const seed = b.fixture.seed();
  const closing = b.fixture.close();
  await assert.rejects(b.fixture.seed(), /not authorized/);
  insertGate.resolve();
  await seed;
  await closing;
  assert.equal(b.active.size, 0);
  assert.deepEqual(b.db.budget_accounts, []);
});

test('fixture rejects other destinations before transport and requires explicit synthetic transport', () => {
  const s = setup();
  for (const url of ['https://production.invalid', 'https://phiscfwfuzeptetimdbo.supabase.co/', 'https://synthetic.invalid']) {
    assert.throws(() => createAccountConcurrencyFixture({ url, env: s.env, transport: s.transport, recordFailure() {} }), /destination/);
  }
  assert.throws(() => createAccountConcurrencyFixture({ url: 'https://synthetic.invalid', synthetic: true, env: s.env, recordFailure() {} }), /destination/);
  assert.deepEqual(s.calls, []);
});

test('partial authentication revokes acquired tokens without writes', async () => {
  const s = setup({ authFailure: 2 });
  await assert.rejects(s.fixture.start());
  await assert.rejects(s.fixture.seed(), /not authorized/);
  const acquired = [...s.active.keys()];
  assert.equal(acquired.length, 1);
  await s.fixture.close();
  assert.equal(s.active.size, 0);
  assert.deepEqual(writes(s), []);
  assert.deepEqual(s.codes, ['FIXTURE_AUTH_FAILED']);
  assert.deepEqual(s.calls.filter(c => c[0] === 'logout').map(c => c[1]), acquired);
});

test('duplicate session identity revokes both distinct acquired tokens', async () => {
  const s = setup({ duplicateSession: true });
  await assert.rejects(s.fixture.start());
  await assert.rejects(s.fixture.seed(), /not authorized/);
  const acquired = [...s.active.keys()];
  assert.equal(acquired.length, 2);
  await s.fixture.close();
  assert.equal(s.active.size, 0);
  assert.deepEqual(writes(s), []);
  assert.deepEqual(s.codes, ['FIXTURE_AUTH_FAILED']);
  assert.deepEqual(s.calls.filter(c => c[0] === 'logout').map(c => c[1]), acquired);
});

test('duplicate access token is revoked exactly once', async () => {
  const s = setup({ duplicateToken: true });
  await assert.rejects(s.fixture.start());
  await assert.rejects(s.fixture.seed(), /not authorized/);
  const acquired = [...s.active.keys()];
  assert.equal(acquired.length, 1);
  await s.fixture.close();
  assert.equal(s.active.size, 0);
  assert.deepEqual(writes(s), []);
  assert.deepEqual(s.codes, ['FIXTURE_AUTH_FAILED']);
  assert.deepEqual(s.calls.filter(c => c[0] === 'logout').map(c => c[1]), acquired);
});

test('duplicate refresh token rejects setup and revokes all access tokens', async () => {
  const s = setup({ duplicateRefresh: true });
  await assert.rejects(s.fixture.start());
  await assert.rejects(s.fixture.seed(), /not authorized/);
  const acquired = [...s.active.keys()];
  assert.equal(acquired.length, 3);
  await s.fixture.close();
  assert.equal(s.active.size, 0);
  assert.deepEqual(writes(s), []);
  assert.deepEqual(s.codes, ['FIXTURE_AUTH_FAILED']);
  assert.deepEqual(s.calls.filter(c => c[0] === 'logout').map(c => c[1]), acquired);
});

test('malformed preflight rejects setup and revokes all acquired tokens', async () => {
  const s = setup({ malformed: true });
  await assert.rejects(s.fixture.start());
  await assert.rejects(s.fixture.seed(), /not authorized/);
  const acquired = [...s.active.keys()];
  assert.equal(acquired.length, 3);
  await s.fixture.close();
  assert.equal(s.active.size, 0);
  assert.deepEqual(writes(s), []);
  assert.deepEqual(s.codes, ['FIXTURE_PREFLIGHT_FAILED']);
  assert.deepEqual(s.calls.filter(c => c[0] === 'logout').map(c => c[1]), acquired);
});

test('refreshed session is revoked using latest token and identity substitution is rejected', async () => {
  const s = setup();
  const { owner, peer } = await s.fixture.start();
  assert.throws(() => s.fixture.observeSession(owner, peer), /identity mismatch/);
  const current = { ...owner, access_token: jwt('a', 'session-1', 99), refresh_token: 'rotated' };
  s.active.delete(owner.access_token);
  s.active.set(current.access_token, 'a');
  s.fixture.observeSession(owner, current);
  await s.fixture.close();
  assert.equal(s.active.size, 0);
  const revoked = s.calls.filter(c => c[0] === 'logout').map(c => c[1]);
  assert.ok(revoked.includes(current.access_token));
  assert.ok(!revoked.includes(owner.access_token));
});

test('logout failure is reported and repeated close retains failure', async () => {
  const s = setup({ logoutFailure: true });
  await s.fixture.start();
  await s.fixture.seed();
  await assert.rejects(s.fixture.close(), /cleanup failed/);
  await assert.rejects(s.fixture.close(), /cleanup failed/);
  assert.equal(s.db.budget_accounts.length, 0);
  assert.equal(s.codes.at(-1), 'FIXTURE_CLEANUP_FAILED');
});

test('uncertain external mutation preserves run-owned rows and revokes all acquired sessions',async()=>{
  const s=setup();
  await s.fixture.start();
  const item=await s.fixture.seed();
  s.fixture.preserveForRecovery();
  await assert.rejects(s.fixture.close(),/cleanup failed/);
  assert.equal(s.db.budget_accounts.length,1);
  assert.equal(s.db.budget_accounts[0].id,item.id);
  assert.equal(s.active.size,0);
  assert.equal(s.codes.at(-1),'FIXTURE_CLEANUP_FAILED');
});

test('unresolved fixture insert suppresses cleanup even before a late commit and revokes sessions',async()=>{
  const late=deferred(), s=setup({unresolvedInsert:late});
  await s.fixture.start();
  await assert.rejects(s.fixture.seed(),/creation failed/);
  await assert.rejects(s.fixture.close(),/cleanup failed/);
  assert.equal(s.active.size,0);
  assert.equal(s.db.budget_accounts.length,0);
  late.resolve(); await late.promise;
  assert.equal(s.db.budget_accounts.length,1);
  assert.equal(s.codes.at(-1),'FIXTURE_CLEANUP_FAILED');
});
