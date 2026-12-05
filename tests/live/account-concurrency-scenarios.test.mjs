import test from 'node:test';
import assert from 'node:assert/strict';
import * as service from '../../scripts/account-storage.mjs';
import { createServiceProbe, checkProbeRequest } from './account-concurrency-client.mjs';
import { runSequential } from './account-concurrency-scenarios.mjs';

// Synthetic client implements only the query-builder transport used by the real service.
// Protected execution uses the actual existing Supabase SDK instead.
export function syntheticSuite({ hooks = [async()=>{},async()=>{},async()=>{}], leak = false } = {}) {
  const rows = [], reports = [], requests = [];
  let serial = 0;
  const key = 'sb_publishable_synthetic';
  function createClient(origin, apiKey, options) {
    return { from(table) {
      const url = new URL(origin + '/rest/v1/' + table);
      let method = 'GET', payload;
      const query = {
        select(fields) { url.searchParams.set('select',fields); return query; },
        eq(field,value) { url.searchParams.append(field,'eq.' + value); return query; },
        update(body) { method = 'PATCH'; payload = body; return query; },
        delete() { method = 'DELETE'; return query; },
        then(resolve,reject) {
          return (async () => {
            const response = await options.global.fetch(url.toString(), {
              method, headers: { apikey: apiKey, Authorization: 'Bearer ' + await options.accessToken(),
                'Content-Type': 'application/json' }, body: payload === undefined ? undefined : JSON.stringify(payload)
            });
            return { data: await response.json(), error: null };
          })().then(resolve,reject);
        }
      };
      return query;
    } };
  }
  const fetchImpl = async request => {
    const url = new URL(request.url);
    const owner = request.headers.get('authorization').slice(7).split('-')[0];
    assert.equal(request.redirect,'error');
    assert.equal(request.credentials,'omit');
    requests.push(request.method);
    if (url.pathname.endsWith('budget_recurring_rules')) return Response.json([]);
    const matches = rows.filter(row => (row.user_id === owner || leak) &&
      [...url.searchParams].filter(([k])=>k !== 'select').every(([k,v])=>v === 'eq.' + row[k]));
    if (request.method === 'PATCH') {
      const patch = await request.json();
      for (const row of matches) Object.assign(row,patch);
    }
    if (request.method === 'DELETE') for (const row of matches) rows.splice(rows.indexOf(row),1);
    return Response.json(matches.map(row=>Object.fromEntries(url.searchParams.get('select').split(',').map(k=>[k,row[k]]))));
  };
  const devices = ['a-1','a-2','b-1'].map((token,i)=>createServiceProbe({
    createClient,service,key,owner:token[0],token,witness:i===2,foreignOwner:'a',fetchImpl,beforeMutation:hooks[i]
  }));
  const fixture = { async seed() {
    const id = 'integration-' + 'a'.repeat(32) + '-' + (++serial).toString(16).padStart(32,'0');
    const names = ['Concurrency ','Renamed ','Retried '].map(prefix=>prefix+id);
    rows.push({ id,user_id:'a',name:names[0],included:true,updated_at:'2026-12-05T00:00:00.000Z' });
    return { id,names };
  } };
  return { fixture,devices,rows,reports,requests,report:(...args)=>reports.push(args) };
}

test('sequential scenarios exercise real account service through isolated synthetic transport', async () => {
  const suite = syntheticSuite();
  await runSequential(suite);
  assert.deepEqual(suite.reports, [
    ['PASS','ACCOUNT_EMPTY_BASELINE'],['PASS','ACCOUNT_STALE_RENAME'],
    ['PASS','ACCOUNT_STALE_INCLUSION'],['PASS','ACCOUNT_STALE_DELETE']
  ]);
  assert.equal(suite.rows.length,4);
  assert.equal(suite.rows.every(row=>row.user_id==='a'),true);
  assert.equal(suite.requests.includes('POST'),false);
});

test('probe rejects witness writes, unregistered accounts and unsafe request predicates', async () => {
  const suite = syntheticSuite();
  const item = await suite.fixture.seed();
  await suite.devices[2].allow(item);
  assert.equal((await suite.devices[2].call('update',{ id:item.id })).ok,false);
  assert.equal((await suite.devices[0].call('remove',{ id:item.id })).ok,false);
  assert.deepEqual(suite.requests,[]);
  const headers = new Headers({ apikey:'sb_publishable_synthetic', Authorization:'Bearer a-1' });
  const context = { owner:'a', token:'a-1', key:'sb_publishable_synthetic', allowed:new Map([[item.id,item.names]]), witness:false };
  const base = 'https://phiscfwfuzeptetimdbo.supabase.co/rest/v1/budget_accounts?select=id&user_id=eq.a&id=eq.'+item.id;
  for (const url of [base,base.replace('eq.a&','eq.b&'),base.replace('phiscfwfuzeptetimdbo.supabase.co','production.invalid')]) {
    assert.throws(()=>checkProbeRequest({url,method:'DELETE',headers},context),/rejected/);
  }
  assert.throws(()=>checkProbeRequest({url:base+'&updated_at=eq.2026-12-05T00:00:00.000Z',method:'PATCH',headers,
    body:{name:'unrelated',included:true,updated_at:'2026-12-05T00:00:00.001Z'}},context),/rejected/);
});
