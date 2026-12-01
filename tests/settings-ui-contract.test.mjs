import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../rollover-budget-app.html', import.meta.url), 'utf8');
const build = readFileSync(new URL('../scripts/build-staging.mjs', import.meta.url), 'utf8');
const css = readFileSync(new URL('../styles/settings.css', import.meta.url), 'utf8');
const mobile = html.split('<section id="mobileSettingsPanel"')[1]?.split('</section>')[0] ?? '';
const header = html.split('<header>')[1]?.split('</header>')[0] ?? '';
const panel = html.split('<section id="desktopSettingsPanel"')[1]?.split('</section>')[0] ?? '';
const toolbar = html.split('<section class="budget-year-toolbar"')[1]?.split('</section>')[0] ?? '';

test('desktop header retains auth and four primary navigation routes', () => {
  for (const id of ['desktopSettingsButton', 'desktopBudgetButton', 'desktopRecurringButton', 'authBtn']) {
    assert.match(header, new RegExp('id="' + id + '"'));
  }
  assert.match(header, /aria-label="Primary navigation"/);
  assert.doesNotMatch(header, /id="desktopPlanButton"|id="activeYearSelect"/);
});

test('year selection is not a Settings submenu and is accessible beside the budget', () => {
  assert.match(toolbar, /id="activeYearSelect"/);
  assert.match(toolbar, /id="mobileActiveYearSelect"/);
  assert.doesNotMatch(panel, /settingsYears|Budget Years|activeYearSelect|data-settings-section="years"|createNewYear/);
  assert.doesNotMatch(panel + mobile, /activeYearSelect|mobileActiveYearSelect|Budget Years/);
  assert.doesNotMatch(html, /onclick="createNewYear\(\)"/);
  for (const id of ['settingsAccounts', 'settingsAutomation', 'settingsProfile', 'autoRollToggle']) {
    assert.match(panel, new RegExp('id="' + id + '"'));
  }
});

test('desktop Settings remains reversible and mobile views own independent controls', () => {
  assert.match(html, /function setDesktopSettings\(open\)/);
  assert.match(html, /function showDesktopPage\(page\)/);
  assert.match(html, /id="mobileSettingsPanel"[\s\S]*id="mobileAutoRollToggle"/);
  assert.match(html, /desktop-settings-open/);
  assert.match(html, /function syncMobileSettingsControls\(\)/);
  assert.match(html, /setDesktopSettings\(false\)/);
});

test('desktop Settings selects exactly one of three sections', () => {
  for (const section of ['accounts', 'automation', 'security']) {
    assert.match(panel, new RegExp('data-settings-section="' + section + '"'));
  }
  assert.doesNotMatch(panel, /href="#settings/);
  for (const id of ['settingsAutomation', 'settingsProfile']) {
    assert.match(panel, new RegExp('id="' + id + '" hidden'));
  }
  assert.match(html, /function showSettingsSection\(section\)/);
  assert.match(html, /panel\.hidden = key !== section/);
});

test('mobile Settings menu and detail remain separate from the year toolbar', () => {
  assert.match(html, /id="mobileSettingsMenu"/);
  assert.match(html, /id="mobileSettingsDetail" hidden/);
  for (const section of ['accounts','automation','security']) {
    assert.match(html, new RegExp('data-mobile-settings-section="' + section + '"'));
  }
  assert.doesNotMatch(html, /data-mobile-settings-section="years"/);
  assert.match(html, /function showMobileSettingsSection\(section\)/);
  assert.match(html, /Back to Settings/);
});

test('mobile Settings keeps distinct rollover controls and no years section', () => {
  assert.match(mobile, /id="mobileAutoRollToggle"/);
  assert.match(mobile, /Rollover &amp; Automation/);
  assert.match(mobile, /Profile &amp; Security/);
  assert.doesNotMatch(mobile, /data-mobile-settings-section="years"|mobileSettingsControls/);
});

test('responsive year controls share state but never move DOM controls between views', () => {
  const sync = html.split('function syncMobileSettingsControls()')[1]?.split('async function setAutoCascade')[0] ?? '';
  assert.match(sync, /\['activeYearSelect', 'mobileActiveYearSelect'\]/);
  assert.match(sync, /select\.replaceChildren/);
  assert.match(sync, /select\.value = activeYear/);
  assert.match(sync, /toggle\.checked/);
  assert.doesNotMatch(sync, /cloneNode\(|appendChild\(/);
  assert.match(html, /async function setAutoCascade\(enabled\)/);
});

test('year toolbar is styled responsively and Settings CSS is deployed', () => {
  assert.match(html, /styles\/settings\.css/);
  assert.match(build, /dist\/app\/styles\/settings\.css/);
  assert.match(css, /budget-year-picker-mobile/);
  assert.match(css, /@media\(max-width:768px\)/);
  assert.match(css, /@media\(min-width:769px\)/);
});

test('recurring navigation remains separate from automation Settings', () => {
  const automation = panel.split('id="settingsAutomation"')[1]?.split('id="settingsProfile"')[0] ?? '';
  assert.match(automation, /id="autoRollToggle"/);
  assert.doesNotMatch(automation, /openRecurringModal\(\)/);
  assert.match(html, /id="desktopRecurringButton"/);
  assert.match(html, /data-mobile-action="recurring"/);
});
