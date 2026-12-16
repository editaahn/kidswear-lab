const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const {observe} = require('../scripts/probe_browser.cjs');

let browser;
before(async () => { browser = await chromium.launch({channel: 'chrome', chromiumSandbox: true}); });
after(async () => { await browser?.close(); });

const store = {
  origin: 'https://fixture.invalid', identitySelector: 'h1', identityFields: ['sku'],
  steps: [
    {field: 'color', control: 'select', selector: '#color'},
    {field: 'size', control: 'select', selector: '#size'}
  ],
  selectedRow: '#selected', priceSelector: '.amount'
};
const target = {url: store.origin + '/product', sku: 'XY-71', color: '블루', size: '100'};
const fixture = `
  <h1>티셔츠 XY-71</h1><div>정상가 70,000원</div>
  <select id="color" onchange="document.querySelector('#size').hidden = false">
    <option>선택</option><option>블루</option>
  </select>
  <select id="size" hidden onchange="document.querySelector('#selected').hidden = false">
    <option>선택</option><option disabled>90</option><option>100</option>
  </select>
  <div hidden id="selected">블루 / 100 <input type="number" value="1">
    <span class="amount">52,300원</span>
  </div>`;

async function check(html, profile = store, product = target, status = 200) {
  const page = await browser.newPage();
  try {
    page.setDefaultTimeout(800);
    await page.route('**/*', route => route.fulfill({status, contentType: 'text/html; charset=utf-8', body: html}));
    return await observe(page, profile, product);
  } finally {
    await page.close();
  }
}

test('two dependent select menus yield the variant price, independent of the page price', async () => {
  assert.deepEqual(await check(fixture), {availability: 'selectable_displayed', quantity_selected: 1, price_krw: 52300});
});
test('a disabled option and a missing option produce distinct observations', async () => {
  assert.equal((await check(fixture, store, {...target, size: '90'})).availability, 'selection_disabled');
  assert.equal((await check(fixture, store, {...target, size: '110'})).availability, 'unknown');
});
test('wrong SKU, wrong row, quantity, ambiguous price and missing product produce unknown', async () => {
  for (const html of [fixture.replace('XY-71', 'XY-710'), fixture.replace('블루 / 100', '블루 / 1100'),
    fixture.replace('value="1"', 'value="2"'), fixture.replace('52,300원', '52,300원 60,000원')]) {
    assert.equal((await check(html)).availability, 'unknown');
  }
  assert.equal((await check(fixture, store, target, 404)).availability, 'unknown');
});
test('button-based store profile works with another SKU, color and size', async () => {
  const profile = require('../config/browser_stores.json')['digital-ak'];
  const product = {url: profile.origin + '/fixture', sku: 'AB-12', color: '핑크', size: '110', labels: {size: '110(36M)'}};
  const html = `<title>AB-12 핑크</title><button onclick="document.querySelector('#size').hidden=false">사이즈</button>
    <button id="size" hidden onclick="document.querySelector('section').hidden=false">110(36M)</button>
    <div class="gds_wrap"><section option-role="select-area" hidden>사이즈110(36M) <input type="number" value="1">18,000원</section></div><div option-role="select-area">110(36M) 99,000원</div>`;
  assert.equal((await check(html, profile, product)).price_krw, 18000);
});
