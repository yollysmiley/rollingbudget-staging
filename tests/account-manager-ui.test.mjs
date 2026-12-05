import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../rollover-budget-app.html', import.meta.url), 'utf8');
const build = readFileSync(new URL('../scripts/build-staging.mjs', import.meta.url), 'utf8');

test('desktop and mobile use distinct account manager containers', () => {
  assert.match(html, /id="desktopAccountsManager"/);
  assert.match(html, /id="mobileSettingsAccounts"/);
  assert.match(html, /id="mobileSettingsPanel"/);
  assert.match(html, /function renderAccounts\(\)/);
});
test('account manager finishes loading before initial budget render and auth gate reveal', () => {
  const init = html.slice(html.indexOf('async function initApp() {'), html.indexOf('function parseLocalBudgetRecord('));
  const yearLoad = init.lastIndexOf('await loadAllYears();');
  const catalogLoad = init.lastIndexOf('const ready = await initializeAccounts();');
  const render = init.lastIndexOf('render();');
  const reveal = init.lastIndexOf('document.documentElement.classList.add("budget-authenticated");');
  assert.ok(yearLoad >= 0 && yearLoad < catalogLoad && catalogLoad < render && render < reveal);
  assert.match(init, /if \(!ready \|\| currentUser\?\.id !== user\.id\)/);
});
test('browser service modules are published to both staging app routes', () => {
  assert.match(build, /dist\/scripts/);
  assert.match(build, /dist\/app\/scripts/);
  assert.match(html, /import\('\.\/scripts\/account-storage\.mjs'\)/);
});
test('account-aware budget totals are calculated only after accounts load', () => {
  assert.match(html, /const budgetModule = await import\('\.\/scripts\/account-budget\.mjs'\)/);
  assert.match(html, /accountBudgetModule = budgetModule;/);
  const start = html.indexOf('async function initializeAccounts() {');
  const end = html.indexOf('async function runAccountAction(', start);
  const code = html.slice(start, end);
  assert.ok(code.indexOf('const accounts = await service.loadOrSeedAccounts') <
    code.indexOf('accountBudgetModule = budgetModule;'));
  assert.ok(code.indexOf('accountBudgetModule = budgetModule;') <
    code.indexOf('accountReadyOwner = owner;'));
  assert.match(html, /accountBudgetModule\.computeAccountBudget\(db\[yrKey\], budgetAccounts\)/);
  assert.match(html, /accountStatus\('Account changes saved\.'\);\s*render\(\)/);
});

test('account mutation publication and lock release are bound to operation identity and auth epoch', () => {
  const code = html.slice(html.indexOf('async function runAccountAction('), html.indexOf("document.addEventListener('submit'", html.indexOf('async function runAccountAction(')));
  assert.match(code, /const operation = \{ owner, epoch: accountSessionEpoch \}/);
  assert.match(code, /activeAccountMutation === operation && accountSessionMatches\(owner, operation\.epoch\)/);
  assert.equal((code.match(/if \(!isCurrent\(\)\) return;/g) || []).length, 2);
  assert.match(code, /if \(isCurrent\(\)\) \{\s*accountStatus/);
  assert.match(code, /finally \{[\s\S]*if \(activeAccountMutation === operation\) \{\s*activeAccountMutation = null;\s*accountsBusy = false;/);
});
test('auth boundaries invalidate account interactions and pending deletion confirmation', () => {
  const reset = html.slice(html.indexOf('function resetAccountInteraction()'), html.indexOf('function accountSessionMatches('));
  for (const assignment of ['accountSessionEpoch++', 'activeAccountMutation = null', 'accountsBusy = false',
    "accountsMessage = ''", 'accountCreateOpen = false', 'accountCreateIncluded = true', 'accountEditingId = null']) {
    assert.ok(reset.includes(assignment), assignment);
  }
  const auth = html.slice(html.indexOf('supabaseClient.auth.onAuthStateChange('), html.indexOf('document.getElementById("authBtn").textContent = "Sign Out"'));
  assert.equal((auth.match(/resetAccountInteraction\(\)/g) || []).length, 2);
  assert.match(html, /if \(confirmed && accountSessionMatches\(owner, epoch\)\) void runAccountAction\('remove', id\)/);
});

test('account catalog initialization checks the authentication epoch across async boundaries', () => {
  const code = html.slice(html.indexOf('async function initializeAccounts() {'), html.indexOf('async function runAccountAction('));
  const capture = code.indexOf('const epoch = accountSessionEpoch;');
  const guard = 'if (!accountSessionMatches(owner, epoch)) return false;';
  const operations = [
    'const migrationModule = await import(',
    'const accounts = await service.loadOrSeedAccounts',
    'await migrateLoadedIncome();',
    'await preflightExpenseMigration();'
  ];
  const stops = [...operations.slice(1), 'accountReadyOwner = owner;'];
  assert.ok(capture >= 0 && capture < code.indexOf(operations[0]));
  for (let i = 0; i < operations.length; i++) {
    const start = code.indexOf(operations[i]), end = code.indexOf(stops[i]);
    const check = code.indexOf(guard, start);
    assert.ok(start >= 0 && check > start && check < end, operations[i]);
  }
  assert.match(code, /await initializeExpenseCategories\(\);\s*return accountSessionMatches\(owner, epoch\);/);
  assert.match(code, /if \(accountSessionMatches\(owner, epoch\)\) \{\s*accountReadyOwner = null;/);
});
