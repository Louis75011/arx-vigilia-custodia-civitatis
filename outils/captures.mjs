#!/usr/bin/env node
/* Captures 1280x720 en navigateur invisible, pour contrôle visuel et photos du portail. Usage : node outils/captures.mjs [dossier] */
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire('/home/louisrouanet/outils/arx-playwright/package.json');
const { chromium } = require('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] || path.join(root, 'outils', '_captures'));
fs.mkdirSync(out, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const exe = fs.readdirSync('/home/louisrouanet/.cache/ms-playwright').filter((d) => d.startsWith('chromium_headless_shell'))[0];
const browser = await chromium.launch({ executablePath: '/home/louisrouanet/.cache/ms-playwright/' + exe + '/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--mute-audio'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' })).newPage();
await page.addInitScript(() => localStorage.setItem('salle_guide_arx-vigilia-custodia-civitatis', JSON.stringify({ mission: 1, main: 1 })));
await page.goto('http://localhost:' + server.address().port + '/');
await page.waitForFunction(() => window.__vigilia);
const frames = (n) => page.evaluate((n) => new Promise((res) => { let i = 0; const f = () => (++i >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 88 }); console.log('capture ' + name); };

await shot('1-titre');
await page.click('[data-action="solo"]'); await shot('2-garde');
await page.click('[data-action="brief"][data-m="1"]'); await shot('3-briefing');
await page.click('[data-action="go"]'); await frames(5);
await page.evaluate(() => { __vigilia.VG.Input.enabled = false; });
// avance le robot-agent pour montrer le brouillard : on déplace l'agent dans la première pièce de suspects et on laisse la vision se mettre à jour
const scene = async (idx, seed, label, steps) => {
  await page.evaluate(({ idx, seed }) => { const A = __vigilia; A.state.players = 1; A.VG.Input.mode = 1; A.startMission(idx, { seed }); A.VG.Input.enabled = false; }, { idx, seed });
  await frames(40);
  for (const st of steps) {
    await page.evaluate((st) => {
      const { VG, state } = __vigilia, G = state.G, a = G.agents[0];
      if (st.near) { const t = G.actors.filter((s) => s.kind !== 'civil')[st.near - 1]; if (t) { for (let r = 3; r < 6; r += 0.5) { let ok = false; for (let k = 0; k < 24 && !ok; k++) { const an = k * Math.PI / 12, px = t.x + Math.cos(an) * r, py = t.y + Math.sin(an) * r; if (VG.internals.tileAt(G, px, py) === VG.T.FLOOR && VG.los(G, px, py, t.x, t.y)) { a.x = px; a.y = py; a.ang = Math.atan2(t.y - py, t.x - px); G.agents[1].x = px - Math.cos(a.ang) * 1.2; G.agents[1].y = py - Math.sin(a.ang) * 1.2; ok = true; } } if (ok) break; } } }
    }, st);
    await frames(st.wait || 30);
    if (st.shout) { await page.evaluate(() => { const { VG, state } = __vigilia; VG.shout(state.G, state.G.agents[0]); }); await frames(50); }
  }
  await shot(label);
  await page.locator("#game-canvas").screenshot({ path: path.join(out, label + "-canvas.jpg"), type: "jpeg", quality: 90 });
};
await scene(0, 1234, '4-mission-tisserands', [{ near: 1, wait: 20 }]);
await scene(1, 77, '5-mission-entrepot', [{ near: 2, wait: 20, shout: true }]);
await scene(2, 78, '6-mission-presbytere', [{ near: 1, wait: 20 }]);
await page.evaluate(() => { const A = __vigilia; A.startMission(0, { seed: 9 }); const G = A.state.G; G.actors.forEach((s) => { if (s.kind !== 'civil') { s.state = 'entrave'; } else s.state = 'entrave'; }); G.items.forEach((i) => { i.taken = true; }); });
await page.waitForFunction(() => __vigilia.state.mode === 'synth', null, { timeout: 15000 }).catch(() => {});
await shot('7-synthese');
await page.click('[data-tab="conf"]'); await shot('8-confiance');
await page.evaluate(() => { const A = __vigilia; A.startMission(1, { seed: 31 }); });
await frames(60);
await page.keyboard.press("Escape"); await page.waitForTimeout(500);
await shot("9-pause");
await browser.close(); server.close();
