import { randomUUID } from 'node:crypto';
import { requiredSettings, credentialForRole, checkEmptyReleaseOwner,
  logoutAccepted, verifiedCleanupSession } from './safety.mjs';

export const STAGING_ORIGIN = 'https://phiscfwfuzeptetimdbo.supabase.co';

// Claims correlate sessions returned by the trusted auth endpoint; this is not JWT signature verification.
function sessionIdentity(session) {
  try {
    const parts = session.access_token.split('.');
    if (parts.length !== 3) throw Error();
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (claims.sub !== session.user.id || typeof claims.session_id !== 'string' || !claims.session_id) throw Error();
    return claims.session_id;
  } catch { throw new Error('Invalid account fixture session identity'); }
}

const select = 'id,user_id,name,included,updated_at';
const eq = (key, value) => '&' + key + '=eq.' + encodeURIComponent(value);
const ownerPath = (table, owner) => '/rest/v1/' + table + '?select=user_id' + eq('user_id', owner);

// Isolated account-only fixtures. Do not use the release budget/rule cleanup path:
// renamed account fixtures have a different ownership contract.
export function createAccountConcurrencyFixture({ url = STAGING_ORIGIN, env, transport = globalThis.fetch, synthetic = false, recordFailure }) {
  if (synthetic ? url !== 'https://synthetic.invalid' || transport === globalThis.fetch :
      url !== STAGING_ORIGIN) throw new Error('Unapproved account fixture destination');
  const settings = requiredSettings(env);
  const run = randomUUID();
  const sessions = [];
  const fixtures = new Map();
  let owner, peer, witness, ready = false, started = false, closed = false;
  let closing, preserveRows = false;
  const pending = new Set();
  const latest = new Map();
  const acceptedSessionIds = new Map();
  function track(action) {
    const promise = Promise.resolve().then(action);
    pending.add(promise);
    promise.then(() => pending.delete(promise), () => pending.delete(promise));
    return promise;
  }

  async function request(path, session, method = 'GET', body) {
    let response;
    try {
      response = await transport(url + path, {
      method,
      headers: { apikey: settings.STAGING_PUBLISHABLE_KEY,
        Authorization: 'Bearer ' + session.access_token,
        'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.timeout(20000)
    });
    } catch {
      if (method === 'POST' && path.startsWith('/rest/')) preserveRows = true;
      throw new Error('Account fixture transport failed');
    }
    let data = null;
    try { data = JSON.parse(await response.text()); } catch {
      if (method === 'POST' && path.startsWith('/rest/')) preserveRows = true;
    }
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
      redirect: 'error', signal: AbortSignal.timeout(20000)
    });
    if (!result.ok) throw new Error('Account fixture authentication failed');
    const session = await result.json();
    if (session?.access_token) sessions.push(session);
    if (!session?.user?.id || !session.access_token || !session.refresh_token) {
      throw new Error('Invalid account fixture session');
    }
    const id = sessionIdentity(session);
    if (latest.has(id)) throw new Error('Duplicate account fixture session');
    latest.set(id, session);
    acceptedSessionIds.set(session, id);
    return session;
  }

  // Call after a browser refresh with the current session, before closing its context.
  // Refuse an owner/session substitution; cleanup uses the latest observed token.
  function observeSession(original, current) {
    if (closed || !ready || ![owner, peer, witness].includes(original)) {
      throw new Error('Account fixture session observation not authorized');
    }
    const id = sessionIdentity(original);
    if (!current?.refresh_token || sessionIdentity(current) !== id ||
        current.user.id !== original.user.id) throw new Error('Account fixture session identity mismatch');
    latest.set(id, current);
  }

  async function empty(session) {
    await checkEmptyReleaseOwner(table => api(ownerPath(table, session.user.id), session), recordFailure);
  }

  function start() {
    if (started || closed) return Promise.reject(new Error('Account fixture already started or closed'));
    started = true;
    return track(startInternal);
  }

  async function startInternal() {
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

  function seed() {
    if (!ready || closed) return Promise.reject(new Error('Account fixture setup not authorized'));
    return track(seedInternal);
  }

  async function seedInternal() {
    const id = 'integration-' + run.replaceAll('-', '') + '-' + randomUUID().replaceAll('-', '');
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

  // An uncertain external mutation cannot be proven safe by a subsequent read.
  function preserveForRecovery() { preserveRows = true; }

  function close() {
    if (!closing) {
      closed = true;
      closing = closeInternal();
    }
    return closing;
  }

  async function closeInternal() {
    // No new setup may begin after close; drain already accepted operations.
    await Promise.allSettled([...pending]);
    let failed = false;
    try {
      if (preserveRows) {
        failed = true;
      } else if (ready) {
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
        await empty(latest.get(sessionIdentity(witness)) || witness);
      }
    } catch { failed = true; }
    finally {
      // Only an accepted auth response may be replaced by its observed refresh.
      // Rejected responses retain their own token even if they claim an accepted ID.
      const tokens = new Set();
      const revocations = sessions.map(original => {
        const id = acceptedSessionIds.get(original);
        return id === undefined ? original : latest.get(id) || original;
      });
      for (const session of revocations) {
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

  return { start, seed, close, observeSession, preserveForRecovery };
}

// Each session gets its own storage partition. Always close every acquired context.
export async function withAccountConcurrencyContexts(browser, sessions, open, execute, recordFailure, view = 'desktop') {
  if (!['desktop', 'mobile'].includes(view)) throw new Error('Invalid account fixture view');
  const options = view === 'mobile'
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
    : { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false };
  const contexts = [];
  let failed = false, stage = 'FIXTURE_SETUP_FAILED';
  try {
    const pages = [];
    for (const session of [sessions.owner, sessions.peer, sessions.witness]) {
      const context = await browser.newContext({ ...options, locale: 'en-US', baseURL: 'http://127.0.0.1:4174' });
      contexts.push(context);
      pages.push(await open(context, session));
    }
    stage = 'ACCOUNT_CONCURRENCY_FAILED';
    await execute(pages);
  } catch {
    failed = true;
    recordFailure(stage);
  } finally {
    for (const context of contexts.reverse()) {
      try { await context.close(); }
      catch { failed = true; recordFailure('FIXTURE_CLEANUP_FAILED'); }
    }
  }
  if (failed) throw new Error('Account concurrency context failed');
}
