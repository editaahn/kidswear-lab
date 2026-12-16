const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const root = path.join(__dirname, '..');
const readConfig = name => JSON.parse(fs.readFileSync(path.join(root, 'config', name), 'utf8'));

// Match complete letters/numbers so size 90 cannot match 190 or SKU X1 match X10.
function token(value) {
  if (typeof value !== 'string' || !value.trim()) throw Error('Missing product identifier or option');
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const left = /^\d/u.test(value) ? '(?<!\\d)' : /^\p{L}/u.test(value) ? '(?<![\\p{L}\\p{N}])' : '';
  const right = /[\p{L}\p{N}]$/u.test(value) ? '(?![\\p{L}\\p{N}])' : '';
  return new RegExp(left + escaped + right, 'u');
}

async function selectField(page, step, label, survey = []) {
  const scope = step.scope ? page.locator(step.scope) : page;
  if (step.openButton) await scope.getByRole('button', {name: step.openButton, exact: true}).click();
  if (step.control === 'button') {
    const option = name => scope.getByRole('button', {name, exact: true});
    const target = option(label);
    await target.waitFor({state: 'visible'});
    const states = {};
    for (const name of survey) {
      const other = option(name);
      if (await other.count() === 1 && await other.isVisible()) {
        states[name] = await other.isEnabled() ? 'enabled' : 'disabled';
      }
    }
    if (!await target.isEnabled()) return {disabled: true, states};
    await target.click();
    return {disabled: false, states};
  }
  if (step.control === 'select') {
    const select = scope.locator(step.selector);
    await select.waitFor({state: 'visible'});
    const option = select.getByRole('option', {name: label, exact: true, includeHidden: true});
    await option.waitFor({state: 'attached'});
    if (!await select.isEnabled()) throw Error('Option menu unavailable');
    if (!await option.isEnabled()) return {disabled: true};
    await select.selectOption({label});
    return {disabled: false};
  }
  throw Error('Unsupported option control: ' + step.control);
}

async function readVariant(page, store, target, surveySizes = []) {
  const fields = new Set([...store.identityFields, ...store.steps.map(step => step.field)]);
  for (const field of ['sku', 'color', 'size']) {
    if (!fields.has(field)) throw Error('Missing verification rule for ' + field);
    token(target[field]);
  }
  const identity = store.identitySelector
    ? await page.locator(store.identitySelector).innerText()
    : await page.title();
  for (const field of store.identityFields) {
    if (!token(target[field]).test(identity)) throw Error('Product identity mismatch: ' + field);
  }

  let row = page.locator(store.selectedRow);
  const extra = {};
  for (const step of store.steps) {
    const label = target.labels?.[step.field] ?? target[step.field];
    const pattern = token(label);
    const survey = step.field === 'size' ? surveySizes : [];
    const choice = await selectField(page, step, label, survey);
    if (survey.length && choice.states) extra.sizes = choice.states;
    if (choice.disabled) {
      return {...extra, availability: 'selection_disabled', disabled_field: step.field, price_krw: null};
    }
    row = row.filter({hasText: pattern});
  }

  await row.waitFor({state: 'visible'});
  const quantity = store.quantityInput
    ? row.locator(store.quantityInput)
    : row.getByRole('spinbutton');
  if (await quantity.inputValue() !== '1') throw Error('Selected quantity differs from one');
  const price = store.priceSelector ? row.locator(store.priceSelector) : row;
  const text = await price.innerText();
  const amounts = [...text.matchAll(/(?<![\d,.+-])(\d{1,3}(?:,\d{3})+|\d+)\s*원/g)];
  if (amounts.length !== 1) throw Error('Selected unit price ambiguous');
  const priceKrw = Number(amounts[0][1].replaceAll(',', ''));
  if (!Number.isSafeInteger(priceKrw) || priceKrw <= 0) throw Error('Invalid price');
  return {...extra, availability: 'selectable_displayed', price_krw: priceKrw, quantity_selected: 1};
}

async function observe(page, store, target, surveySizes) {
  try {
    const url = new URL(target.url);
    if (url.origin !== store.origin || url.protocol !== 'https:') throw Error('Unexpected store URL');
    const response = await page.goto(url.href, {waitUntil: 'domcontentloaded', timeout: 30000});
    if (response?.status() !== 200 || page.url() !== url.href) {
      throw Error('Unexpected product page (HTTP ' + response?.status() + ')');
    }
    return await readVariant(page, store, target, surveySizes);
  } catch (error) {
    return {availability: 'unknown', price_krw: null, error: error.message.slice(0, 600)};
  }
}

async function run(id, history = path.join(root, 'data/browser/history.jsonl'), surveySizes = []) {
  const target = readConfig('browser_targets.json')[id];
  if (!target || !target.store) throw Error('Unknown target: ' + id);
  const store = readConfig('browser_stores.json')[target.store];
  if (!store) throw Error('Unknown store: ' + target.store);
  if (!store.steps) throw Error('HTTP-only target. Run python3 scripts/watch_offers.py ' + id);
  let browser, observation;
  try {
    browser = await chromium.launch({channel: 'chrome', chromiumSandbox: true});
    const page = await browser.newPage({userAgent: 'KidswearPoC-Diagnostic/1.0', locale: 'ko-KR'});
    page.setDefaultTimeout(12000);
    observation = await observe(page, store, target, surveySizes);
  } catch (error) {
    observation = {availability: 'unknown', price_krw: null, error: error.message.slice(0, 600)};
  } finally {
    if (browser) await browser.close();
  }
  const {store: storeId, url, sku, color, size} = target;
  const record = {at: new Date().toISOString(), target: id, store: storeId, url, sku, color, size, ...observation};
  fs.mkdirSync(path.dirname(history), {recursive: true});
  fs.appendFileSync(history, JSON.stringify(record) + '\n');
  console.log(JSON.stringify(record));
  if (observation.availability === 'unknown') process.exitCode = 1;
}

module.exports = {observe, run};
if (require.main === module) {
  run(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
}
