// Share banner of the portal (1200x630): title plus a mosaic of the eleven games (6 + 5).
// Usage: node outils/bandeau_portail.mjs <portal folder>   (writes img/partage.jpg in it)
import { createRequire } from 'module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { chromium } = createRequire('/home/louisrouanet/outils/arx-playwright/package.json')('playwright');

const portal = path.resolve(process.argv[2]);
const games = [
  ['bataille-champions', 'Bataille des Champions', '#8fd65a'],
  ['frater-fortis-legio-invicta', 'Frater Fortis', '#ff8a5c'],
  ['cursus-honorum-ludus-insidiarum', 'Cursus Honorum', '#ee6c8a'],
  ['turris-invicta', 'Turris Invicta', '#6fb1ff'],
  ['gladius-arcis', 'Gladius Arcis', '#e5484d'],
  ['arx-citharoedi-salus-rockstarii', 'Arx Citharoedi', '#7c83ff'],
  ['trias-balambiana', 'Trias Balambiana', '#f6c453'],
  ['abyss-ball-mare-nostrum', 'ABYSS BALL', '#45d6c8'],
  ['castrum-aquilae-obsidio-montis', 'Castrum Aquilae', '#d8d2c5'],
  ["insula-chartarum-bestiarium", "Insula Chartarum", "#c9a6ff"],
  ["arx-vigilia-custodia-civitatis", "Arx Vigilia", "#e8a820"]
];
const url = (g) => pathToFileURL(path.join(portal, 'img', g, 'vignette.jpg')).href;
const tile = ([g, name, color]) => `<figure style="--c:${color}"><img src="${url(g)}"><figcaption>${name}</figcaption></figure>`;

const html = `<!doctype html><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  body { margin: 0; width: 1200px; height: 630px; overflow: hidden; font-family: 'DejaVu Sans', Arial, sans-serif; color: #eef1ff;
    background: radial-gradient(ellipse at 50% 0%, #26336e 0%, #0b1020 70%); }
  h1 { margin: 0; padding-top: 26px; text-align: center; font-size: 62px; letter-spacing: .02em; }
  p { margin: 4px 0 0; text-align: center; font-size: 26px; color: #aeb8e6; }
  .grid { position: absolute; left: 20px; right: 20px; top: 170px; display: flex; flex-wrap: wrap; justify-content: center; align-items: flex-start; gap: 14px 12px; }
  figure { width: 182px; margin: 0; border: 3px solid var(--c); border-radius: 12px; overflow: hidden; background: #070b18; box-shadow: 0 6px 18px rgba(0,0,0,.5); }
  img { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; }
  figcaption { padding: 7px 4px; text-align: center; font-weight: 700; font-size: 15px; white-space: nowrap; color: #0b1020; background: var(--c); }
  .url { position: absolute; bottom: 14px; width: 100%; text-align: center; font-size: 21px; color: #aeb8e6; }
</style>
<h1>La salle de jeux</h1>
<p>Jeux gratuits dans le navigateur</p>
<div class="grid">${games.map(tile).join('')}</div>
<div class="url">salle-de-jeux-louis.vercel.app</div>`;

const browser = await chromium.launch({
  executablePath: '/home/louisrouanet/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--mute-audio', '--allow-file-access-from-files']
});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
const file = path.join(portal, 'img', '_bandeau.html');
(await import('node:fs')).writeFileSync(file, html);
await page.goto(pathToFileURL(file).href);
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(portal, 'img', 'partage.jpg'), type: 'jpeg', quality: 86 });
(await import('node:fs')).unlinkSync(file);
await browser.close();
console.log('ok');
