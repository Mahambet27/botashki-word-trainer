const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const { chromium } = require('@playwright/test');
const root = path.join(__dirname, '..');
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'c1-words.js'), 'utf8'), context);
const words = context.window.C1_WORDS;

test('all 300 source entries, definitions and topic hierarchy are preserved', () => {
  const source = fs.readFileSync(path.join(root, 'data/c1-source.txt'), 'utf8');
  const entries = source.split(/\r?\n/).map(line => line.trim().replace(/^•\s*/, '')).filter(line => line.includes(' — '));
  assert.equal(entries.length, 300);
  assert.equal(words.length, entries.length);
  assert.equal(new Set(words.map(w => w.id)).size, 300);
  assert.equal(new Set(words.map(w => w.topic)).size, 21);
  words.forEach((word, i) => {
    assert.equal(`${word.word} — ${word.meaning}`, entries[i]);
    for (const key of ['russian', 'explanation', 'example']) assert.ok(word[key]?.trim(), `${word.word}: ${key}`);
    assert.match(word.russian, /[а-яё]/i);
    assert.match(word.explanation, /[а-яё]/i);
  });
  for (const topic of ['Happiness', 'Sadness', 'Anger']) {
    assert.equal(words.filter(w => w.topic === topic).length, 12);
    assert.equal(new Set(words.filter(w => w.topic === topic).map(w => w.subtopic)).size, 3);
  }
  assert.equal(words.filter(w => w.topic === 'Vocabulary of movement').length, 30);
  assert.equal(words.filter(w => w.word === 'wire').length, 2);
});

