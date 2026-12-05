import { expect } from '@playwright/test';

// These helpers operate only on the existing per-page, credential-free Supabase double.
export async function seedConcurrencyAccount(page, withSecondOwner = false) {
  await expect.poll(() => page.evaluate(() => ({ accounts: budgetAccounts.length,
    savedYears: Object.keys(JSON.parse(sessionStorage.getItem('__mock_cloud_budget_rows') || '{}')).length
  }))).toEqual({ accounts: 0, savedYears: 0 });
  await page.evaluate(second => {
    const rows = [{ user_id: currentUser.id, id: 'concurrency-a', name: 'Original checking',
      included: true, updated_at: '2026-11-01T00:00:00.000Z' }];
    if (second) rows.push({ user_id: 'browser-test-other-owner', id: 'concurrency-b',
      name: 'Independent checking', included: true, updated_at: '2026-11-01T00:00:00.000Z' });
    sessionStorage.setItem('__mock_account_rows', JSON.stringify(rows));
  }, withSecondOwner);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/budget-authenticated/);
  await expect.poll(() => page.evaluate(() => budgetAccounts.map(a => a.id))).toEqual(['concurrency-a']);
}

export async function staleAccountRecovery(page, { openManager, manager, status, action, confirmRemove }) {
  await seedConcurrencyAccount(page);
  await openManager();
  const row = manager.locator('[data-account-id="concurrency-a"].account-manager-row');
  await expect(row).toContainText('Original checking');
  const readRows = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('__mock_account_rows')));
  await page.evaluate(() => {
    const rows = JSON.parse(sessionStorage.getItem('__mock_account_rows'));
    Object.assign(rows[0], { name: 'Remote checking', included: false, updated_at: '2026-11-02T00:00:00.000Z' });
    sessionStorage.setItem('__mock_account_rows', JSON.stringify(rows));
  });
  const remote = await readRows();
  async function submit(retry) {
    if (action === 'rename') {
      await row.locator('[data-account-action="rename"]').click();
      const form = row.locator('[data-account-rename-form]');
      await form.locator('input[name="accountName"]').fill('Retry checking');
      await form.locator('button[type="submit"]').click();
    } else if (action === 'included') {
      const checkbox = row.locator('[data-account-action="included"]');
      if (retry) {
        await expect(checkbox).not.toBeChecked();
        await checkbox.check();
      } else {
        await expect(checkbox).toBeChecked();
        // A rejected toggle restores the original state; click once.
        await checkbox.click();
      }
    } else {
      await confirmRemove();
      await row.locator('[data-account-action="remove"]').click();
    }
  }
  await submit(false);
  await expect(status).toContainText('Account changed on another device');
  await expect(status).toContainText('reload accounts');
  expect(await readRows()).toEqual(remote);
  if (action === 'included') await expect(row.locator('[data-account-action="included"]')).toBeChecked();
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/budget-authenticated/);
  await openManager();
  await expect(row).toContainText('Remote checking');
  await expect(row.locator('[data-account-action="included"]')).not.toBeChecked();
  await submit(true);
  await expect(status).toContainText('Account changes saved.');
  if (action === 'remove') {
    await expect(row).toHaveCount(0);
    expect(await readRows()).toEqual([]);
  } else {
    const expected = { ...remote[0], name: action === 'rename' ? 'Retry checking' : 'Remote checking',
      included: action === 'included' };
    const rows = await readRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({ ...expected, updated_at: rows[0].updated_at });
    expect(Date.parse(rows[0].updated_at)).toBeGreaterThan(Date.parse(remote[0].updated_at));
    await expect(row).toContainText(expected.name);
    if (expected.included) await expect(row.locator('[data-account-action="included"]')).toBeChecked();
    else await expect(row.locator('[data-account-action="included"]')).not.toBeChecked();
  }
}

