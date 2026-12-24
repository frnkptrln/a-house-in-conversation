const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(__dirname, '..');
const pages = [
  ['/', '#threshold[data-state="house"]'],
  ['/rooms/conversation/', '#work[data-scene="running"]'],
  ...['colour', 'garden', 'listening', 'window', 'machine']
    .map(room => [`/rooms/${room}/`, '#room[data-state="running"]']),
  ['/rooms/afterimage/', '#room[data-state="performance"]'],
  ['/rooms/archive/', '#room[data-state="empty"]']
];
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.png': 'image/png' };

(async () => {
  const server = http.createServer(async (request, response) => {
    try {
      let name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (name.endsWith('/')) name += 'index.html';
      const file = path.resolve(root, '.' + name);
      if (!file.startsWith(root + path.sep)) throw new Error('outside root');
      response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
      response.end(await fs.readFile(file));
    } catch {
      response.statusCode = 404;
      response.end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  let checks = 0;
  try {
    browser = await chromium.launch({ headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
      args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const origin = `http://127.0.0.1:${server.address().port}`;

    async function check(url, values, action, blocked = false, mobile = false) {
      const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } :
        { width: 1366, height: 900 }, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('response', response => {
        if (response.status() >= 400 && ['document', 'script', 'stylesheet', 'media', 'image']
          .includes(response.request().resourceType())) errors.push(`${response.status()}: ${response.url()}`);
      });
      await page.addInitScript(({ values, blocked }) => {
        for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
        if (blocked) Object.defineProperty(window, 'localStorage', { get() {
          throw new DOMException('Storage disabled for this test', 'SecurityError');
        } });
      }, { values, blocked });
      try {
        await page.goto(origin + url, { waitUntil: 'domcontentloaded' });
        await action(page);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.deepEqual(errors, [], `${url}, blocked=${blocked}`);
        checks++;
      } finally { await context.close(); }
    }

    for (const raw of ['null', '[]', 'false', '42', '"old"', '{']) {
      await check('/', { 'house-room-visits': raw }, async page => {
        await page.locator('#enter').click();
        await page.locator('#threshold[data-state="house"]').waitFor();
        assert.equal(await page.evaluate(() => localStorage.getItem('house-room-visits')), raw);
      });
    }

    // Every original entrance must work with malformed memory and with storage
    // disabled. These checks enter the scores, rather than fast-forwarding them.
    for (const [url, state] of pages) {
      for (const blocked of [false, true]) {
        await check(url, { 'house-room-visits': 'null', 'house-archive': '{"seen":[],"pool":[null]}' },
          async page => {
            await page.locator('#enter').click();
            await page.locator(state).waitFor();
          }, blocked, blocked);
      }
    }

    const visits = JSON.stringify({ conversation: 1000, garden: 2000, futureRoom: 42 });
    const seed = '[1,3,5,7]';
    await check('/', { 'house-room-visits': visits, 'house-seed': seed }, async page => {
      assert.equal(await page.locator('.room.visited').count(), 2);
      assert.equal(await page.evaluate(() => localStorage.getItem('house-room-visits')), visits);
      assert.equal(await page.evaluate(() => localStorage.getItem('house-seed')), seed);
    });
    await check('/rooms/machine/', { 'house-room-visits': visits, 'house-seed': seed }, async page => {
      await page.locator('#enter').click();
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('house-room-visits')));
      assert.equal(saved.conversation, 1000);
      assert.equal(saved.garden, 2000);
      assert.equal(saved.futureRoom, 42);
      assert.ok(Number.isFinite(saved.machine));
      assert.equal(await page.evaluate(() => localStorage.getItem('house-seed')), seed);
    });
    // Drive the room's own frame loop through twelve catches. In each, one note
    // is struck without sounding, and it is the note the room names.
    await check('/rooms/machine/', {}, async page => {
      await page.locator('#enter').click();
      await page.locator('#room[data-state="running"]').waitFor();
      const catches = await page.evaluate(() => {
        cancelAnimationFrame(animationFrame);
        const request = window.requestAnimationFrame;
        window.requestAnimationFrame = () => 0;
        let sounded = false;
        audio = { strike() { sounded = true; }, tick() {} };
        const strike = fire;
        const catches = [];
        let current = null;
        fire = index => {
          sounded = false;
          strike(index);
          if (current && !sounded) current.silent.push(index + 1);
        };
        for (let since = 0; since < SLIP_EVERY * 13; since += 1000 / 60) {
          if (slipNow(startedAt + since) > 0) {
            if (!current) catches.push(current = { silent: [] });
          } else current = null;
          frame(startedAt + since);
          if (slip > .5) current.named = Number(status.textContent.match(/Note (\d)/)?.[1]);
        }
        window.requestAnimationFrame = request;
        return catches;
      });
      assert.equal(catches.length, 12);
      for (const { silent, named } of catches) assert.deepEqual(silent, [named]);
      for (let index = 1; index < catches.length; index++) {
        assert.notEqual(catches[index].named, catches[index - 1].named);
      }
    });
    for (const raw of ['null', '[]']) {
      await check('/rooms/machine/', { 'house-room-visits': raw }, async page => {
        await page.locator('#enter').click();
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('house-room-visits')));
        assert.ok(Number.isFinite(saved.machine));
        assert.equal(Array.isArray(saved), false);
      });
    }

    const seven = { conversation: 1, garden: 2, colour: 3, listening: 4, afterimage: 5, window: 6, archive: 7 };
    await check('/#rooms', { 'house-room-visits': JSON.stringify(seven) }, async page => {
      await page.waitForLoadState('load');
      assert.equal(await page.locator('.room:focus').count(), 0);
      assert.equal(await page.locator('.room.visited').count(), 7);
      assert.equal(await page.locator('#leave').isHidden(), true);

      // Playwright disables the back/forward cache. A 204 keeps the departing
      // document alive so we can replay the browser's restore notification.
      await page.route('**/rooms/machine/', route => route.fulfill({ status: 204 }));
      async function restore(raw, notes) {
        await Promise.all([page.waitForResponse('**/rooms/machine/'), page.locator('.room-machine').click()]);
        assert.equal(await page.locator('#threshold').getAttribute('data-state'), 'leaving');
        await page.evaluate(({ raw, notes }) => {
          dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
          localStorage.setItem('house-room-visits', raw);
          localStorage.setItem('house-seed', notes);
          dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
        }, { raw, notes });
        assert.equal(await page.locator('#threshold').getAttribute('data-state'), 'house');
        assert.equal(await page.locator('#sound').getAttribute('aria-pressed'), 'true');
        assert.equal(await page.evaluate(() => localStorage.getItem('house-room-visits')), raw);
        assert.equal(await page.evaluate(() => localStorage.getItem('house-seed')), notes);
      }

      await restore(JSON.stringify({ ...seven, machine: 8 }, null, 2), '[1, 3, 5, 7]');
      assert.equal(await page.locator('.room.visited').count(), 8);
      assert.equal(await page.locator('#leave').isVisible(), true);
      assert.match(await page.locator('#house-status').textContent(), /^8 rooms.*seed has been altered.*can be left/);
      await page.locator('#leave').click();
      await page.locator('#stay:focus').waitFor();
      await page.keyboard.press('Shift+Tab');
      assert.equal(await page.locator('#rooms :focus').count(), 0);
      await page.locator('#stay').click();
      assert.equal(await page.locator('#leave:focus').count(), 1);

      await restore('{ }', 'null');
      assert.equal(await page.locator('.room.visited').count(), 0);
      assert.equal(await page.locator('#leave').isHidden(), true);
      assert.match(await page.locator('#house-status').textContent(), /^Eight rooms are open\.( Time has moved the seed\.)?$/);
    });

    for (const [room, blocked, motion] of [
      ['garden', false, 'no-preference'],
      ['window', true, 'no-preference'],
      ['window', true, 'reduce']
    ]) {
      await check(`/rooms/${room}/`, {}, async page => {
        await page.emulateMedia({ reducedMotion: motion });
        await page.locator('.house-nav a[href$="#rooms"]').click();
        await page.waitForURL(origin + '/#rooms');
        await page.locator(`.room-${room}:focus`).waitFor();
        assert.equal(await page.locator('#sound').textContent(), 'listen');
        assert.equal(await page.evaluate(() => returning?.name), motion === 'reduce' ? undefined : room);
        await page.reload();
        assert.equal(await page.evaluate(() => returning), null);
      }, blocked, blocked);
    }

    const fragment = { r: 'conversation', f: 1, s: 0.4 };
    const store = { seen: { conversation: 1000 }, pool: [fragment, null, false, {},
      { r: 'constructor', f: 0, s: 1 }, { r: 'conversation', f: -1, s: 1 },
      { r: 'conversation', f: 3, s: 1 }, { r: 'conversation', f: 0.5, s: 1 },
      { r: 'conversation', f: 0, s: '0.5' }, { r: 'conversation', f: 0, s: 0.12 },
      { r: 'conversation', f: 0, s: 2 }] };
    await check('/rooms/archive/', { 'house-room-visits': '{"conversation":1000}',
      'house-archive': JSON.stringify(store), 'house-seed': seed }, async page => {
      assert.equal(await page.evaluate(() => localStorage.getItem('house-archive')), JSON.stringify(store));
      await page.locator('#enter').click();
      await page.locator('#room[data-state="reading"]').waitFor();
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('house-archive'))),
        { seen: { conversation: 1000 }, pool: [fragment] });
      assert.equal(await page.evaluate(() => localStorage.getItem('house-seed')), seed);
    });
    await check('/rooms/archive/', { 'house-room-visits': '{"conversation":1000}',
      'house-archive': '{"seen":[],"pool":[null]}' }, async page => {
      await page.locator('#enter').click();
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('house-archive')));
      assert.deepEqual(saved.seen, { conversation: 1000 });
      assert.equal(saved.pool.length, 3);
      assert.ok(saved.pool.every(fragment => fragment.r === 'conversation' && fragment.s === 1));
    });
    console.log(`${checks} browser cases passed: threshold, eight entrances, returns, malformed/blocked storage, preserved visits/seed/archive.`);
  } finally {
    if (browser) await browser.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
