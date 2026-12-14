// Portal check: two blocks, eleven cards, no console error, captures at four widths, slideshow, pictures, keyboard and pad navigation.
// Usage: node outils/portail_controle.mjs <portal folder> <out folder>
import { createRequire } from 'module';
const { chromium } = createRequire('/home/louisrouanet/outils/arx-playwright/package.json')('playwright');
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const portal = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3] || '/tmp/portail-captures');
fs.mkdirSync(out, { recursive: true });
const exe = fs.readdirSync('/home/louisrouanet/.cache/ms-playwright').filter((d) => d.startsWith('chromium_headless_shell'))[0];
const browser = await chromium.launch({ executablePath: '/home/louisrouanet/.cache/ms-playwright/' + exe + '/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--mute-audio'] });
const errors = [];
let bad = 0;
const check = (ok, msg) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + msg); if (!ok) bad++; };

// rows of each block, as "a+b" strings joined by "|"
const ROWS = () => [...document.querySelectorAll('section')].map((sec) => {
  const m = new Map();
  [...sec.querySelectorAll('ul > li')].forEach((li) => { const t = Math.round(li.getBoundingClientRect().top); m.set(t, (m.get(t) || 0) + 1); });
  return [...m.values()].join('+');
}).join('|');
const EXPECT = {
  'grand/complet': '3+3|3+2', 'moyen/complet': '3+3|3+2', 'tablette/complet': '2+2+2|2+2+1', 'mobile/complet': '1+1+1+1+1+1|1+1+1+1+1',
  'grand/compact': '3+3|5', 'moyen/compact': '3+3|4+1', 'tablette/compact': '3+3|3+2'
};

