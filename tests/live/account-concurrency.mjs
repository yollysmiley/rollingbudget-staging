import { readFile } from 'node:fs/promises';
import { createAccountConcurrencyFixture, STAGING_ORIGIN } from './account-concurrency-fixture.mjs';
import { requiredSettings, RELEASE_PREFLIGHT } from './safety.mjs';
import { checkProbeRequest } from './account-concurrency-client.mjs';
import { createMutationBarrier } from './account-concurrency-barrier.mjs';
import { runSequential, runRaces } from './account-concurrency-scenarios.mjs';

const LOCAL = 'http://127.0.0.1:4174';
const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
const TABLES = ['/rest/v1/budget_accounts','/rest/v1/budget_recurring_rules'];
const SUITE_CODES = new Set(['ACCOUNT_EMPTY_BASELINE','ACCOUNT_STALE_RENAME','ACCOUNT_STALE_INCLUSION',
  'ACCOUNT_STALE_DELETE','ACCOUNT_CAS_READ_WRITE_RACE','ACCOUNT_COMPETING_MUTATIONS',
  'ACCOUNT_WITNESS_ISOLATION','ACCOUNT_CONCURRENCY_CLEANUP']);
const FAILURE_CODES = new Set(['FIXTURE_AUTH_FAILED','FIXTURE_PREFLIGHT_FAILED','FIXTURE_SETUP_FAILED',
  'FIXTURE_CLEANUP_FAILED','ACCOUNT_CLIENT_SETUP_FAILED','ACCOUNT_CLIENT_CLEANUP_FAILED',
  'ACCOUNT_CONCURRENCY_FAILED', ...RELEASE_PREFLIGHT.map(([,code])=>code)]);
const modulePaths = new Map([
  ['/scripts/account-storage.mjs',new URL('../../dist/scripts/account-storage.mjs',import.meta.url)],
  ['/scripts/account-model.mjs',new URL('../../dist/scripts/account-model.mjs',import.meta.url)],
  ['/scripts/budget-revision.mjs',new URL('../../dist/scripts/budget-revision.mjs',import.meta.url)],
  ['/account-concurrency-client.mjs',new URL('./account-concurrency-client.mjs',import.meta.url)]
]);

export function assertProtectedMain(env) {
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_REPOSITORY !== 'yollysmiley/rollingbudget-staging' ||
      env.GITHUB_REF !== 'refs/heads/main' || !['push','workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)) {
    throw new Error('Account concurrency requires protected staging main');
  }
  const workflow = env.GITHUB_EVENT_NAME==='push'?'build-staging.yml':'live-staging-tests.yml';
  if (env.GITHUB_WORKFLOW_REF !== 'yollysmiley/rollingbudget-staging/.github/workflows/'+workflow+'@refs/heads/main') {
    throw new Error('Unapproved account concurrency workflow');
  }
}

