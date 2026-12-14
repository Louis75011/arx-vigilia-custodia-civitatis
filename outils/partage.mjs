#!/usr/bin/env node
// Compose le bandeau de partage 1200x630 (img/partage.jpg) à partir de la capture d'une mission.
// Usage : node outils/partage.mjs  (après outils/captures.mjs)
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const { chromium } = createRequire('/home/louisrouanet/outils/arx-playwright/package.json')('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(root, 'outils/_captures/5-mission-entrepot-canvas.jpg')).toString('base64');
const html = `<body style="margin:0;width:1200px;height:630px;position:relative;overflow:hidden;background:#070d1e;font-family:Segoe UI,system-ui,sans-serif;color:#F8FAFC">
<img src="${shot}" style="position:absolute;right:-60px;top:0;height:630px;opacity:.95">
<div style="position:absolute;inset:0;background:linear-gradient(90deg,#070d1e 28%,rgba(7,13,30,.6) 62%,rgba(7,13,30,.05))"></div>
<div style="position:absolute;left:60px;top:70px;width:640px">
<div style="font-size:26px;letter-spacing:.3em;color:#E8A820">LA SALLE DE JEUX</div>
<div style="font-size:92px;font-weight:800;letter-spacing:.08em;color:#E8A820;margin-top:24px;line-height:1">ARX VIGILIA</div>
<div style="font-size:38px;margin-top:14px">Custodia Civitatis</div>
<div style="font-size:27px;margin-top:34px;color:#cbd5e1;line-height:1.4">Sommez, désarmez, soignez : la Garde de la Cité en vue de dessus. Un ou deux joueurs.</div>
<div style="margin-top:34px;display:inline-block;border:2px solid #E8A820;border-radius:8px;padding:8px 18px;font-size:24px;color:#ffe08a">Simili de Police Stories</div>
</div></body>`;
const exe = fs.readdirSync('/home/louisrouanet/.cache/ms-playwright').filter((d) => d.startsWith('chromium_headless_shell'))[0];
const browser = await chromium.launch({ executablePath: '/home/louisrouanet/.cache/ms-playwright/' + exe + '/chrome-headless-shell-linux64/chrome-headless-shell' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.waitForTimeout(300);
fs.mkdirSync(path.join(root, 'img'), { recursive: true });
await page.screenshot({ path: path.join(root, 'img/partage.jpg'), type: 'jpeg', quality: 90 });
await browser.close();
console.log('img/partage.jpg écrit');
