#!/usr/bin/env node
// Contrôle de la version publiée, en Chromium invisible et muet : aucune erreur, service worker actif,
// image de partage servie, une mission se lance et avance, le menu Pause commun s'ouvre.
// Usage : node outils/en_ligne.mjs [url] [capture.png]
import { createRequire } from 'module';
import fs from 'fs';
const { chromium } = createRequire('/home/louisrouanet/outils/arx-playwright/package.json')('playwright');
const url = process.argv[2] || 'https://arx-vigilia-custodia-civitatis.vercel.app/';
const exe = fs.readdirSync('/home/louisrouanet/.cache/ms-playwright').filter((d) => d.startsWith('chromium_headless_shell'))[0];
const browser = await chromium.launch({ executablePath: '/home/louisrouanet/.cache/ms-playwright/' + exe + '/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--mute-audio'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
page.on('response', (r) => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
let bad = 0;
const check = (ok, msg) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + msg); if (!ok) bad++; };
await page.addInitScript(() => localStorage.setItem('salle_guide_arx-vigilia-custodia-civitatis', JSON.stringify({ mission: 1, main: 1 })));
await page.goto(url);
await page.waitForFunction(() => window.__vigilia, null, { timeout: 15000 });
check(true, 'page chargée : ' + (await page.title()));
check(await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; }), 'service worker actif');
const og = await page.evaluate(() => document.querySelector('meta[property="og:image"]').content);
check((await page.evaluate(async (u) => (await fetch(u)).status, og)) === 200, 'image de partage ' + og);
const man = await page.evaluate(async () => { const r = await fetch('manifest.webmanifest'); return r.status + ' ' + r.headers.get('content-type'); });
check(/^200 application\/manifest\+json/.test(man), 'manifeste : ' + man);
const swh = await page.evaluate(async () => (await fetch('sw.js')).headers.get('cache-control'));
check(/no-cache/.test(swh || ''), 'sw.js sans cache : ' + swh);
const res = await page.evaluate(async () => {
  const A = window.__vigilia; A.state.players = 1; A.VG.Input.mode = 1; A.startMission(0, { seed: 42 });
  await new Promise((r) => setTimeout(r, 1500));
  return { mode: A.state.mode, t: A.state.G.t, actors: A.state.G.actors.length };
});
check(res.mode === 'play' && res.t > 0.5, 'mission lancée : ' + JSON.stringify(res));
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
check(await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Reprendre' && b.offsetParent)), 'menu Pause commun ouvert par Échap');
if (process.argv[3]) await page.screenshot({ path: process.argv[3] });
await browser.close();
check(errors.length === 0, 'aucune erreur ni réponse 4xx/5xx ' + errors.join(' | '));
process.exit(bad ? 1 : 0);