export async function bounded(action, ms = 60000) {
  let timer;
  try {
    return await Promise.race([Promise.resolve().then(action),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Account operation deadline')), ms); })]);
  } finally { clearTimeout(timer); }
}

export async function executeAccountConcurrency({ fixture, open, report, recordFailure,
  sequential = runSequential, races = runRaces, teardownMs = 90000 }) {
  const devices = [];
  let stage = 'FIXTURE_SETUP_FAILED', primary = null, cleanupFailed = false;
  try {
    const sessions = await fixture.start();
    stage = 'ACCOUNT_CLIENT_SETUP_FAILED';
    for (const [i,session] of [sessions.owner,sessions.peer,sessions.witness].entries()) {
      devices.push(await open(session,i===2,sessions.owner.user.id));
    }
    stage = 'ACCOUNT_CONCURRENCY_FAILED';
    await sequential({ fixture,devices,report });
    await races({ fixture,devices,report });
  } catch {
    primary = stage;
    recordFailure(stage);
  } finally {
    // Drain and close clients before row cleanup; never race a held request against teardown.
    for (const device of devices.reverse()) {
      try { await bounded(() => device.close(), teardownMs); }
      catch {
        cleanupFailed = true;
        fixture.preserveForRecovery?.();
        recordFailure('ACCOUNT_CLIENT_CLEANUP_FAILED');
      }
    }
    try { await fixture.close(); }
    catch { cleanupFailed = true; recordFailure('FIXTURE_CLEANUP_FAILED'); }
  }
  if (primary) throw new Error('Account concurrency execution failed: ' + primary);
  if (cleanupFailed) throw new Error('Account concurrency cleanup failed');
  report('PASS','ACCOUNT_CONCURRENCY_CLEANUP');
}

export async function openDevice(browser, session, witness, foreignOwner, key, assets, synthetic = false, syntheticResponse = null, syntheticCallTimeoutMs = 60000) {
  if (synthetic && (key !== 'sb_publishable_synthetic' || !session.access_token.startsWith('synthetic-') || !session.user.id.startsWith('synthetic-'))) throw new Error('Synthetic identity required');
  if (syntheticResponse && !synthetic) throw new Error('Synthetic response requires offline mode');
  if (!Number.isSafeInteger(syntheticCallTimeoutMs) || syntheticCallTimeoutMs <= 0 ||
      (!synthetic && syntheticCallTimeoutMs !== 60000)) throw new Error('Invalid synthetic call deadline');
  const opening = browser.newContext({ serviceWorkers:'block', locale:'en-US', offline:synthetic });
  let context;
  try { context = await bounded(() => opening); }
  catch {
    opening.then(late => late.close()).catch(()=>{});
    throw new Error('Account probe context deadline');
  }
  const barrier = createMutationBarrier();
  const allowed = new Map(), pending = new Set();
  const owner = session.user.id, token = session.access_token;
  const script = synthetic ? '/synthetic-sdk.js' : SDK;
  let sdkLoaded = false, routeFailed = false, closed = false, uncertain = false;
  try {
    await bounded(() => context.route('**/*',async route => {
      try {
        if (closed || uncertain) throw new Error('Account probe inactive');
        const request = route.request(), url = new URL(request.url());
        if (url.origin === LOCAL && url.pathname === '/' && !url.search && request.method()==='GET') {
          return await route.fulfill({ contentType:'text/html', body:'<!doctype html><meta charset="utf-8"><script src="'+script+'"></script>',
            headers:{ 'Content-Security-Policy':"default-src 'none'; script-src 'self'"+(synthetic?'':' https://cdn.jsdelivr.net')+"; connect-src "+STAGING_ORIGIN+"; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } });
        }
        if (url.origin === LOCAL && url.pathname === '/favicon.ico' && !url.search && request.method()==='GET') {
          return await route.fulfill({status:204,body:''});
        }
        if (url.origin === LOCAL && !url.search && request.method()==='GET' && assets.has(url.pathname)) {
          return await route.fulfill({contentType:'text/javascript',body:assets.get(url.pathname)});
        }
        if (!synthetic && !sdkLoaded && request.url()===SDK && request.method()==='GET') return await route.continue();
        if (synthetic && !syntheticResponse) throw new Error('Synthetic external network blocked');
        if (url.origin === STAGING_ORIGIN) {
          const headers = new Headers(await request.allHeaders());
          if (closed || uncertain) throw new Error('Account probe inactive');
          const method = request.method();
          if (method==='OPTIONS' && TABLES.includes(url.pathname) &&
              headers.get('origin')===LOCAL && (witness ? ['GET'] : ['GET','PATCH','DELETE']).includes(headers.get('access-control-request-method'))) {
            if (synthetic) return await route.fulfill({status:204,headers:{'access-control-allow-origin':LOCAL,'access-control-allow-methods':'GET,PATCH,DELETE,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type,prefer'}});
            return await route.continue();
          }
          checkProbeRequest({url:request.url(),method,headers,body:method==='PATCH'?request.postDataJSON():undefined},
            {owner,token,key,allowed,witness,foreignOwner});
          if (synthetic) {
            const rows = await syntheticResponse({url:request.url(),method,body:method==='PATCH'?request.postDataJSON():undefined});
            return await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(rows),headers:{'access-control-allow-origin':LOCAL}});
          }
          return await route.continue();
        }
        throw new Error('Unexpected account probe network destination');
      } catch {
        routeFailed = true;
        try { await route.abort(); } catch {}
      }
    }));
    const page = await bounded(() => context.newPage());
    await page.goto(LOCAL+'/',{waitUntil:'load',timeout:30000});
    if (!await bounded(() => page.evaluate(()=>typeof window.supabase?.createClient==='function'))) throw new Error('Existing Supabase SDK unavailable');
    sdkLoaded = true;
    await bounded(() => page.exposeBinding('__accountProbeHold',(source,spec)=>{
      if (source.page!==page || source.frame!==page.mainFrame()) throw new Error('Unexpected account probe frame');
      if (closed || uncertain) throw new Error('Account probe inactive');
      return barrier.hold(spec);
    }));
    // Only access tokens enter the page; no persistence, refresh, or UI initialization.
    await bounded(() => page.evaluate(async options=>{
      const service=await import('/scripts/account-storage.mjs');
      const {createServiceProbe}=await import('/account-concurrency-client.mjs');
      window.__accountProbe=createServiceProbe({...options,service,
        createClient:window.supabase.createClient,
        fetchImpl:globalThis.fetch.bind(globalThis),
        beforeMutation:spec=>window.__accountProbeHold(spec)});
    },{key,owner,token,witness,foreignOwner}));
    if(routeFailed) throw new Error('Account probe network setup failed');
    function track(action) {
      if(closed || uncertain) return Promise.reject(new Error('Account probe closed'));
      const operation=bounded(action, syntheticCallTimeoutMs).catch(error => { uncertain=true; barrier.cancel(); throw error; });
      pending.add(operation);
      operation.then(()=>pending.delete(operation),()=>pending.delete(operation));
      return operation;
    }
    return {
      allow(item) { return track(async()=>{
        await page.evaluate(fixture=>window.__accountProbe.allow(fixture),item);
        allowed.set(item.id,[...item.names]);
      }); },
      call(operation,args={}) { return track(async()=>{
        const result=await page.evaluate(({operation,args})=>window.__accountProbe.call(operation,args),{operation,args});
        // A timed-out caller can poison the probe while this read is pending.
        // Never overwrite that decision with a late false observation.
        if (await bounded(() => page.evaluate(()=>window.__accountProbe.uncertain()))) uncertain = true;
        if(routeFailed || uncertain) return {ok:false,kind:'error',writes:[]};
        return result;
      }); },
      arm:barrier.arm,
      async close() {
        closed=true;
        barrier.cancel();
        await Promise.allSettled([...pending]);
        await bounded(() => context.close(), 20000);
        if(routeFailed || uncertain) throw new Error('Account probe network contract failed');
      }
    };
  } catch {
    closed=true;
    barrier.cancel();
    await bounded(() => context.close(), 20000);
    throw new Error('Account probe setup failed');
  }
}

export async function runAccountConcurrency({env=process.env}={}) {
  assertProtectedMain(env);
  const settings=requiredSettings(env);
  const report=(status,code)=>{
    if(!['PASS','FAIL'].includes(status)||!SUITE_CODES.has(code)) throw new Error('Unknown account concurrency diagnostic');
    (status==='PASS'?console.log:console.error)(status+' '+code);
  };
  const recordFailure=code=>console.error('DIAGNOSTIC '+(FAILURE_CODES.has(code)?code:'ACCOUNT_CONCURRENCY_FAILED')+'; sensitive details suppressed.');
  const assets=await loadProbeAssets();
  const app=await readFile(new URL('../../dist/rollover-budget-app.html',import.meta.url),'utf8');
  if(!app.includes('<script src="'+SDK+'"></script>')) throw new Error('Staging SDK contract changed');
  const {chromium}=await import('@playwright/test');
  const fixture=createAccountConcurrencyFixture({env,recordFailure});
  let browser, failed=false;
  try {
    browser=await chromium.launch({headless:true});
    await executeAccountConcurrency({fixture,report,recordFailure,
      open:(session,witness,foreignOwner)=>openDevice(browser,session,witness,foreignOwner,settings.STAGING_PUBLISHABLE_KEY,assets)});
  } catch {
    failed=true;
    recordFailure('ACCOUNT_CONCURRENCY_FAILED');
  } finally {
    if(browser) {
      try { await bounded(() => browser.close(), 20000); }
      catch { failed=true; recordFailure('ACCOUNT_CLIENT_CLEANUP_FAILED'); }
    }
  }
  if(failed) throw new Error('Protected account concurrency failed');
}

export async function loadProbeAssets() {
  return new Map(await Promise.all([...modulePaths].map(async ([path,file])=>[path,await readFile(file)])));
}
