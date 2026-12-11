import assert from 'node:assert/strict';

export function successful(result) {
  assert.equal(result.ok, true, 'Expected successful account service operation');
  return result.value;
}
// Shared expected state belongs to the scenario's device set, not a session cache.
const inventories = new WeakMap();
function inventory(devices) {
  let state = inventories.get(devices[0]);
  if (!state) {
    state = new Map();
    for (const device of devices.slice(0,2)) inventories.set(device,state);
  }
  return state;
}
export function assertInventory(rows, expected, changing = null) {
  assert.equal(rows.length, expected.size);
  assert.equal(new Set(rows.map(row=>row.id)).size, rows.length);
  for (const row of rows) {
    const prior = expected.get(row.id);
    assert.ok(expected.has(row.id), 'Unexpected fixture account');
    assert.equal(typeof row.included,'boolean');
    assert.ok(Number.isFinite(Date.parse(row.updatedAt)));
    if (row.id !== changing) assert.deepEqual(row,prior);
  }
}
export async function catalog(device, changing = null) {
  const result = await device.call('load');
  const rows = successful(result);
  assert.deepEqual(result.writes, []);
  assert.ok(Array.isArray(rows));
  const expected=inventories.get(device);
  if(expected) assertInventory(rows,expected,changing);
  return rows;
}
export function account(rows, fixture) {
  const found = rows.filter(row => row.id === fixture.id);
  assert.equal(found.length, 1);
  assert.ok(Number.isFinite(Date.parse(found[0].updatedAt)));
  return found[0];
}
export async function sameAccount(devices, fixture, expected) {
  const state=inventory(devices);
  const rows = await Promise.all(devices.slice(0,2).map(device=>catalog(device,fixture.id)));
  const current = account(rows[0], fixture);
  assert.deepEqual(account(rows[1], fixture), current);
  if (expected) assert.deepEqual(current, expected);
  state.set(fixture.id,current);
  return current;
}
export function mutationEvidence(result, method, expectedRevision, count, expectedId) {
  assert.equal(result.writes.length, 1);
  const write = result.writes[0];
  assert.equal(write.method, method);
  assert.equal(write.id, expectedId);
  assert.equal(write.revision, expectedRevision);
  assert.ok(write.status >= 200 && write.status < 300);
  assert.equal(write.count, count);
  assert.equal(write.identity, true);
}
export function rejected(result, method = null, revision = null, expectedId = null) {
  assert.equal(result.ok, false);
  assert.equal(result.kind, 'conflict');
  if (method) mutationEvidence(result, method, revision, 0, expectedId);
  else assert.deepEqual(result.writes, []);
}
export async function newAccount(fixture, devices) {
  const state=inventory(devices);
  await Promise.all(devices.slice(0,2).map(device=>catalog(device)));
  const item = await fixture.seed();
  assert.ok(!state.has(item.id));
  state.set(item.id,null);
  await Promise.all(devices.map(device => device.allow(item)));
  const before = await Promise.all(devices.slice(0,2).map(device=>catalog(device,item.id)));
  const first = account(before[0], item);
  assert.deepEqual(account(before[1], item), first);
  assert.equal(first.name, item.names[0]);
  assert.equal(first.included, true);
  state.set(item.id,first);
  return { item, before, first };
}
export async function update(device, rows, item, patch) {
  const result = await device.call('update', { catalog: rows, id: item.id, patch });
  successful(result);
  mutationEvidence(result, 'PATCH', account(rows,item).updatedAt, 1, item.id);
}
export async function remove(device, rows, item) {
  const result = await device.call('remove', { catalog: rows, id: item.id });
  successful(result);
  mutationEvidence(result, 'DELETE', account(rows,item).updatedAt, 1, item.id);
}
export function advanced(current, first, patch) {
  assert.equal(current.id, first.id);
  assert.equal(current.name, patch.name ?? first.name);
  assert.equal(current.included, patch.included ?? first.included);
  assert.ok(Date.parse(current.updatedAt) > Date.parse(first.updatedAt));
}
export async function absent(devices, item) {
  inventory(devices).delete(item.id);
  for (const rows of await Promise.all(devices.map(device=>catalog(device)))) {
    assert.equal(rows.some(row => row.id === item.id), false);
  }
}
export async function group(code, report, action) {
  try { await action(); report('PASS', code); }
  catch { report('FAIL', code); throw new Error('Account concurrency scenario failed'); }
}

