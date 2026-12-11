import test from 'node:test';
import assert from 'node:assert/strict';
import * as service from '../../scripts/account-storage.mjs';
import { createServiceProbe, checkProbeRequest } from './account-concurrency-client.mjs';
import { runSequential, runRaces, assertInventory, mutationEvidence, rejected } from './account-concurrency-scenarios.mjs';
import { createMutationBarrier } from './account-concurrency-barrier.mjs';

// Synthetic client implements only the query-builder transport used by the real service.
// Protected execution uses the actual existing Supabase SDK instead.
export function syntheticSuite({ hooks = [async()=>{},async()=>{},async()=>{}], leak = false, ambiguous = false, wrongIdentity = false } = {}) {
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
                'Content-Type': 'application/json', ...(method === 'GET' ? {} : { Prefer: 'return=representation' }) }, body: payload === undefined ? undefined : JSON.stringify(payload)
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
    // Decode the body before matching. The synthetic database's conditional
    // match and mutation must be one atomic, non-awaiting operation.
    const patch = request.method === 'PATCH' ? await request.json() : undefined;
    const matches = rows.filter(row => (row.user_id === owner || leak) &&
      [...url.searchParams].filter(([k])=>k !== 'select').every(([k,v])=>v === 'eq.' + row[k]));
    if (request.method === 'PATCH') {
      for (const row of matches) Object.assign(row,patch);
    }
    if (request.method === 'DELETE') for (const row of matches) rows.splice(rows.indexOf(row),1);
    if (request.method === 'PATCH' && ambiguous) throw Error('synthetic lost response after commit');
    if (request.method === 'PATCH' && wrongIdentity) return Response.json([{id:'unexpected'}]);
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

test('deterministic CAS races and simultaneous winners exercise actual service and zero-row responses',async()=>{
  const gates = [createMutationBarrier(),createMutationBarrier(),createMutationBarrier()];
  const suite = syntheticSuite({hooks:gates.map(g=>g.hold)});
  suite.devices.forEach((device,i)=>{ device.arm=gates[i].arm; });
  try {
    await runSequential(suite);
    await runRaces(suite);
    assert.deepEqual(suite.reports.slice(4),[
      ['PASS','ACCOUNT_CAS_READ_WRITE_RACE'],['PASS','ACCOUNT_COMPETING_MUTATIONS'],
      ['PASS','ACCOUNT_WITNESS_ISOLATION']
    ]);
    assert.ok(suite.rows.length>4);
    assert.equal(suite.requests.includes('POST'),false);
  } finally { for(const gate of gates) gate.cancel(); }
});

test('witness read leakage fails closed instead of passing isolation',async()=>{
  const gates = [createMutationBarrier(),createMutationBarrier(),createMutationBarrier()];
  const suite = syntheticSuite({hooks:gates.map(g=>g.hold),leak:true});
  suite.devices.forEach((device,i)=>{ device.arm=gates[i].arm; });
  try {
    await assert.rejects(runRaces(suite),/scenario failed/);
    assert.deepEqual(suite.reports.at(-1),['FAIL','ACCOUNT_WITNESS_ISOLATION']);
  } finally { for(const gate of gates) gate.cancel(); }
});

test('one-shot mutation barrier delays a matching request and rejects unexpected requests',async()=>{
  const gate=createMutationBarrier(1000);
  const spec={method:'PATCH',id:'fixture',revision:'r1'};
  const ticket=gate.arm(spec);
  let sent=false;
  const held=gate.hold(spec).then(()=>{sent=true;});
  await ticket.reached();
  assert.equal(sent,false);
  ticket.release();
  await held;
  assert.equal(sent,true);
  await assert.rejects(gate.hold(spec),/Unexpected/);
  ticket.dispose();
  const wrong=gate.arm(spec);
  await assert.rejects(gate.hold({...spec,id:'other'}),/Unexpected/);
  await assert.rejects(wrong.reached(),/not reached/);
  wrong.dispose();
});

test('mutation barrier bounds both missing and held requests and supports teardown',async()=>{
  const spec={method:'DELETE',id:'fixture',revision:'r1'};
  const gate=createMutationBarrier(10);
  const missing=gate.arm(spec);
  await assert.rejects(missing.reached(),/not reached/);
  await assert.rejects(gate.hold(spec),/cancelled/);
  missing.dispose();
  const ticket=gate.arm(spec);
  const held=assert.rejects(gate.hold(spec),/timed out/);
  await ticket.reached();
  await held;
  ticket.dispose();
  const fresh=gate.arm(spec);
  const cancelled=assert.rejects(gate.hold(spec),/cancelled/);
  await fresh.reached();
  gate.cancel();
  await cancelled;
  fresh.dispose();
});

