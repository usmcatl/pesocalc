const fs = require('fs');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync(process.argv[2], 'utf8');
let fail = 0, n = 0;
function eq(got, want, name) { n++; if (got !== want) { fail++; console.log('FAIL', name, '\n   got ', JSON.stringify(got), '\n   want', JSON.stringify(want)); } }
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));

async function open({ loader, storage, ua, standalone, hash } = {}) {
  const errors = [];
  const { VirtualConsole } = require('jsdom');
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e.detail || e.message || e)));
  vc.on('error', e => errors.push(String(e)));
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.test/' + (hash || ''), virtualConsole: vc,
    beforeParse(window) {
      if (storage) for (const k in storage) window.localStorage.setItem(k, storage[k]);
      if (loader) Object.defineProperty(window, '__pesoLoadJson', { value: loader, writable: true });
      if (ua) Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
      if (standalone) Object.defineProperty(window.navigator, 'standalone', { value: true, configurable: true });
    }
  });
  await tick(60);
  const w = dom.window, d = w.document;
  const $ = id => d.getElementById(id);
  const key = label => [...d.querySelectorAll('#keys .key')].find(b => b.textContent.replace('\uFE0E', '') === label);
  const press = (...labels) => labels.forEach(l => key(l).click());
  const tip = pct => [...d.querySelectorAll('#tips .tip')].find(b => b.querySelector('.pct').textContent === pct + '%');
  return { dom, w, d, $, press, tip, errors };
}