export async function runSequential({ fixture, devices, report }) {
  const [a,b,witness] = devices;
  await group('ACCOUNT_EMPTY_BASELINE', report, async () => {
    for (let i = 0; i < 2; i++) {
      for (const rows of await Promise.all(devices.map(device=>catalog(device)))) assert.deepEqual(rows, []);
    }
  });
  await group('ACCOUNT_STALE_RENAME', report, async () => {
    const { item, before, first } = await newAccount(fixture,devices);
    await update(a,before[0],item,{ name: item.names[1] });
    const current = await sameAccount(devices,item);
    advanced(current,first,{ name: item.names[1] });
    rejected(await b.call('update',{ catalog: before[1], id: item.id, patch: { name: item.names[2] } }));
    await sameAccount(devices,item,current);
    await update(b,await catalog(b),item,{ name: item.names[2] });
    advanced(await sameAccount(devices,item),current,{ name: item.names[2] });
  });
  await group('ACCOUNT_STALE_INCLUSION', report, async () => {
    for (const variant of ['rename-first','inclusion-first','inclusion-conflict']) {
      const { item, before, first } = await newAccount(fixture,devices);
      const firstPatch = variant === 'rename-first' ? { name: item.names[1] } : { included: false };
      const stalePatch = variant === 'inclusion-first' ? { name: item.names[1] } :
        { included: variant === 'inclusion-conflict' };
      await update(a,before[0],item,firstPatch);
      const current = await sameAccount(devices,item);
      advanced(current,first,firstPatch);
      rejected(await b.call('update',{ catalog: before[1], id: item.id, patch: stalePatch }));
      await sameAccount(devices,item,current);
      await update(b,await catalog(b),item,stalePatch);
      advanced(await sameAccount(devices,item),current,stalePatch);
    }
  });
  await group('ACCOUNT_STALE_DELETE', report, async () => {
    for (const variant of ['rename','inclusion']) {
      const { item, before, first } = await newAccount(fixture,devices);
      const patch = variant === 'rename' ? { name: item.names[1] } : { included: false };
      await update(a,before[0],item,patch);
      const current = await sameAccount(devices,item);
      advanced(current,first,patch);
      rejected(await b.call('remove',{ catalog: before[1], id: item.id }));
      await sameAccount(devices,item,current);
      const fresh = await catalog(b);
      await remove(b,fresh,item);
      await absent(devices,item);
      rejected(await a.call('update',{ catalog: before[0], id: item.id, patch: { name: item.names[2] } }));
      await absent(devices,item);
    }
  });
  // The witness must remain empty even while fixtures exist for the primary owner.
  assert.deepEqual(await catalog(witness), []);
}

function deferredCall(device, operation, args) {
  // Attach the rejection handler before waiting at the barrier.
  return Promise.resolve().then(() => device.call(operation,args)).catch(() => ({
    ok: false, kind: 'error', writes: []
  }));
}