test('ambiguous commit and wrong returned identity fail closed and permanently poison probe',async()=>{
  for(const options of [{ambiguous:true},{wrongIdentity:true}]){
    const suite=syntheticSuite(options);
    const item=await suite.fixture.seed(), device=suite.devices[0];
    await device.allow(item);
    const before=await device.call('load');
    const result=await device.call('update',{catalog:before.value,id:item.id,patch:{name:item.names[1]}});
    assert.equal(result.ok,false);
    assert.equal(result.kind,'error');
    assert.equal(device.uncertain(),true);
    assert.equal(suite.rows[0].name,item.names[1]);
    const count=suite.requests.length;
    assert.equal((await device.call('load')).ok,false);
    assert.equal(suite.requests.length,count);
  }
});
test('request guard rejects alternate profiles, preferences, methods and duplicate predicates',async()=>{
  const suite=syntheticSuite(), item=await suite.fixture.seed();
  const context={owner:'a',token:'a-1',key:'sb_publishable_synthetic',allowed:new Map([[item.id,item.names]]),witness:false};
  const url='https://phiscfwfuzeptetimdbo.supabase.co/rest/v1/budget_accounts?select=id&user_id=eq.a&id=eq.'+item.id+'&updated_at=eq.2026-12-05T00:00:00.000Z';
  const headers=new Headers({apikey:context.key,authorization:'Bearer a-1',prefer:'return=representation','content-profile':'public'});
  assert.equal(checkProbeRequest({url,method:'DELETE',headers},context).id,item.id);
  for(const [key,value] of [['content-profile','private'],['accept-profile','private'],['prefer','return=minimal'],['range','0-0'],['x-http-method-override','POST']]){
    const modified=new Headers(headers);modified.set(key,value);
    assert.throws(()=>checkProbeRequest({url,method:'DELETE',headers:modified},context),/rejected/);
  }
  for(const query of ['&id=eq.'+item.id,'&user_id=eq.a','&updated_at=eq.2026-12-05T00:00:00.000Z']){
    assert.throws(()=>checkProbeRequest({url:url+query,method:'DELETE',headers},context),/rejected/);
  }
  assert.throws(()=>checkProbeRequest({url,method:'POST',headers},context),/rejected/);
});

test('complete fixture inventory rejects unexpected, missing, duplicate and collateral changed rows',()=>{
  const first={id:'a',name:'A',included:true,updatedAt:'2026-12-05T00:00:00.000Z'};
  const second={...first,id:'b',name:'B'};
  const expected=new Map([['a',first],['b',second]]);
  assert.doesNotThrow(()=>assertInventory([second,first],expected));
  for(const rows of [[first],[first,first],[first,{...second,id:'c'}],[first,{...second,included:false}],[first,{...second,updatedAt:'2026-12-06T00:00:00.000Z'}]]){
    assert.throws(()=>assertInventory(rows,expected,'a'));
  }
  assert.doesNotThrow(()=>assertInventory([{...first,included:false},second],expected,'a'));
});

test('unexpected owner inventory prevents another fixture insertion',async()=>{
  const suite=syntheticSuite();
  await runSequential(suite);
  const existing=suite.rows.length;
  suite.rows.push({id:'unexpected',user_id:'a',name:'Unexpected',included:true,updated_at:'2026-12-05T00:00:00.000Z'});
  await assert.rejects(runRaces(suite),/scenario failed/);
  assert.equal(suite.rows.length,existing+1);
});

test('mutation evidence requires the intended account identity for winners and stale conflicts',()=>{
  for(const method of ['PATCH','DELETE']){
    const revision='2026-12-05T00:00:00.000Z';
    const write={method,id:'other-account',revision,status:200,count:1,identity:true};
    const winner={ok:true,writes:[write]};
    assert.doesNotThrow(()=>mutationEvidence(winner,method,revision,1,'other-account'));
    assert.throws(()=>mutationEvidence(winner,method,revision,1,'intended-account'),{code:'ERR_ASSERTION'});
    const loser={ok:false,kind:'conflict',writes:[{...write,count:0}]};
    assert.doesNotThrow(()=>rejected(loser,method,revision,'other-account'));
    assert.throws(()=>rejected(loser,method,revision,'intended-account'),{code:'ERR_ASSERTION'});
  }
});
