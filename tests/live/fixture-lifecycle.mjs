import assert from 'node:assert/strict';
import { requiredSettings, logoutAccepted, verifiedCleanupSession, shouldLogoutOriginalSession,
  assertOwnedAccountFixture, assertOwnedRecurringFixture, assertOwnedBudgetFixture,
  cleanupFixtureSteps, checkEmptyReleaseOwner, checkEmptyFixtureRead, fixtureRoles,
  assertDistinctFixtureOwners, credentialForRole, mayCleanupFixture } from './safety.mjs';

// Shared by protected browser hooks and credential-free lifecycle regressions.
export function createFixtureLifecycle({ url, year, run, env, transport, recordFailure }) {
  const URL = url;
  const YEAR = year;
  const RUN = run;
  const FIXTURE_ACCOUNT_ID = 'integration-' + RUN;
  let settings;
  let accounts = [];
  let sessionsByRole;
  let eligibleOwners;
  let fixtureWriteOwners;
  let uiLoggedOutOwners;
  let releaseFixtures;

  async function request(path, session, method = 'GET', body) {
    const response = await transport(URL + path, {
      method,
      headers: {
        apikey: settings.STAGING_PUBLISHABLE_KEY,
        Authorization: 'Bearer ' + session.access_token,
        'Content-Type': 'application/json',
        Prefer: 'return=representation'
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch {}
    return { ok: response.ok, status: response.status, data };
  }

  async function api(path, session, method = 'GET', body) {
    const result = await request(path, session, method, body);
    if (!result.ok) throw new Error('Staging API request failed with status ' + result.status);
    return result.data;
  }

  function yearPath(userId, year = YEAR) {
    return '/rest/v1/budget_ui_years?select=user_id,year,budget_data,updated_at&user_id=eq.' +
      encodeURIComponent(userId) + '&year=eq.' + year;
  }

  async function rows(account, year = YEAR) {
    return api(yearPath(account.user.id, year), account);
  }

  function fixture(label) {
    const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return {
      autoCascade: true,
      recurringRules: [],
      integrationRun: RUN,
      months: names.map((name, index) => ({
        code: name.slice(0, 3).toUpperCase(),
        name,
        recordedLeftover: 0,
        income: index === 0 ? [{ name: label, amount: 100, accountId: FIXTURE_ACCOUNT_ID }] : [],
        fixed: [],
        variable: [],
        creditCards: [],
        loans: []
      }))
    };
  }

  async function seed(account, label) {
    if (!accounts.includes(account) || !eligibleOwners.has(account.user.id)) throw new Error('Fixture owner not authorized for setup');
    fixtureWriteOwners.add(account.user.id);
    const inserted = await api('/rest/v1/budget_accounts', account, 'POST', {
      id: FIXTURE_ACCOUNT_ID, user_id: account.user.id, name: 'Integration account ' + RUN, included: true
    });
    assert.equal(inserted[0].id, FIXTURE_ACCOUNT_ID);
    const result = await api('/rest/v1/budget_ui_years', account, 'POST', {
      user_id: account.user.id,
      year: YEAR,
      budget_data: fixture(label),
      updated_at: new Date().toISOString()
    });
    assert.equal(result[0].user_id, account.user.id);
    assert.equal(result[0].year, YEAR);
  }

  async function cleanup(account, letter) {
    // UI logout revokes the original access token; obtain a new owner-verified session for fixture cleanup.
    let owner;
    try {
      const response = await transport(URL + '/auth/v1/token?grant_type=password', {
        method: 'POST',
        headers: { apikey: settings.STAGING_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(credentialForRole(settings, letter)),
        signal: AbortSignal.timeout(20000)
      });
      if (!response.ok) throw new Error('Fixture cleanup sign-in failed');
      owner = await response.json();
      await verifiedCleanupSession(account, async () => owner);
      const accountPath = '/rest/v1/budget_accounts?select=id,user_id,name,updated_at&user_id=eq.' +
        encodeURIComponent(owner.user.id) + '&id=eq.' + encodeURIComponent(FIXTURE_ACCOUNT_ID);
      const scope = releaseFixtures.get(owner.user.id);
      const years = [...new Set([YEAR, ...(scope?.years || [])])];
      const steps = years.map(year => ({
        code: 'BUDGET_CLEANUP',
        run: async () => {
          const existing = await rows(owner, year);
          if (existing.length > 1) throw new Error('Unexpected duplicate budget fixture');
          if (existing.length) {
            const row = existing[0];
            assertOwnedBudgetFixture(row, owner.user.id, year, RUN);
            const deleted = await api(yearPath(owner.user.id, year) +
              '&budget_data->>integrationRun=eq.' + encodeURIComponent(RUN) +
              '&updated_at=eq.' + encodeURIComponent(row.updated_at), owner, 'DELETE');
            assert.equal((deleted).length, 1);
            assertOwnedBudgetFixture(deleted[0], owner.user.id, year, RUN);
          }
          assert.equal((await rows(owner, year)).length, 0);
        }
      }));
      if (scope) steps.push({
        code: 'RULE_CLEANUP',
        run: async () => {
          const rulePath = releaseRulePath(owner.user.id, scope.name);
          const rules = await api(rulePath, owner);
          if (rules.length > 1) throw new Error('Unexpected duplicate release rules; refusing cleanup');
          for (const rule of rules) {
            assertOwnedRecurringFixture(rule, owner.user.id, scope.name, RUN, scope.id);
            const deleted = await api(rulePath + '&id=eq.' + encodeURIComponent(rule.id), owner, 'DELETE');
            assert.equal((deleted).length, 1);
            assertOwnedRecurringFixture(deleted[0], owner.user.id, scope.name, RUN, rule.id);
          }
          assert.equal((await api(rulePath, owner)).length, 0);
        }
      });
      // Account removal is dependent on successful cleanup of every budget/rule.
      // The database's foreign keys remain the final protection for other references.
      const failures = await cleanupFixtureSteps(steps, async () => {
        const ownedAccounts = await api(accountPath, owner);
        if (ownedAccounts.length > 1) throw new Error('Unexpected duplicate integration accounts; refusing cleanup');
        if (ownedAccounts.length) {
          const row = ownedAccounts[0];
          assertOwnedAccountFixture(row, FIXTURE_ACCOUNT_ID, owner.user.id, RUN);
          if (!row.updated_at) throw new Error('Account revision missing; refusing cleanup');
          const deleted = await api(accountPath + '&name=eq.' + encodeURIComponent(row.name) +
            '&updated_at=eq.' + encodeURIComponent(row.updated_at), owner, 'DELETE');
          assert.equal((deleted).length, 1);
          assertOwnedAccountFixture(deleted[0], FIXTURE_ACCOUNT_ID, owner.user.id, RUN);
        }
        assert.equal((await api(accountPath, owner)).length, 0);
      });
      if (failures.length) throw new Error('Fixture cleanup incomplete: ' + failures.join(', '));
      if (letter === 'C') {
        await checkEmptyReleaseOwner(table => api('/rest/v1/' + table +
          '?select=user_id&user_id=eq.' + encodeURIComponent(owner.user.id), owner), recordFailure);
      }
    } finally {
      if (owner?.access_token) {
        const result = await request('/auth/v1/logout?scope=local', owner, 'POST');
        if (!logoutAccepted(result.status, result.data)) throw new Error('Cleanup session logout failed');
      }
    }
  }

  async function beforeEach(title) {
    accounts = [];
    sessionsByRole = new Map();
    eligibleOwners = new Set();
    fixtureWriteOwners = new Set();
    uiLoggedOutOwners = new Set();
    releaseFixtures = new Map();
    try {
      const roles = fixtureRoles(title);
      settings = requiredSettings(env, roles.includes('C'));
      // A/B are identity witnesses only during release tests.
      for (const role of roles.includes('C') ? ['A', 'B', 'C'] : roles) {
        const result = await transport(URL + '/auth/v1/token?grant_type=password', {
          method: 'POST',
          headers: { apikey: settings.STAGING_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify(credentialForRole(settings, role)),
          signal: AbortSignal.timeout(20000)
        });
        if (!result.ok) throw new Error('Staging test account sign-in failed');
        const session = await result.json();
        if (session?.access_token) sessionsByRole.set(role, session);
        if (!session?.user?.id || !session.access_token || !session.refresh_token) {
          throw new Error('Invalid staging test session');
        }
      }
      assertDistinctFixtureOwners(sessionsByRole);
      accounts = roles.map(role => sessionsByRole.get(role));
    } catch {
      recordFailure('FIXTURE_AUTH_FAILED');
      throw new Error('Dedicated fixture authentication failed');
    }
    for (const account of accounts) {
      await checkEmptyFixtureRead(() => rows(account), 'FIXTURE_YEARS_NOT_EMPTY', recordFailure);
    }
    for (const account of accounts) eligibleOwners.add(account.user.id);
  }

  async function afterEach() {
    const failures = [];
    for (const [role, account] of sessionsByRole.entries()) {
      if (mayCleanupFixture(account, accounts, eligibleOwners, fixtureWriteOwners)) {
        try { await cleanup(account, role); }
        catch { failures.push('fixture cleanup'); }
      }
      if (shouldLogoutOriginalSession(uiLoggedOutOwners, account.user?.id)) {
        try {
          const result = await request('/auth/v1/logout?scope=local', account, 'POST');
          if (!logoutAccepted(result.status, result.data)) failures.push('original session logout');
        } catch { failures.push('original session logout'); }
      }
    }
    if (failures.length) {
      recordFailure('FIXTURE_CLEANUP_FAILED');
      throw new Error('Staging cleanup failed');
    }
  }

  function releaseRulePath(owner, name) {
    return '/rest/v1/budget_recurring_rules?select=id,user_id,name,start_date,end_date,frequency,amount&user_id=eq.' +
      encodeURIComponent(owner) + '&name=eq.' + encodeURIComponent(name);
  }

  async function seedReleaseYears(account, year, next, name) {
    if (!accounts.includes(account) || !eligibleOwners.has(account.user.id) || account !== sessionsByRole.get('C')) {
      throw new Error('Release fixture owner not authorized');
    }
    // Global rules can affect saved years: refuse any nonempty dedicated owner.
    await checkEmptyReleaseOwner(table => api('/rest/v1/' + table +
      '?select=user_id&user_id=eq.' + encodeURIComponent(account.user.id), account), recordFailure);
    const scope = { years: [year, next], name, id: null };
    releaseFixtures.set(account.user.id, scope);
    fixtureWriteOwners.add(account.user.id);
    try {
      const inserted = await api('/rest/v1/budget_accounts', account, 'POST', {
        id: FIXTURE_ACCOUNT_ID, user_id: account.user.id, name: 'Integration account ' + RUN, included: true
      });
      assertOwnedAccountFixture(inserted[0], FIXTURE_ACCOUNT_ID, account.user.id, RUN);
      for (const savedYear of scope.years) {
        const budget = fixture('RELEASE-' + RUN);
        budget.months[0].income = [];
        if (savedYear === year) budget.months[11].income = [
          { name: 'December fixture ' + RUN, amount: 500, accountId: FIXTURE_ACCOUNT_ID }
        ];
        await api('/rest/v1/budget_ui_years', account, 'POST', {
          user_id: account.user.id, year: savedYear, budget_data: budget, updated_at: new Date().toISOString()
        });
      }
    } catch {
      recordFailure('FIXTURE_SETUP_FAILED');
      throw new Error('Release fixture creation failed');
    }
    return scope;
  }
  return { beforeEach, afterEach, seed, seedReleaseYears, rows, api, request, releaseRulePath,
    get accounts() { return accounts; },
    get releaseOwner() { return sessionsByRole.get('C'); },
    markUiLogout(owner) { uiLoggedOutOwners.add(owner); }
  };
}