export async function runRaces({ fixture, devices, report }) {
  const [a,b,witness] = devices;
  await group('ACCOUNT_CAS_READ_WRITE_RACE', report, async () => {
    for (const variant of ['rename','inclusion','delete']) {
      const { item,before,first } = await newAccount(fixture,devices);
      const method = variant === 'delete' ? 'DELETE' : 'PATCH';
      const operation = variant === 'delete' ? 'remove' : 'update';
      const stalePatch = variant === 'rename' ? { name:item.names[2] } : { included:false };
      const winningPatch = variant === 'rename' ? { included:false } : { name:item.names[1] };
      const ticket = a.arm({ method,id:item.id,revision:first.updatedAt });
      const pending = deferredCall(a,operation,{ catalog:before[0],id:item.id,patch:stalePatch });
      try {
        await ticket.reached();
        await update(b,before[1],item,winningPatch);
        // A is blocked inside its mutation, so read the winner through B only.
        const current = account(await catalog(b,item.id),item);
        advanced(current,first,winningPatch);
        ticket.release();
        rejected(await pending,method,first.updatedAt,item.id);
        ticket.dispose();
        await sameAccount(devices,item,current);
        // A fresh retry must work while preserving the winner's other fields.
        if (variant === 'delete') {
          await remove(a,await catalog(a),item);
          await absent(devices,item);
        } else {
          await update(a,await catalog(a),item,stalePatch);
          advanced(await sameAccount(devices,item),current,stalePatch);
        }
      } finally {
        ticket.cancel();
        await pending;
        ticket.dispose();
      }
    }
  });
  await group('ACCOUNT_COMPETING_MUTATIONS', report, async () => {
    for (const variant of ['rename-inclusion','delete-update']) {
      const { item,before,first } = await newAccount(fixture,devices);
      const opA = variant === 'delete-update' ? 'remove' : 'update';
      const methodA = opA === 'remove' ? 'DELETE' : 'PATCH';
      const patchA = { name:item.names[1] }, patchB = { included:false };
      const gateA = a.arm({ method:methodA,id:item.id,revision:first.updatedAt });
      let gateB, one, two;
      try {
        gateB = b.arm({ method:'PATCH',id:item.id,revision:first.updatedAt });
        one = deferredCall(a,opA,{ catalog:before[0],id:item.id,patch:patchA });
        two = deferredCall(b,'update',{ catalog:before[1],id:item.id,patch:patchB });
        await Promise.all([gateA.reached(),gateB.reached()]);
        gateA.release();
        gateB.release();
        const results = await Promise.all([one,two]);
        assert.equal(results.filter(result=>result.ok).length,1);
        const winner = results[0].ok ? 0 : 1;
        const methods = [methodA,'PATCH'];
        mutationEvidence(results[winner],methods[winner],first.updatedAt,1,item.id);
        rejected(results[1-winner],methods[1-winner],first.updatedAt,item.id);
        if (winner === 0 && opA === 'remove') await absent(devices,item);
        else advanced(await sameAccount(devices,item),first,winner === 0 ? patchA : patchB);
      } finally {
        gateA.cancel();
        gateB?.cancel();
        await Promise.allSettled([one,two].filter(Boolean));
        gateA.dispose();
        gateB?.dispose();
      }
    }
    const { item,before,first } = await newAccount(fixture,devices);
    await update(a,before[0],item,{ name:item.names[1],included:false });
    const intermediate = await sameAccount(devices,item);
    advanced(intermediate,first,{ name:item.names[1],included:false });
    await update(a,await catalog(a),item,{ name:first.name,included:first.included });
    const restored = await sameAccount(devices,item);
    advanced(restored,intermediate,{ name:first.name,included:first.included });
    rejected(await b.call('update',{ catalog:before[1],id:item.id,patch:{ name:item.names[2] } }));
    await sameAccount(devices,item,restored);
  });
  await group('ACCOUNT_WITNESS_ISOLATION',report,async () => {
    const { item,before,first } = await newAccount(fixture,devices);
    const check = async () => {
      assert.deepEqual(await catalog(witness),[]);
      const foreign = await witness.call('foreign',{ id:item.id });
      assert.deepEqual(successful(foreign),[]);
      assert.deepEqual(foreign.writes,[]);
    };
    await check();
    await update(a,before[0],item,{ name:item.names[1],included:false });
    advanced(await sameAccount(devices,item),first,{ name:item.names[1],included:false });
    await check();
    await remove(b,await catalog(b),item);
    await absent(devices,item);
    await check();
  });
}