(async () => {
  // 1. No rate loader (old browser or blocked): built-in rate, plain warning, typed rate works.
  let p = await open();
  eq(p.errors.length, 0, 'no script errors: ' + p.errors.join(' | '));
  eq(p.d.querySelectorAll('#keys .key').length, 20, '20 keys');
  eq(p.d.querySelectorAll('#tips .tip').length, 4, '4 tip cards');
  eq(p.$('rateLine').textContent, '$1 USD = 19.9047 MXN', 'built-in rate shows');
  eq(p.$('rateSub').textContent, "Couldn't get today's rate. Using Dec 28's. Tap \u270E to type one.", 'plain warning when the rate cannot load');
  eq(p.$('rateSub').className, 'warn', 'warning is amber');
  eq(p.$('totalLine').textContent, '$0.00 MXN', 'starts at zero');

  // The emulator check from the app's session: 250 + 180 with 15% tip at 19.8809 = $494.50 MXN ≈ $24.87 USD
  p.$('rateEdit').click();
  eq(p.$('rateSheet').hidden, false, 'rate sheet opens');
  p.$('rateInput').value = 'abc';
  p.$('rateForm').dispatchEvent(new p.w.Event('submit', { cancelable: true }));
  eq(p.$('rateError').textContent, 'Type the pesos for one dollar, like 19.85.', 'bad rate refused');
  p.$('rateInput').value = '19.8809';
  p.$('rateForm').dispatchEvent(new p.w.Event('submit', { cancelable: true }));
  eq(p.$('rateSheet').hidden, true, 'rate sheet closes');
  eq(p.$('rateLine').textContent, '$1 USD = 19.8809 MXN', 'typed rate shows');
  eq(p.$('rateSub').textContent, 'Rate you typed, just now', 'typed rate labelled');
  p.press('2', '5', '0', '+', '1', '8', '0');
  eq(p.$('exprLine').textContent, '250 + 180', 'expression line');
  eq(p.$('totalLine').textContent, '$430.00 MXN', 'live total');
  eq(p.$('otherLine').textContent, '\u2248 $21.63 USD', 'converted');
  eq(p.tip(15).querySelectorAll('.ln')[0].textContent, '+64.50 tip', 'tip card tip');
  eq(p.tip(15).querySelectorAll('.ln')[1].textContent, '$494.50 MXN', 'tip card total');
  eq(p.tip(15).querySelectorAll('.ln')[2].textContent, '$24.87 USD', 'tip card other');
  p.tip(15).click();
  eq(p.$('totalLine').textContent, '$494.50 MXN', 'total with tip');
  eq(p.$('otherLine').textContent, '\u2248 $24.87 USD', 'converted with tip (matches the app session)');
  eq(p.$('tipLine').textContent, 'Includes 15% tip: $64.50 MXN', 'tip line');
  eq(p.tip(15).getAttribute('aria-pressed'), 'true', 'tip selected');
  eq(p.$('historyBtn').textContent, 'History', 'nothing saved before =');

  // "=" saves one answer with the tip, and writes the result back.
  p.press('=');
  eq(p.$('exprLine').textContent, '430', 'result written back');
  eq(p.$('historyBtn').textContent, 'History \u00B7 1', 'one answer saved');
  p.press('=');
  eq(p.$('historyBtn').textContent, 'History \u00B7 1', '= twice does not save twice');
  let hist = JSON.parse(p.w.localStorage.getItem('pesocalc.history.v1'));
  eq(hist.length, 1, 'history stored');
  eq(hist[0].expr, '250+180', 'stored expression');
  eq(hist[0].tip, 15, 'stored tip');
  eq(Math.round(hist[0].total * 100), 49450, 'stored total');
  // Changing the tip right after "=" updates that answer instead of adding another.
  p.tip(15).click(); p.tip(20).click();
  hist = JSON.parse(p.w.localStorage.getItem('pesocalc.history.v1'));
  eq(hist.length, 1, 'still one answer');
  eq(hist[0].tip, 20, 'answer follows the tip');
  eq(Math.round(hist[0].total * 100), 51600, 'answer total follows the tip');
  eq(p.d.querySelectorAll('#tape .tape-line').length, 1, 'recent answer shows above the total');
  eq(p.d.querySelector('#tape .tape-line').textContent, '250 + 180 + 20% tip = $516.00 MXN  \u2248 $25.95 USD', 'recent answer text');

  // C saves an unsaved sum, then clears sum and tip.
  p.press('C');
  eq(p.$('totalLine').textContent, '$0.00 MXN', 'cleared');
  eq(p.tip(20).getAttribute('aria-pressed'), 'false', 'tip cleared');
  eq(p.$('historyBtn').textContent, 'History \u00B7 1', 'C after = does not save again');
  p.press('2', '\u00D7', '4', '5', '+', '3', '\u00D7', '3', '0');
  eq(p.$('totalLine').textContent, '$180.00 MXN', 'precedence on screen');
  p.press('C');
  eq(p.$('historyBtn').textContent, 'History \u00B7 2', 'C saves an unsaved sum');
  p.press('9', '9', 'C');
  eq(p.$('historyBtn').textContent, 'History \u00B7 2', 'C does not save a lone number');
  p.press('2', '0', '0', '+', '1', '5', '%');
  eq(p.$('totalLine').textContent, '$230.00 MXN', 'typed + 15%');
  p.press('\u232B', '\u232B', '\u232B', '\u232B');
  eq(p.$('exprLine').textContent, '200', 'backspace');
  p.press('C');

  // Entering dollars.
  p.$('modeBtn').click();
  eq(p.$('modeBtn').textContent, 'Entering USD \u00A0\u21C4', 'mode chip');
  p.press('1', '0');
  eq(p.$('totalLine').textContent, '$10.00 USD', 'dollars entered');
  eq(p.$('otherLine').textContent, '\u2248 $198.81 MXN', 'pesos shown');
  p.press('=');
  eq(p.$('historyBtn').textContent, 'History \u00B7 3', '= saves a plain conversion');

  // History sheet: list, reuse, clear with a second tap.
  p.$('historyBtn').click();
  eq(p.$('histSheet').hidden, false, 'history opens');
  let items = [...p.d.querySelectorAll('#histList .hist-item')];
  eq(items.length, 3, 'three answers listed');
  eq(items[0].querySelector('.what').textContent, '10', 'newest first');
  eq(items[0].querySelector('.tot').textContent, '$10.00 USD', 'newest total');
  eq(items[0].querySelector('.oth').textContent, '\u2248 $198.81 MXN', 'newest converted');
  eq(items[2].querySelector('.what').textContent, '250 + 180 + 20% tip', 'oldest text');
  eq(items[2].querySelector('.rt').textContent, 'At $1 USD = 19.8809 MXN, tip $86.00 MXN', 'rate and tip kept with the answer');
  eq(p.$('histCount').textContent, '3 answers', 'count');
  items[2].click();
  eq(p.$('histSheet').hidden, true, 'picking an answer closes history');
  eq(p.$('exprLine').textContent, '430', 'answer loaded');
  eq(p.$('totalLine').textContent, '$516.00 MXN', 'answer total back with its tip and currency');
  p.press('+', '2', '0');
  eq(p.$('totalLine').textContent, '$540.00 MXN', 'carry on from a past answer');

  // 2. Reopen with the same storage: sum, tip, rate and history come back.
  const kept = {};
  for (let i = 0; i < p.w.localStorage.length; i++) { const k = p.w.localStorage.key(i); kept[k] = p.w.localStorage.getItem(k); }
  let q = await open({ storage: kept });
  eq(q.errors.length, 0, 'no script errors on reopen: ' + q.errors.join(' | '));
  eq(q.$('exprLine').textContent, '430 + 20', 'sum restored');
  eq(q.$('totalLine').textContent, '$540.00 MXN', 'total restored');
  eq(q.$('rateLine').textContent, '$1 USD = 19.8809 MXN', 'typed rate kept');
  eq(q.$('rateSub').textContent, 'Rate you typed, just now', 'typed rate is not replaced on open');
  eq(q.$('historyBtn').textContent, 'History \u00B7 3', 'history kept');
  q.$('historyBtn').click();
  q.$('histClear').click();
  eq(q.$('histClear').textContent, 'Tap again to clear', 'clear asks for a second tap');
  eq(q.d.querySelectorAll('#histList .hist-item').length, 3, 'nothing cleared on first tap');
  q.$('histClear').click();
  eq(q.d.querySelectorAll('#histList .hist-item').length, 0, 'cleared on second tap');
  eq(q.w.localStorage.getItem('pesocalc.history.v1'), '[]', 'cleared in storage');

  // 3. With a working rate loader: today's file missing, yesterday's found.
  const asked = [];
  const today = new Date().toISOString().slice(0, 10);
  const yday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  let r = await open({ loader: url => { asked.push(url); return url.includes('@' + yday) ? Promise.resolve({ date: yday, usd: { mxn: 19.85452601 } }) : Promise.reject(new Error('404')); } });
  await tick(80);
  eq(r.errors.length, 0, 'no script errors with loader: ' + r.errors.join(' | '));
  eq(asked.length, 2, 'asked for today, then yesterday');
  eq(asked[0], 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@' + today + '/v1/currencies/usd.min.json', 'first address');
  eq(r.$('rateLine').textContent, '$1 USD = 19.8545 MXN', 'loaded rate shows');
  const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  eq(r.$('rateSub').textContent, 'Daily rate for ' + m[Number(yday.slice(5, 7)) - 1] + ' ' + Number(yday.slice(8)) + ', updated just now', 'rate labelled with its day');
  eq(r.$('rateSub').className, '', 'no warning');
  eq(JSON.parse(r.w.localStorage.getItem('pesocalc.rate.v1')).src, 'live', 'rate saved for next time');
  // A second refresh asks with a new address for files already tried.
  r.$('rateRefresh').click(); await tick(60);
  eq(asked.length, 4, 'refresh asks again');
  eq(/\?r=\d+$/.test(asked[2]), true, 'second try uses a fresh address');
  // On a normal web host the page calls the app's own two rate services first.
  const called = [];
  const fakeFetch = (url) => { called.push(url); return url.includes('open.er-api.com')
    ? Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({}) })
    : Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ amount: 1, base: 'USD', date: '2026-12-29', rates: { MXN: 19.912 } }) }); };
  let f = await open({ loader: () => Promise.reject(new Error('should not be needed')) , storage: null });
  f.w.fetch = fakeFetch; f.$('rateRefresh').click(); await tick(80);
  eq(called.length, 2, 'first service failed, second answered');
  eq(called[0], 'https://open.er-api.com/v6/latest/USD', 'first service is the app\'s first');
  eq(called[1], 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=MXN', 'second service is the app\'s second');
  eq(f.$('rateLine').textContent, '$1 USD = 19.9120 MXN', 'service rate shows');
  eq(f.$('rateSub').textContent, 'Daily rate for Dec 29, updated just now', 'service rate labelled');
  const okFetch = (url) => { called.push(url); return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ result: 'success', time_last_update_unix: 1798502401, rates: { MXN: 19.8545 } }) }); };
  f.w.fetch = okFetch; f.$('rateMain').click(); await tick(80);
  eq(f.$('rateLine').textContent, '$1 USD = 19.8545 MXN', 'first service rate shows');
  eq(/^Daily rate for Dec 2[89], updated just now$/.test(f.$('rateSub').textContent), true, 'first service date read: ' + f.$('rateSub').textContent);
  // Junk from the rate file is refused.
  let j = await open({ loader: () => Promise.resolve({ date: '<b>x</b>', usd: { mxn: '<img src=x>' } }) });
  await tick(80);
  eq(j.$('rateLine').textContent, '$1 USD = 19.9047 MXN', 'junk rate refused');
  eq(j.$('rateSub').className, 'warn', 'warning after junk');
  // Keyboard on a computer.
  const kd = k => j.d.dispatchEvent(new j.w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  ['1', '2', '*', '3', 'Enter'].forEach(kd);
  eq(j.$('exprLine').textContent, '36', 'keyboard works');
  // Home Screen tip: only for iPhone visitors in the browser, and gone for good after the X.
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  eq(j.$('addHint').hidden, true, 'no Home Screen tip on a computer');
  let h = await open({ ua: IPHONE });
  eq(h.errors.length, 0, 'no script errors on iPhone: ' + h.errors.join(' | '));
  eq(h.$('addHint').hidden, false, 'Home Screen tip shows on iPhone');
  eq(/Share/.test(h.$('addHintText').textContent) && /Add to Home Screen/.test(h.$('addHintText').textContent), true, 'tip names Share and Add to Home Screen');
  h.press('7', '+', '8', '=');
  eq(h.$('totalLine').textContent, '$15.00 MXN', 'keypad works with the tip showing');
  h.$('addHintClose').click();
  eq(h.$('addHint').hidden, true, 'tip closes');
  eq(!!h.w.localStorage.getItem('pesocalc.addhint.v1'), true, 'closing is remembered');
  let h2 = await open({ ua: IPHONE, storage: { 'pesocalc.addhint.v1': h.w.localStorage.getItem('pesocalc.addhint.v1') } });
  eq(h2.$('addHint').hidden, true, 'tip stays away after it was closed');
  let h3 = await open({ ua: IPHONE, standalone: true });
  eq(h3.$('addHint').hidden, true, 'no tip when opened from the Home Screen');
  eq(h3.errors.length, 0, 'no script errors from the Home Screen: ' + h3.errors.join(' | '));
  let h4 = await open({ hash: '#addhint' });
  eq(h4.$('addHint').hidden, false, 'tip can be previewed on any device with #addhint');
  // Head tags an iPhone reads when the page is added to the Home Screen.
  const meta = name => { const m = j.d.querySelector('meta[name="' + name + '"]'); return m ? m.getAttribute('content') : null; };
  eq(meta('apple-mobile-web-app-capable'), 'yes', 'opens full screen from the Home Screen');
  eq(meta('apple-mobile-web-app-title'), 'Peso Calc', 'Home Screen name');
  eq(meta('apple-mobile-web-app-status-bar-style'), 'black', 'black status bar');
  eq(/viewport-fit=cover/.test(meta('viewport')), true, 'page reaches the screen edges');
  eq(j.d.querySelector('link[rel="apple-touch-icon"]').getAttribute('href'), 'icon-180.png', 'Home Screen icon');
  console.log(n - fail, 'of', n, 'passed');
  process.exit(fail ? 1 : 0);
})();