for (const [name, w, h] of [['grand', 1920, 1080], ['moyen', 1280, 800], ['tablette', 820, 1100], ['mobile', 390, 844]]) {
  for (const mode of ['complet', 'compact']) {
    if (name === 'mobile' && mode === 'compact') continue;
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    await ctx.addInitScript((m) => { try { localStorage.setItem('salle_affichage', m); } catch (e) {} }, mode);
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(name + ': ' + m.text()); });
    page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
    await page.goto(pathToFileURL(path.join(portal, 'index.html')).href);
    await page.waitForTimeout(600);
    const n = await page.locator('ul > li').count();
    check(n === 11, `${name}/${mode}: ${n} cartes`);
    check((await page.locator('section').count()) === 2, `${name}/${mode}: deux blocs`);
    const rows = await page.evaluate(ROWS);
    check(rows === EXPECT[name + '/' + mode], `${name}/${mode}: rangées ${rows} (attendu ${EXPECT[name + '/' + mode]})`);
    // the last row of each block is centred under the block
    const centred = await page.evaluate(() => [...document.querySelectorAll('section ul')].every((ul) => {
      const box = ul.getBoundingClientRect();
      const lis = [...ul.children];
      const last_top = Math.round(lis[lis.length - 1].getBoundingClientRect().top);
      const row = lis.filter((li) => Math.round(li.getBoundingClientRect().top) === last_top).map((li) => li.getBoundingClientRect());
      const left = Math.min(...row.map((r) => r.left)), right = Math.max(...row.map((r) => r.right));
      return Math.abs((left + right) / 2 - (box.left + box.right) / 2) < 3;
    }));
    check(centred, `${name}/${mode}: dernière rangée de chaque bloc centrée`);
    const over = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    check(!over, `${name}/${mode}: pas de défilement horizontal`);
    const equal = await page.evaluate(() => { const w = [...document.querySelectorAll('ul > li')].map((li) => Math.round(li.getBoundingClientRect().width)); return Math.max(...w) - Math.min(...w) <= 1; });
    check(equal, `${name}/${mode}: toutes les cartes ont la même largeur`);
    await page.screenshot({ path: path.join(out, `${name}-${mode}.png`), fullPage: true });
    if (name === 'grand' && mode === 'complet') {
      const titles = await page.evaluate(() => [...document.querySelectorAll('.card h3')].map((h) => h.textContent).join(' / '));
      console.log(titles);
      check(titles.split(" / ")[10] === 'Arx Vigilia : Custodia Civitatis', 'Arx Vigilia est la dernière carte, onzième');
      check(await page.evaluate(() => document.querySelectorAll('section')[1].querySelectorAll("li").length === 5), "le bloc 2 compte cinq cartes");
      const src = () => page.evaluate(() => [...document.querySelector('[data-game="arx-vigilia-custodia-civitatis"]').parentElement.querySelectorAll('.art img')].map((i) => i.src.split('/').pop()).join(','));
      await page.locator('[data-game="arx-vigilia-custodia-civitatis"]').scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
      const before = await src();
      await page.waitForTimeout(3600);
      const after = await src();
      check(before !== after, `diaporama de la carte Arx Vigilia : ${before} -> ${after}`);
      const imgs = await page.evaluate(async () => (await Promise.all(Object.keys(window.PHOTOS).map(async (k) => {
        const c = window.PHOTOS[k].length; let ok = 0;
        for (let i = 1; i <= c; i++) {
          ok += await new Promise((res) => { const im = new Image(); im.onload = () => res(im.naturalWidth === 1280 ? 1 : 0); im.onerror = () => res(0); im.src = `img/${k}/${i}.jpg`; });
        }
        return k + ':' + ok + '/' + c;
      }))).join(' '));
      console.log(imgs);
      check(imgs.split(' ').every((e) => e.split(':')[1].split('/')[0] === e.split('/')[1]), 'toutes les photos se chargent (1280 px de large)');
      check(imgs.includes('arx-vigilia-custodia-civitatis:9/9'), 'Arx Vigilia : 9 photos');
      // Présentation sheet of the new game
      await page.locator('[data-game="arx-vigilia-custodia-civitatis"]').click();
      await page.waitForTimeout(300);
      const sheet = await page.evaluate(() => ({ title: document.getElementById('viewer-title').textContent, cap: document.getElementById('caption').textContent, href: document.getElementById('play').href, open: document.getElementById('viewer').open }));
      check(sheet.open && sheet.title === 'Arx Vigilia : Custodia Civitatis' && /\(1\/9\)/.test(sheet.cap) && sheet.href.includes('arx-vigilia-custodia-civitatis.vercel.app'), `fiche Présentation : ${sheet.title} | ${sheet.cap} | ${sheet.href}`);
      await page.screenshot({ path: path.join(out, 'fiche-arx-vigilia.png') });
      await page.keyboard.press('Escape');
      // keyboard: from card 1, Down goes to the card under it, Right wraps in reading order, across the two blocks
      await page.locator('.card').first().focus();
      const focused = () => page.evaluate(() => [...document.querySelectorAll('.card')].indexOf(document.activeElement));
      await page.keyboard.press('ArrowDown'); const d1 = await focused();
      await page.keyboard.press('ArrowDown'); const d2 = await focused();
      await page.keyboard.press('ArrowDown'); const d3 = await focused();
      check(d1 === 3 && d2 === 6 && d3 === 9, `clavier : bas depuis la carte 1 -> ${d1}, ${d2}, ${d3} (attendu 3, 6, 9)`);
      await page.keyboard.press('ArrowUp'); const u1 = await focused();
      check(u1 === 6, `clavier : haut -> ${u1} (attendu 7)`);
      await page.locator('.card').nth(5).focus();
      await page.keyboard.press('ArrowRight');
      check((await focused()) === 6, 'clavier : droite de la carte 6 (dernière du bloc 1) -> première du bloc 2');
    }
    await ctx.close();
  }
}

// simulated pad on the 1280 px layout
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => {
    window.__held = new Set();
    navigator.getGamepads = () => [{ connected: true, id: 'fake', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: window.__held.has(i), value: 0 })) }];
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pad: ' + e.message));
  await page.goto(pathToFileURL(path.join(portal, 'index.html')).href);
  await page.waitForTimeout(500);
  const focused = () => page.evaluate(() => [...document.querySelectorAll('.card')].indexOf(document.activeElement));
  const tap = async (b) => { await page.evaluate((x) => window.__held.add(x), b); await page.waitForTimeout(80); await page.evaluate((x) => window.__held.delete(x), b); await page.waitForTimeout(80); };
  await page.waitForTimeout(200);
  await tap(15); const r = await focused();
  await tap(13); const d = await focused();
  await tap(13); const d2 = await focused();
  check(r === 1 && d === 4 && d2 === 7, `manette : droite -> ${r}, bas -> ${d}, bas -> ${d2} (attendu 1, 4, 7)`);
  await tap(3);
  check(await page.evaluate(() => document.getElementById('viewer').open), 'manette : Y ouvre la Présentation');
  await tap(1);
  check(!(await page.evaluate(() => document.getElementById('viewer').open)), 'manette : B ferme la Présentation');
  await ctx.close();
}
await browser.close();
check(errors.length === 0, 'aucune erreur console ' + errors.join(' | '));
process.exit(bad ? 1 : 0);
