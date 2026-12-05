// Browser-only service probe. No application initialization, auth persistence or refresh.
const ORIGIN = 'https://phiscfwfuzeptetimdbo.supabase.co';
const ACCOUNT_PATH = '/rest/v1/budget_accounts';
const RULE_PATH = '/rest/v1/budget_recurring_rules';
const fixtureId = /^integration-[a-f0-9]{32}-[a-f0-9]{32}$/;
const fixedConflict = new Set([
  'Account changed on another device; reload accounts before editing',
  'Account changed on another device; reload accounts before removing'
]);
function requireSafe(condition) {
  if (!condition) throw new Error('Account probe request rejected');
}
function one(url, name) {
  const values = url.searchParams.getAll(name);
  requireSafe(values.length === 1);
  return values[0];
}
function eq(url, name) {
  const value = one(url, name);
  requireSafe(value.startsWith('eq.') && value.length > 3);
  return value.slice(3);
}

export function checkProbeRequest({ url, method, headers, body }, { owner, token, key, allowed, witness, foreignOwner }) {
  const target = new URL(url);
  requireSafe(target.origin === ORIGIN && !target.username && !target.password && !target.hash);
  requireSafe(headers.get('authorization') === 'Bearer ' + token && headers.get('apikey') === key);
  requireSafe([ACCOUNT_PATH, RULE_PATH].includes(target.pathname));
  for (const profile of ['accept-profile','content-profile']) {
    requireSafe(!headers.has(profile) || headers.get(profile) === 'public');
  }
  for (const header of ['range','range-unit','content-range','x-http-method-override','x-method-override','cookie']) {
    requireSafe(!headers.has(header));
  }
  requireSafe(!headers.has('prefer') || headers.get('prefer') === 'return=representation');
  if (method !== 'GET') requireSafe(headers.get('prefer') === 'return=representation');
  const user = eq(target, 'user_id');
  const selected = one(target, 'select');
  const keys = [...target.searchParams.keys()];
  if (method === 'GET') {
    if (target.pathname === RULE_PATH) {
      requireSafe(!witness && user === owner && selected === 'id' &&
        keys.every(k => ['select','user_id','account_id'].includes(k)) && allowed.has(eq(target,'account_id')));
    } else {
      requireSafe(['id','id,name,included,updated_at'].includes(selected) &&
        keys.every(k => ['select','user_id','id'].includes(k)));
      if (target.searchParams.has('id')) requireSafe(allowed.has(eq(target,'id')));
      requireSafe(user === owner || (witness && user === foreignOwner &&
        selected === 'id' && allowed.has(eq(target,'id'))));
    }
    return null;
  }
  requireSafe(!witness && target.pathname === ACCOUNT_PATH && user === owner &&
    ['PATCH','DELETE'].includes(method) && selected === 'id' &&
    keys.every(k => ['select','user_id','id','updated_at'].includes(k)));
  const id = eq(target,'id'), revision = eq(target,'updated_at');
  requireSafe(allowed.has(id) && Number.isFinite(Date.parse(revision)));
  if (method === 'PATCH') {
    requireSafe(body && Object.keys(body).sort().join(',') === 'included,name,updated_at' &&
      allowed.get(id).includes(body.name) && typeof body.included === 'boolean' &&
      Date.parse(body.updated_at) > Date.parse(revision));
  }
  return { method, id, revision };
}

export function createServiceProbe({ createClient, service, key, owner, token, witness = false,
  foreignOwner = null, fetchImpl = globalThis.fetch, beforeMutation = async () => {} }) {
  requireSafe(typeof key === 'string' && key.startsWith('sb_publishable_') &&
    typeof owner === 'string' && owner && typeof token === 'string' && token);
  const allowed = new Map();
  let busy = false, writes = [], transportFailed = false, uncertain = false;
  const guardedFetch = async (input, init) => {
    let dispatched = false;
    try {
      const request = new Request(input, init);
      const body = request.method === 'PATCH' ? await request.clone().json() : undefined;
      const mutation = checkProbeRequest({ url: request.url, method: request.method, headers: request.headers, body },
        { owner, token, key, allowed, witness, foreignOwner });
      if (mutation) await beforeMutation(mutation);
      dispatched = Boolean(mutation);
      const response = await fetchImpl(new Request(request, {
        redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(20000)
      }));
      if (mutation) {
        let count = null, identity = false;
        try {
          const rows = await response.clone().json();
          if (Array.isArray(rows)) {
            count = rows.length;
            identity = rows.every(row => row && row.id === mutation.id);
          }
        } catch {}
        if (!response.ok || count === null || !identity || count > 1) uncertain = true;
        writes.push({ ...mutation, status: response.status, count, identity });
      }
      return response;
    } catch {
      if (dispatched) uncertain = true;
      transportFailed = true;
      throw new Error('Account probe transport failed');
    }
  };
  const client = createClient(ORIGIN, key, {
    accessToken: async () => token,
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: guardedFetch }
  });
  return {
    uncertain: () => uncertain,
    allow(fixture) {
      requireSafe(fixtureId.test(fixture.id) && Array.isArray(fixture.names) &&
        JSON.stringify(fixture.names) === JSON.stringify(['Concurrency ','Renamed ','Retried '].map(prefix => prefix + fixture.id)));
      allowed.set(fixture.id, [...fixture.names]);
    },
    async call(operation, args = {}) {
      if (busy || uncertain) return { ok: false, kind: 'error', writes: [] };
      busy = true;
      writes = [];
      transportFailed = false;
      try {
        let value;
        if (operation === 'load') value = await service.loadOrSeedAccounts(client, owner, {});
        else if (operation === 'update' && !witness && allowed.has(args.id)) {
          value = await service.updateAccount(client, owner, args.catalog, args.id, args.patch);
        } else if (operation === 'remove' && !witness && allowed.has(args.id)) {
          value = await service.deleteAccount(client, owner, args.catalog, args.id, {});
        } else if (operation === 'foreign' && witness && allowed.has(args.id)) {
          const result = await client.from('budget_accounts').select('id').eq('user_id', foreignOwner).eq('id', args.id);
          if (result.error || !Array.isArray(result.data)) throw new Error('Foreign read failed');
          value = result.data;
        } else throw new Error('Account probe operation rejected');
        if (transportFailed || uncertain) throw new Error('Account probe transport failed');
        return { ok: true, value, writes: [...writes] };
      } catch (error) {
        return { ok: false, kind: !transportFailed && !uncertain && fixedConflict.has(error?.message) ? 'conflict' : 'error', writes: [...writes] };
      } finally { busy = false; }
    }
  };
}