// Hold a committed or rejected mock response under A, then switch through
// the real auth callback. B must never receive A's catalog or status.
export async function switchDuringAccountMutation(page, action, outcome = 'committed', assertReady) {
  await seedConcurrencyAccount(page, true);
  try {
    await page.evaluate(({ action, outcome }) => {
      const originalFrom = supabaseClient.from;
      window.__originalAccountMutationFrom = originalFrom;
      supabaseClient.from = table => {
        const query = originalFrom.call(supabaseClient, table);
        if (table !== 'budget_accounts') return query;
        const method = action === 'remove' ? 'delete' : 'update';
        const original = query[method].bind(query);
        query[method] = (...args) => {
          const mutation = original(...args);
          const select = mutation.select.bind(mutation);
          mutation.select = (...fields) => {
            // A zero-row CAS response is a rejected mutation, not a transport error.
            const response = outcome === 'rejected' ? { data: [], error: null } : select(...fields);
            return new Promise((resolve, reject) => {
              let released = false;
              window.__releaseAccountMutation = () => {
                if (released) return;
                released = true;
                Promise.resolve(response).then(resolve, reject);
              };
            });
          };
          return mutation;
        };
        return query;
      };
      window.__pendingAccountMutation = runAccountAction(action, 'concurrency-a',
        action === 'rename' ? 'A renamed checking' : false);
    }, { action, outcome });
    await expect.poll(() => page.evaluate(() => Boolean(window.__releaseAccountMutation))).toBe(true);
    await page.evaluate(() => window.__mockSwitchAuthUser({
      id: 'browser-test-other-owner', email: 'other-owner@example.invalid'
    }));
    await expect(page.locator('html')).toHaveClass(/budget-authenticated/);
    await expect.poll(() => page.evaluate(() => ({
      owner: currentUser?.id, ready: accountReadyOwner, ids: budgetAccounts.map(a => a.id)
    }))).toEqual({ owner: 'browser-test-other-owner', ready: 'browser-test-other-owner', ids: ['concurrency-b'] });
    await page.evaluate(async () => {
      window.__releaseAccountMutation();
      await window.__pendingAccountMutation;
    });
    expect(await page.evaluate(() => ({
      owner: currentUser?.id, ready: accountReadyOwner,
      accounts: budgetAccounts.map(a => [a.id, a.name, a.included]),
      message: accountsMessage, busy: accountsBusy
    }))).toEqual({ owner: 'browser-test-other-owner', ready: 'browser-test-other-owner',
      accounts: [['concurrency-b', 'Independent checking', true]], message: '', busy: false });
    const rows = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__mock_account_rows')));
    const b = rows.find(a => a.id === 'concurrency-b');
    expect(b).toEqual({ user_id: 'browser-test-other-owner', id: 'concurrency-b', name: 'Independent checking',
      included: true, updated_at: '2026-11-01T00:00:00.000Z' });
    const a = rows.find(a => a.id === 'concurrency-a');
    if (outcome === 'rejected') {
      expect(a).toEqual({ user_id: 'browser-test-owner', id: 'concurrency-a', name: 'Original checking',
        included: true, updated_at: '2026-11-01T00:00:00.000Z' });
    } else if (action === 'remove') expect(a).toBeUndefined();
    else {
      expect(a.name).toBe(action === 'rename' ? 'A renamed checking' : 'Original checking');
      expect(a.included).toBe(action === 'rename');
      expect(Date.parse(a.updated_at)).toBeGreaterThan(Date.parse('2026-11-01T00:00:00.000Z'));
    }
    // Check already-rendered controls before navigation can mask stale state.
    if (assertReady) await assertReady();
  } finally {
    await page.evaluate(async () => {
      try {
        window.__releaseAccountMutation?.();
        if (window.__releaseAccountMutation) await window.__pendingAccountMutation;
      } finally {
        if (window.__originalAccountMutationFrom) supabaseClient.from = window.__originalAccountMutationFrom;
        delete window.__originalAccountMutationFrom;
        delete window.__releaseAccountMutation;
        delete window.__pendingAccountMutation;
      }
    });
  }
}