test('browser: cards, filters, navigation, isolated progress, auth and old courses', async () => {
  const server = http.createServer((req, res) => {
    const name = req.url === '/' ? 'index.html' : req.url.slice(1).split('?')[0];
    if (!/^[a-z0-9.-]+$/i.test(name)) { res.writeHead(404).end(); return; }
    const file = path.join(root, name);
    if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript; charset=utf-8' : name.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/html; charset=utf-8');
    res.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // Test the existing RPC integration without touching real users or the database.
    await page.route('https://cdn.jsdelivr.net/**', route => route.fulfill({ contentType: 'text/javascript', body: `window.supabase = {createClient: () => ({rpc: async (name, args) => { window.lastRpc = name; return {data: {success:true, user:{id: args.p_phone, phone:args.p_phone, name:'Test'}}}; }})};` }));
    const url = `http://127.0.0.1:${server.address().port}`;
    await page.goto(url);
    const click = selector => page.locator(selector).click();
    const text = selector => page.locator(selector).textContent();
    await page.locator('#loginPhone').fill('70000000001');
    await page.locator('#loginPassword').fill('test-only');
    await click('#loginForm button');
    await page.locator('#welcomeScreen.active').waitFor();
    assert.equal(await page.evaluate(() => window.lastRpc), 'login_app_user');
    await click('#startBtn');
    await click('#c1Open');
    assert.equal(await text('#c1Total'), '300');
    assert.equal(await text('#c1Word'), 'life and times');
    await click('#c1Card');
    assert.equal(await page.locator('#c1Card').getAttribute('aria-pressed'), 'true');
    assert.match(await text('#c1-explanation'), /Жизненный путь/);
    await page.locator('#c1Card').press('Enter');
    assert.equal(await page.locator('#c1Card').getAttribute('aria-pressed'), 'false');
    await click('#c1Next');
    assert.equal(await text('#c1Word'), 'odds and ends');
    await click('#c1Prev');
    assert.equal(await text('#c1Word'), 'life and times');
    await click('#c1Learned');
    assert.equal(await text('#c1LearnedCount'), '1');
    await page.reload(); await click('#c1Open');
    assert.equal(await text('#c1LearnedCount'), '1');
    await page.locator('#c1Topic').selectOption('Happiness / Mild happiness');
    assert.equal(await text('#c1Total'), '4');
    await click('[data-c1-mode="random"]');
    const first = await text('#c1Word');
    await click('#c1Next'); const second = await text('#c1Word');
    assert.notEqual(first, second);
    await click('#c1Prev'); assert.equal(await text('#c1Word'), first);
    const seen = new Set();
    for (let i = 0; i < 4; i++) { seen.add(await text('#c1Word')); await click('#c1Next'); }
    assert.equal(seen.size, 4);
    await page.locator('#c1Topic').selectOption('ALL');
    await page.locator('#c1Search').fill('покалывание');
    assert.equal(await text('#c1Total'), '1');
    assert.equal(await text('#c1Word'), 'pins and needles');
    await page.locator('#c1Search').fill('zzzzzz-no-match');
    assert.equal(await text('#c1Total'), '0');
    assert.equal(await page.locator('#c1Learned').isDisabled(), true);
    await page.locator('#c1Search').fill('');
    await click('[data-c1-mode="order"]');
    await click('#c1ListToggle');
    assert.equal(await page.locator('.c1-list-item').count(), 300);
    await page.locator('.c1-list-item').last().click();
    assert.equal(await text('#c1Word'), 'swagger');
    await click('#c1ListToggle');
    // Switching accounts must clear in-memory and stored course progress.
    await page.evaluate(() => saveUser({ id: 'second-user', phone: '70000000002', name: 'Second' }));
    assert.equal(await text('#c1LearnedCount'), '0');
    assert.equal(await text('#c1Word'), 'life and times');
    await click('#c1Learned'); await click('#c1Learned');
    assert.equal(await text('#c1LearnedCount'), '0');
    await page.evaluate(() => saveUser({ id: '70000000001', phone: '70000000001', name: 'First' }));
    assert.match(await text('#c1Overall'), /1 из 300/);
    assert.equal(await text('#c1Word'), 'swagger');
    // Existing trainers and navigation still work.
    await click('#c1Screen [data-back-home]');
    await click('[data-course="english"]');
    assert.ok((await text('#word')).length > 0);
    await click('#card');
    assert.equal(await page.locator('#card').evaluate(el => el.classList.contains('open')), true);
    await click('#englishScreen [data-back-home]');
    await click('[data-course="chinese"]');
    assert.ok((await text('#chHanzi')).length > 0);
    await click('#chineseScreen [data-back-home]');
    await click('#c1Open');
    // Longest entries must fit at narrow widths in every palette and both themes.
    await page.setViewportSize({ width: 360, height: 800 });
    await page.locator('#c1Search').fill('scare the living daylights');
    await click('#c1Card');
    for (const theme of ['light', 'dark']) for (const color of ['blue', 'pink', 'purple', 'green']) {
      await page.evaluate(({theme, color}) => applyTheme(theme, color), {theme, color});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${theme}/${color} overflow`);
      assert.equal(await page.locator('#c1Back').evaluate(el => el.scrollHeight <= el.clientHeight + 2), true);
    }
    fs.mkdirSync(path.join(root, 'test-results'), {recursive: true});
    await page.screenshot({path: path.join(root, 'test-results/c1-mobile.png'), fullPage: true});
    await page.setViewportSize({width: 1280, height: 1000});
    await page.evaluate(() => applyTheme('light', 'blue'));
    await page.screenshot({path: path.join(root, 'test-results/c1-desktop.png'), fullPage: true});
    await click('#c1Screen [data-back-home]');
    await click('#logoutBtn');
    await page.locator('#authScreen.active').waitFor();
    await click('[data-auth-tab="register"]');
    await page.locator('#registerName').fill('Test');
    await page.locator('#registerPhone').fill('70000000003');
    await page.locator('#registerPassword').fill('test-only');
    await page.locator('#registerRecoveryWord').fill('test-only');
    await click('#registerForm button');
    await page.locator('#welcomeScreen.active').waitFor();
    assert.equal(await page.evaluate(() => window.lastRpc), 'register_app_user');
    await click('#startBtn'); await click('#logoutBtn');
    await click('[data-auth-tab="reset"]');
    await page.locator('#resetPhone').fill('70000000003');
    await page.locator('#resetRecoveryWord').fill('test-only');
    await page.locator('#resetNewPassword').fill('test-new');
    await click('#resetForm button');
    await page.waitForFunction(() => window.lastRpc === 'reset_app_password');
    assert.deepEqual(errors, []);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
