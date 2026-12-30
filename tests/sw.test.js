// Checks the offline helper (sw.js) with stand-ins for the browser's cache and network.
// Run: node tests/sw.test.js sw.js
const fs = require('fs');
const vm = require('vm');
const src = fs.readFileSync(process.argv[2], 'utf8');
let fail = 0, n = 0;
function eq(got, want, name) { n++; if (got !== want) { fail++; console.log('FAIL', name, '\n   got ', JSON.stringify(got), '\n   want', JSON.stringify(want)); } }
const ORIGIN = 'https://site.test';
const BASE = ORIGIN + '/pesocalc/';
const abs = u => new URL(typeof u === 'string' ? u : u.url, BASE).href;
const noQuery = u => { const x = new URL(u); x.search = ''; return x.href; };

function world({ network }) {
  const stores = {};
  const handlers = {};
  const log = { fetched: [], skipped: 0, claimed: 0 };
  const cacheFor = name => {
    const m = (stores[name] = stores[name] || new Map());
    return {
      addAll: list => Promise.all(list.map(u => network(abs(u)).then(r => { if (!r.ok) throw new Error('bad'); m.set(abs(u), r); }))),
      put: (req, res) => { m.set(abs(req), res); return Promise.resolve(); },
      match: (req, opt) => {
        const want = abs(req);
        for (const [k, v] of m) if (k === want || (opt && opt.ignoreSearch && noQuery(k) === noQuery(want))) return Promise.resolve(v);
        return Promise.resolve(undefined);
      }
    };
  };
  const ctx = {
    URL, Promise, Error, setTimeout, clearTimeout,
    self: {
      location: { origin: ORIGIN },
      addEventListener: (t, f) => { handlers[t] = f; },
      skipWaiting: () => { log.skipped++; return Promise.resolve(); },
      clients: { claim: () => { log.claimed++; return Promise.resolve(); } }
    },
    caches: {
      open: name => Promise.resolve(cacheFor(name)),
      keys: () => Promise.resolve(Object.keys(stores)),
      delete: name => { delete stores[name]; return Promise.resolve(true); }
    },
    fetch: req => { log.fetched.push(abs(req)); return network(abs(req)); }
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const fire = (type, extra) => {
    let waited, answer;
    handlers[type](Object.assign({ waitUntil: p => { waited = p; }, respondWith: p => { answer = p; } }, extra));
    return { waited, answer };
  };
  const get = (url, mode) => fire('fetch', { request: { url: abs(url), method: 'GET', mode: mode || 'no-cors' } }).answer;
  return { stores, log, fire, get, ctx };
}
const res = (body, ok = true) => ({ ok, body, clone() { return res(body, ok); } });

(async () => {
  // Online: install saves the page and icons, old Peso Calc copies go, other sites' caches stay.
  let online = true, slow = false;
  const network = url => {
    if (!online) return Promise.reject(new Error('offline'));
    if (slow) return new Promise(r => setTimeout(() => r(res('late ' + url)), 200));
    return Promise.resolve(res('net ' + url));
  };
  const w = world({ network });
  w.stores['pesocalc-v0'] = new Map([['x', res('old')]]);
  w.stores['another-site'] = new Map([['y', res('theirs')]]);
  await w.fire('install').waited;
  eq(Object.keys(w.stores).includes('pesocalc-v1'), true, 'install opens the cache');
  eq(w.stores['pesocalc-v1'].has(BASE), true, 'page saved at install');
  eq(w.stores['pesocalc-v1'].has(BASE + 'icon-180.png'), true, 'icon saved at install');
  eq(w.log.skipped, 1, 'new helper takes over at once');
  await w.fire('activate').waited;
  eq('pesocalc-v0' in w.stores, false, 'older Peso Calc copy removed');
  eq('another-site' in w.stores, true, 'another site\'s cache left alone');
  eq(w.log.claimed, 1, 'open pages are served straight away');

  // Online: the network answer wins and refreshes the saved copy.
  let r = await w.get(BASE, 'navigate');
  eq(r.body, 'net ' + BASE, 'online: fresh page from the network');
  // Requests to other sites (the rate services) and non-GET requests are not touched.
  eq(w.get('https://open.er-api.com/v6/latest/USD'), undefined, 'rate request left to the network');
  eq(w.fire('fetch', { request: { url: BASE, method: 'POST', mode: 'cors' } }).answer, undefined, 'non-GET left alone');
  // A missing file passes through and is not saved.
  const w404 = world({ network: url => Promise.resolve(res('nope', false)) });
  r = await w404.get(BASE + 'missing.png');
  eq(r.ok, false, 'missing file passes through');
  await new Promise(x => setTimeout(x, 10));
  eq(!!(w404.stores['pesocalc-v1'] && w404.stores['pesocalc-v1'].has(BASE + 'missing.png')), false, 'missing file not saved');

  // Offline: the saved copy answers, also for the page with a query or index.html.
  online = false;
  r = await w.get(BASE, 'navigate');
  eq(r.body, 'net ' + BASE, 'offline: saved page');
  r = await w.get(BASE + '?x=1', 'navigate');
  eq(r.body, 'net ' + BASE, 'offline: saved page despite a query');
  r = await w.get(BASE + 'index.html', 'navigate');
  eq(r.body, 'net ' + BASE, 'offline: index.html falls back to the saved page');
  r = await w.get(BASE + 'icon-180.png');
  eq(r.body, 'net ' + BASE + 'icon-180.png', 'offline: saved icon');
  let failed = false;
  await w.get(BASE + 'never-seen.png').catch(() => { failed = true; });
  eq(failed, true, 'offline: a file never saved fails like any network error');

  // Slow network: the saved copy answers after the wait instead of hanging.
  online = true; slow = true;
  w.ctx.WAIT_MS = 30;
  vm.runInContext('WAIT_MS = 30;', w.ctx);
  const t0 = Date.now();
  r = await w.get(BASE, 'navigate');
  eq(r.body, 'net ' + BASE, 'slow network: saved page used');
  eq(Date.now() - t0 < 150, true, 'slow network: did not wait for the late answer');
  await new Promise(x => setTimeout(x, 260));
  r = await w.stores['pesocalc-v1'].get(BASE);
  eq(r.body, 'late ' + BASE, 'the late answer still refreshes the saved copy');
  // Slow network and nothing saved: wait for the network.
  r = await w.get(BASE + 'fresh.png');
  eq(r.body, 'late ' + BASE + 'fresh.png', 'slow network, nothing saved: waits for the network');

  console.log(n - fail, 'of', n, 'passed');
  process.exit(fail ? 1 : 0);
})();
