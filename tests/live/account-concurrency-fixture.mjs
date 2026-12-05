import { randomUUID } from 'node:crypto';
import { requiredSettings, credentialForRole, checkEmptyReleaseOwner,
  logoutAccepted, verifiedCleanupSession } from './safety.mjs';

const select = 'id,user_id,name,included,updated_at';
const eq = (key, value) => '&' + key + '=eq.' + encodeURIComponent(value);
const ownerPath = (table, owner) => '/rest/v1/' + table + '?select=user_id' + eq('user_id', owner);

// Isolated account-only fixtures. Do not use the release budget/rule cleanup path:
// renamed account fixtures have a different ownership contract.
export function createAccountConcurrencyFixture({ url, env, transport, recordFailure }) {
  const settings = requiredSettings(env);
  const run = randomUUID();
  const sessions = [];
  const fixtures = new Map();
  let owner, peer, witness, ready = false, started = false, closed = false;

  async function request(path, session, method = 'GET', body) {
    const response = await transport(url + path, {
      method,
      headers: { apikey: settings.STAGING_PUBLISHABLE_KEY,
        Authorization: 'Bearer ' + session.access_token,
        'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    });
    let data = null;
    try { data = JSON.parse(await response.text()); } catch {}
    return { ok: response.ok, status: response.status, data };
  }

  async function api(path, session, method, body) {
    const result = await request(path, session, method, body);
    if (!result.ok || !Array.isArray(result.data)) throw new Error('Account fixture API failed');
    return result.data;
  }

  async function signIn(role) {
    const result = await transport(url + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: settings.STAGING_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(credentialForRole(settings, role)),
      signal: AbortSignal.timeout(20000)
    });
    if (!result.ok) throw new Error('Account fixture authentication failed');
    const session = await result.json();
    if (session?.access_token) sessions.push(session);
    if (!session?.user?.id || !session.access_token || !session.refresh_token) {
      throw new Error('Invalid account fixture session');
    }
    return session;
  }

  async function empty(session) {
    await checkEmptyReleaseOwner(table => api(ownerPath(table, session.user.id), session), recordFailure);
  }

  async function start() {
    if (started || closed) throw new Error('Account fixture already started or closed');
    started = true;
    try {
      owner = await signIn('A');
      peer = await signIn('A');
      witness = await signIn('B');
      if (owner.user.id !== peer.user.id || owner.user.id === witness.user.id ||
          new Set(sessions.map(s => s.access_token)).size !== 3 ||
          new Set(sessions.map(s => s.refresh_token)).size !== 3) {
        throw new Error('Account fixture session identity mismatch');
      }
    } catch {
      recordFailure('FIXTURE_AUTH_FAILED');
      throw new Error('Account fixture authentication failed');
    }
    await empty(owner);
    await empty(witness);
    ready = true;
    return { owner, peer, witness };
  }

  function path(id) {
    return '/rest/v1/budget_accounts?select=' + select + eq('user_id', owner.user.id) + eq('id', id);
  }

  function verify(row, fixture) {
    if (!row || row.user_id !== owner.user.id || row.id !== fixture.id ||
        !fixture.names.includes(row.name) || typeof row.updated_at !== 'string' || !row.updated_at ||
        typeof row.included !== 'boolean') {
      throw new Error('Account fixture identity or revision mismatch');
    }
  }

  async function seed() {
    if (!ready || closed) throw new Error('Account fixture setup not authorized');
    const id = 'integration-' + run + '-' + randomUUID();
    const names = Object.freeze(['Concurrency ' + id, 'Renamed ' + id, 'Retried ' + id]);
    const fixture = Object.freeze({ id, names });
    // Track before POST: a failed response can conceal a committed insert.
    fixtures.set(id, fixture);
    try {
      const rows = await api('/rest/v1/budget_accounts?select=' + select, owner, 'POST',
        { id, user_id: owner.user.id, name: names[0], included: true });
      if (rows.length !== 1) throw new Error('Unexpected fixture insert result');
      verify(rows[0], fixture);
      if (rows[0].name !== names[0] || rows[0].included !== true) throw new Error('Unexpected fixture values');
      return fixture;
    } catch {
      recordFailure('FIXTURE_SETUP_FAILED');
      throw new Error('Account fixture creation failed');
    }
  }

  async function close() {
    if (closed) return;
    closed = true;
    let failed = false;
    try {
      if (ready) {
        const cleanup = await verifiedCleanupSession(owner, () => signIn('A'));
        // Account-only fixtures must never acquire dependent records. Do not delete
        // unrelated budgets, rules or categories to force account removal.
        await checkEmptyReleaseOwner(table => table === 'budget_accounts' ? Promise.resolve([]) :
          api(ownerPath(table, cleanup.user.id), cleanup), recordFailure);
        for (const fixture of fixtures.values()) {
          try {
            const rows = await api(path(fixture.id), cleanup);
            if (rows.length > 1) throw new Error('Duplicate account fixture');
            if (rows.length === 1) {
              verify(rows[0], fixture);
              const deleted = await api(path(fixture.id) + eq('name', rows[0].name) +
                eq('updated_at', rows[0].updated_at), cleanup, 'DELETE');
              if (deleted.length !== 1) throw new Error('Account fixture deletion conflict');
              verify(deleted[0], fixture);
              if (deleted[0].updated_at !== rows[0].updated_at) throw new Error('Account fixture deletion revision mismatch');
            }
            if ((await api(path(fixture.id), cleanup)).length !== 0) throw new Error('Account fixture remains');
          } catch { failed = true; }
        }
        await empty(cleanup);
        await empty(witness);
      }
    } catch { failed = true; }
    finally {
      // Revoke each distinct session, not each owner, including partially acquired sessions.
      const tokens = new Set();
      for (const session of sessions) {
        if (tokens.has(session.access_token)) continue;
        tokens.add(session.access_token);
        try {
          const result = await request('/auth/v1/logout?scope=local', session, 'POST');
          if (!logoutAccepted(result.status, result.data)) failed = true;
        } catch { failed = true; }
      }
    }
    if (failed) {
      recordFailure('FIXTURE_CLEANUP_FAILED');
      throw new Error('Account fixture cleanup failed');
    }
  }

  return { start, seed, close };
}

// Each session gets its own storage partition. Always close every acquired context.
export async function withAccountConcurrencyContexts(browser, sessions, open, execute, recordFailure) {
  const contexts = [];
  let failed = false;
  try {
    const pages = [];
    for (const session of [sessions.owner, sessions.peer, sessions.witness]) {
      const context = await browser.newContext({ locale: 'en-US', trace: 'off' });
      contexts.push(context);
      pages.push(await open(context, session));
    }
    await execute(pages);
  } catch {
    failed = true;
    recordFailure('FIXTURE_SETUP_FAILED');
  } finally {
    for (const context of contexts.reverse()) {
      try { await context.close(); }
      catch { failed = true; recordFailure('FIXTURE_CLEANUP_FAILED'); }
    }
  }
  if (failed) throw new Error('Account concurrency context failed');
}
