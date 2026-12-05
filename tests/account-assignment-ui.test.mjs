import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../rollover-budget-app.html', import.meta.url), 'utf8');

test('each expense and debt entry supports account reassignment', () => {
  for (const type of ['fixed', 'variable', 'loans', 'creditCards']) {
    assert.ok(html.includes('accountPicker("'+type+'"') || html.includes("accountPicker('"+type+"'"));
  }
  for (const prefix of ['newFix','newVar','newLoan','newCc','newInc']) {
    assert.match(html, new RegExp('id="'+prefix+'Account" data-new-entry-account'));
  }
});
test('income keeps historical values and offers only account-based new income', () => {
  assert.doesNotMatch(html, /id="newIncCpm"/);
  assert.doesNotMatch(html, /id="newIncUsaa"/);
  assert.match(html, /id="newIncAmount"/);
  assert.match(html, /income\.push\(\{ name, accountId: accountId \|\| null, amount \}\)/);
});
test('recurring rule items carry account identity across categories', () => {
  assert.match(html, /const accountId = r\.accountId \|\| r\.acct \|\| null/);
  assert.match(html, /accountId: get\('account'\) \|\| null, frequency, active: true/);
  assert.match(html, /const owner = currentUser\.id, selectedYear = activeYear/);
  assert.match(html, /recurringAppService\.createRecurringRule\(supabaseClient, owner/);
  assert.match(html, /if \(currentUser\?\.id !== owner\) return;/);
  assert.match(html, /refreshAccountSelectors\(\);/);
});
test('account selectors reject IDs absent from authenticated account list', () => {
  assert.match(html, /accountId && !budgetAccounts\.some\(a => a\.id === accountId\)/);
});

test('legacy income migrates before rendering without a manual split action', () => {
  assert.match(html, /async function migrateLoadedIncome\(\)/);
  assert.match(html, /await migrateLoadedIncome\(\)/);
  assert.doesNotMatch(html, /function splitLegacyIncome\(/);
  assert.doesNotMatch(html, /Split income/);
});
test('account selection is shown for every recurring category', () => {
  assert.match(html, /function toggleRecFields\(\)\{document\.querySelectorAll/);
  assert.match(html, /group\.style\.display="grid"/);
});
test('secondary authenticated load gates the previous owner and waits for the incoming catalog before rendering', () => {
  const start = html.indexOf('const switchingTo = session.user.id;');
  const end = html.indexOf('document.getElementById("authBtn").textContent', start);
  assert.ok(start >= 0 && end > start);
  const code = html.slice(start, end);
  const yearLoad = code.indexOf('await loadAllYears();');
  const catalogLoad = code.indexOf('const ready = await initializeAccounts();');
  const render = code.indexOf('render();', catalogLoad);
  const reveal = code.indexOf('document.documentElement.classList.add("budget-authenticated");', render);
  assert.ok(yearLoad >= 0 && yearLoad < catalogLoad && catalogLoad < render && render < reveal);
  assert.match(code, /document\.documentElement\.classList\.remove\("budget-authenticated"\)/);
  const reset = code.indexOf('resetAccountInteraction();');
  const epoch = code.indexOf('const switchingEpoch = accountSessionEpoch;');
  const gate = code.indexOf('document.documentElement.classList.remove("budget-authenticated");');
  const verify = code.indexOf('const verified = await supabaseClient.auth.getUser();');
  const guard = 'if (!accountSessionMatches(switchingTo, switchingEpoch)) return;';
  assert.ok(gate >= 0 && gate < reset && reset < epoch && epoch < verify);
  assert.equal(code.split(guard).length - 1, 3);
  for (const [after, before] of [[verify, yearLoad], [yearLoad, catalogLoad], [catalogLoad, render]]) {
    const position = code.indexOf(guard, after);
    assert.ok(position > after && position < before, 'session guard must follow each asynchronous load');
  }
  assert.match(code, /if \(verified\.error \|\| verified\.data\.user\?\.id !== switchingTo\)/);
  const sessionGuard = html.slice(html.indexOf('function accountSessionMatches('), html.indexOf('function accountStatus('));
  assert.match(sessionGuard, /return currentUser\?\.id === owner && accountSessionEpoch === epoch;/);
  assert.match(code, /if \(!ready\) \{[\s\S]*?return;\s*\}/);
});

test('income form uses column-aligned labels and a distinct stacked mobile layout', () => {
  assert.match(html, /class="add-row income-add-row"/);
  for (const field of ['Source', 'Amount', 'Account']) assert.ok(html.includes('<span>' + field + '</span>'));
  assert.match(html, /\.add-row\.income-add-row \{ display: grid/);
  assert.match(html, /\.add-row\.income-add-row \{ grid-template-columns: 1fr/);
  assert.doesNotMatch(html, /<label>Account <select id="newIncAccount"/);
});
