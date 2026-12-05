import assert from 'node:assert/strict';

export function successful(result) {
  assert.equal(result.ok, true, 'Expected successful account service operation');
  return result.value;
}
export async function catalog(device) {
  const result = await device.call('load');
  const rows = successful(result);
  assert.deepEqual(result.writes, []);
  assert.ok(Array.isArray(rows));
  return rows;
}
export function account(rows, fixture) {
  const found = rows.filter(row => row.id === fixture.id);
  assert.equal(found.length, 1);
  assert.ok(Number.isFinite(Date.parse(found[0].updatedAt)));
  return found[0];
}
export async function sameAccount(devices, fixture, expected) {
  const rows = await Promise.all(devices.slice(0,2).map(catalog));
  const current = account(rows[0], fixture);
  assert.deepEqual(account(rows[1], fixture), current);
  if (expected) assert.deepEqual(current, expected);
  return current;
}
export function mutationEvidence(result, method, expectedRevision, count) {
  assert.equal(result.writes.length, 1);
  const write = result.writes[0];
  assert.equal(write.method, method);
  assert.equal(write.revision, expectedRevision);
  assert.ok(write.status >= 200 && write.status < 300);
  assert.equal(write.count, count);
}
export function rejected(result, method = null, revision = null) {
  assert.equal(result.ok, false);
  assert.equal(result.kind, 'conflict');
  if (method) mutationEvidence(result, method, revision, 0);
  else assert.deepEqual(result.writes, []);
}
export async function newAccount(fixture, devices) {
  const item = await fixture.seed();
  await Promise.all(devices.map(device => device.allow(item)));
  const before = await Promise.all(devices.slice(0,2).map(catalog));
  const first = account(before[0], item);
  assert.deepEqual(account(before[1], item), first);
  assert.equal(first.name, item.names[0]);
  assert.equal(first.included, true);
  return { item, before, first };
}
export async function update(device, rows, item, patch) {
  const result = await device.call('update', { catalog: rows, id: item.id, patch });
  successful(result);
  mutationEvidence(result, 'PATCH', account(rows,item).updatedAt, 1);
}
export async function remove(device, rows, item) {
  const result = await device.call('remove', { catalog: rows, id: item.id });
  successful(result);
  mutationEvidence(result, 'DELETE', account(rows,item).updatedAt, 1);
}
export function advanced(current, first, patch) {
  assert.equal(current.id, first.id);
  assert.equal(current.name, patch.name ?? first.name);
  assert.equal(current.included, patch.included ?? first.included);
  assert.ok(Date.parse(current.updatedAt) > Date.parse(first.updatedAt));
}
export async function absent(devices, item) {
  for (const rows of await Promise.all(devices.map(catalog))) {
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
      for (const rows of await Promise.all(devices.map(catalog))) assert.deepEqual(rows, []);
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
