import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertProtectedMain, executeAccountConcurrency, bounded, openDevice } from './account-concurrency.mjs';

test('protected account runner only accepts reviewed staging-main workflow identities',()=>{
  const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'yollysmiley/rollingbudget-staging',
    GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'push',
    GITHUB_WORKFLOW_REF:'yollysmiley/rollingbudget-staging/.github/workflows/build-staging.yml@refs/heads/main'};
  assert.doesNotThrow(()=>assertProtectedMain(env));
  assert.doesNotThrow(()=>assertProtectedMain({...env,GITHUB_EVENT_NAME:'workflow_dispatch',
    GITHUB_WORKFLOW_REF:'yollysmiley/rollingbudget-staging/.github/workflows/live-staging-tests.yml@refs/heads/main'}));
  for(const override of [{GITHUB_ACTIONS:'false'},{GITHUB_REPOSITORY:'other/repo'},
    {GITHUB_REF:'refs/pull/113/merge'},{GITHUB_EVENT_NAME:'pull_request'},
    {GITHUB_EVENT_NAME:'workflow_dispatch'},
    {GITHUB_WORKFLOW_REF:'yollysmiley/rollingbudget-staging/.github/workflows/unapproved.yml@refs/heads/main'}]){
    assert.throws(()=>assertProtectedMain({...env,...override}),/protected|Unapproved/);
  }
});
function harness(mode){
  const events=[], reports=[], codes=[];
  const sessions={owner:{user:{id:'a'}},peer:{user:{id:'a'}},witness:{user:{id:'b'}}};
  let count=0;
  const options={
    fixture:{async start(){events.push('start');if(mode==='start')throw Error('private');return sessions;},
      async close(){events.push('fixture close');if(mode==='fixture close'||mode==='primary+cleanup')throw Error('private');}},
    async open(session,witness,foreignOwner){
      const id=++count;events.push('open '+id);assert.equal(witness,id===3);assert.equal(foreignOwner,'a');
      if(mode==='open'&&id===2)throw Error('private');
      return {async close(){events.push('close '+id);if(mode==='client close'&&id===2)throw Error('private');}};
    },
    async sequential(){events.push('sequential');if(mode==='primary'||mode==='primary+cleanup')throw Error('private');},
    async races(){events.push('races');},
    report:(...args)=>reports.push(args), recordFailure:code=>codes.push(code)
  };
  return {options,events,reports,codes};
}
test('runner executes sequential then races and drains all clients before exact fixture cleanup',async()=>{
  const h=harness('success');
  await executeAccountConcurrency(h.options);
  assert.deepEqual(h.events,['start','open 1','open 2','open 3','sequential','races','close 3','close 2','close 1','fixture close']);
  assert.deepEqual(h.reports,[['PASS','ACCOUNT_CONCURRENCY_CLEANUP']]);assert.deepEqual(h.codes,[]);
});
test('runner fails closed on prerequisites and partial open without later mutations',async()=>{
  for(const [mode,events,code] of [
    ['start',['start','fixture close'],'FIXTURE_SETUP_FAILED'],
    ['open',['start','open 1','open 2','close 1','fixture close'],'ACCOUNT_CLIENT_SETUP_FAILED']
  ]){
    const h=harness(mode);
    await assert.rejects(executeAccountConcurrency(h.options),/execution failed/);
    assert.deepEqual(h.events,events);assert.deepEqual(h.reports,[]);assert.deepEqual(h.codes,[code]);
  }
});
test('runner reports cleanup failure and retains primary failure while still closing remaining clients',async()=>{
  for(const [mode,codes] of [
    ['primary',['ACCOUNT_CONCURRENCY_FAILED']],
    ['primary+cleanup',['ACCOUNT_CONCURRENCY_FAILED','FIXTURE_CLEANUP_FAILED']],
    ['client close',['ACCOUNT_CLIENT_CLEANUP_FAILED']],
    ['fixture close',['FIXTURE_CLEANUP_FAILED']]
  ]){
    const h=harness(mode);
    await assert.rejects(executeAccountConcurrency(h.options),mode.startsWith('primary')?/execution failed: ACCOUNT_CONCURRENCY_FAILED/:/cleanup failed/);
    assert.deepEqual(h.events.slice(-4),['close 3','close 2','close 1','fixture close']);
    assert.deepEqual(h.reports,[]);assert.deepEqual(h.codes,codes);
    if(mode.startsWith('primary'))assert.ok(!h.events.includes('races'));
  }
});
test('protected API entry point gates new suite on existing checks and cleanup',()=>{
  const source=readFileSync(new URL('../../scripts/live-staging-tests.mjs',import.meta.url),'utf8');
  const gate=source.indexOf('if (!failures) {\n  try {\n    const { runAccountConcurrency }');
  assert.ok(gate>source.lastIndexOf("await check('sign out test session'"));
  assert.ok(gate<source.indexOf('process.exitCode = failures ? 1 : 0;'));
  assert.equal(source.match(/await runAccountConcurrency\(\);/g)?.length,1);
  assert.match(source.slice(gate),/catch \{\s+failures\+\+;/);
});

test('deadline is bounded and unresolved client teardown requests recovery before session cleanup',async()=>{
  await assert.rejects(bounded(()=>new Promise(()=>{}),10),/deadline/);
  const h=harness('success');
  h.options.teardownMs=10;
  h.options.fixture.preserveForRecovery=()=>h.events.push('preserve');
  h.options.open=async()=>({close:()=>new Promise(()=>{})});
  await assert.rejects(executeAccountConcurrency(h.options),/cleanup failed/);
  assert.equal(h.events.filter(x=>x==='preserve').length,3);
  assert.equal(h.events.at(-1),'fixture close');
  assert.deepEqual(h.reports,[]);
});

test('late false uncertainty observation cannot clear a timed-out probe',async()=>{
  let resolveObservation, observeStarted, evaluations=0, closes=0;
  const observation=new Promise(resolve=>{resolveObservation=resolve;});
  const started=new Promise(resolve=>{observeStarted=resolve;});
  const page={async goto(){},async exposeBinding(){},async evaluate(){
    evaluations++;
    if(evaluations===1)return true;
    if(evaluations===2)return;
    if(evaluations===3)return {ok:true,value:[],writes:[]};
    if(evaluations===4){observeStarted();return observation;}
    throw new Error('Unexpected page evaluation');
  }};
  const browser={async newContext(options){
    assert.equal(options.offline,true);
    return {async route(){},async newPage(){return page;},async close(){closes++;}};
  }};
  const device=await openDevice(browser,{user:{id:'synthetic-owner'},access_token:'synthetic-a'},false,
    'synthetic-owner','sb_publishable_synthetic',new Map(),true,null,25);
  const operation=device.call('load');
  const deadline=assert.rejects(operation,/deadline/);
  await started;
  await deadline;
  resolveObservation(false);
  await new Promise(setImmediate);
  await assert.rejects(device.call('load'),/Account probe closed/);
  await assert.rejects(device.close(),/network contract failed/);
  assert.equal(evaluations,4);
  assert.equal(closes,1);
});

test('shortened synthetic call deadline is rejected before live context creation',async()=>{
  const browser={async newContext(){assert.fail('Unexpected context creation');}};
  await assert.rejects(openDevice(browser,{user:{id:'owner'},access_token:'token'},false,
    'owner','sb_publishable_synthetic',new Map(),false,null,25),/Invalid synthetic call deadline/);
});
