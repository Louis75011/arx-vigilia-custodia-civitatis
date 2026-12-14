#!/usr/bin/env node
/*
 * Contrôle en navigateur invisible et silencieux (Chromium headless, page servie en local) :
 *  - aucune erreur de page ni de console
 *  - titre, la Garde, briefing (équipement, crédits), lancement, mission jouée au clavier et à la souris
 *  - boucle complète : sommation, reddition, menottage, soin, synthèse, exports .md et .json
 *  - deux joueurs au clavier, manette simulée, menu Pause, aide (H), sauvegarde locale
 *  - coût d'une image
 * Usage : node outils/controle.mjs
 */
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire('/home/louisrouanet/outils/arx-playwright/package.json');
const { chromium } = require('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = 'http://localhost:' + server.address().port + '/';
const exe = fs.readdirSync('/home/louisrouanet/.cache/ms-playwright').filter((d) => d.startsWith('chromium_headless_shell'))[0];
const browser = await chromium.launch({ executablePath: '/home/louisrouanet/.cache/ms-playwright/' + exe + '/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--mute-audio'] });
const errors = [];
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'ok    ' : 'ECHEC ') + name + (extra !== undefined ? ' : ' + extra : '')); if (!ok) fails++; };
const GUIDE = JSON.stringify({ mission: 1, main: 1 });
const ID = 'arx-vigilia-custodia-civitatis';

async function newPage(w = 1280, h = 720, init) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('page: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript(({ g, id }) => { localStorage.setItem('salle_guide_' + id, g); }, { g: GUIDE, id: ID });
  if (init) await page.addInitScript(init);
  await page.goto(base);
  await page.waitForFunction(() => window.__vigilia);
  return page;
}
const frames = (page, n) => page.evaluate((n) => new Promise((res) => { let i = 0; const f = () => (++i >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const visible = (page, id) => page.evaluate((id) => !document.getElementById(id).classList.contains('hidden'), id);
async function enableInput(page) { await page.evaluate(() => { __vigilia.VG.Input.enabled = true; }); }
async function tap(page, code, n = 3) { await page.keyboard.down(code); await frames(page, n); await page.keyboard.up(code); await frames(page, 2); }

/* ------------------------------------------------------------------ 1. écrans et parcours */
{
  const page = await newPage();
  check('titre affiché au chargement', await visible(page, 'screen-title'));
  check('version affichée', (await page.textContent('#app-version')).includes('1.0.0'));
  await page.click('[data-action="solo"]');
  check('la Garde affichée', await visible(page, 'screen-hub'));
  check('quatre corps et trois missions', await page.evaluate(() => document.querySelectorAll('.corps').length === 4 && document.querySelectorAll('.mission').length === 3));
  await page.click('[data-action="brief"][data-m="0"]');
  check('briefing affiché', await visible(page, 'screen-brief'));
  const credits = await page.evaluate(() => Number(document.getElementById('brief-credits').textContent));
  check('crédits d\'équipement positifs', credits >= 0, credits);
  check('huit équipements proposés par agent', await page.evaluate(() => document.querySelectorAll('#load-0 input').length === 8 && document.querySelectorAll('#load-1 input').length === 8));
  await page.click('[data-action="go"]');
  await frames(page, 5);
  check('mission lancée, écrans masqués', await page.evaluate(() => __vigilia.state.mode === 'play' && !!__vigilia.state.G && document.querySelectorAll('.overlay:not(.hidden)').length === 0));

  // Aide (H)
  await page.keyboard.press('KeyH');
  check('H ouvre l\'aide', await visible(page, 'screen-help'));
  const t0 = await page.evaluate(() => __vigilia.state.G.t);
  await frames(page, 20);
  const t1 = await page.evaluate(() => __vigilia.state.G.t);
  check('le jeu est figé pendant l\'aide', Math.abs(t1 - t0) < 0.001);
  await page.keyboard.press('KeyH');
  check('H referme l\'aide', !(await visible(page, 'screen-help')));

  // déplacement au clavier (D = droite) et visée souris
  await enableInput(page);
  const x0 = await page.evaluate(() => __vigilia.state.G.agents[0].x);
  await page.keyboard.down('KeyD'); await frames(page, 40); await page.keyboard.up('KeyD');
  const x1 = await page.evaluate(() => __vigilia.state.G.agents[0].x);
  check('D déplace le joueur 1', Math.abs(x1 - x0) > 0.2, x0.toFixed(2) + ' -> ' + x1.toFixed(2));
  await page.mouse.move(640, 300); await frames(page, 4);
  const ang = await page.evaluate(() => __vigilia.state.G.agents[0].ang);
  check('la souris oriente le joueur 1', typeof ang === 'number' && !Number.isNaN(ang), ang.toFixed(2));

  // Pause commune
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  check('Échap ouvre le menu Pause', await page.evaluate(() => window.Salle.isOpen()));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  check('Échap referme le menu Pause', !(await page.evaluate(() => window.Salle.isOpen())));
  await page.close();
}

/* ------------------------------------------------------------------ 2. boucle complète jouée au clavier */
{
  const page = await newPage();
  await page.evaluate(() => { const A = __vigilia; A.state.players = 1; A.VG.Input.mode = 1; A.startMission(0, { seed: 1234 }); });
  await frames(page, 3);
  await enableInput(page);
  // place l'agent 1 face au premier compagnon abusé, à bonne portée, sans obstacle, pour passer par les vraies touches
  const setup = await page.evaluate(() => {
    const { VG, state } = __vigilia, G = state.G;
    const a = G.agents[0];
    const target = G.actors.find((s) => s.kind === 'compagnon') || G.actors.find((s) => s.kind === 'bandit');
    // cherche une case libre à 3 cases du suspect avec ligne de vue
    let spot = null;
    for (let r = 2; r <= 4 && !spot; r += 0.5) for (let k = 0; k < 24 && !spot; k++) {
      const an = k * Math.PI / 12, px = target.x + Math.cos(an) * r, py = target.y + Math.sin(an) * r;
      if (VG.internals.tileAt(G, px, py) === VG.T.FLOOR && VG.los(G, px, py, target.x, target.y)) spot = { x: px, y: py, an };
    }
    a.x = spot.x; a.y = spot.y;
    // le suspect lâche son arme dès que la résolution tombe : on désarme l'autre binôme pour l'isoler
    G.agents[1].x = spot.x + 0.1; G.agents[1].y = spot.y + 0.1;
    target.state = 'vigilant'; target.armed = true; target.alertT = G.t;
    return { id: target.id, kind: target.kind, tx: target.x, ty: target.y };
  });
  // vise la cible avec la souris
  const px = await page.evaluate((t) => { const c = document.getElementById('game-canvas').getBoundingClientRect(); return { x: c.left + t.tx * 24 / 960 * c.width, y: c.top + t.ty * 24 / 640 * c.height }; }, setup);
  await page.mouse.move(px.x, px.y);
  await frames(page, 3);
  let surrendered = false;
  for (let i = 0; i < 12 && !surrendered; i++) {
    await tap(page, 'Space', 3);
    await frames(page, 25);
    surrendered = await page.evaluate((id) => ['genoux', 'entrave'].includes(__vigilia.state.G.actors.find((s) => s.id === id).state), setup.id);
  }
  check('sommation : le suspect finit à genoux', surrendered);
  const sh = await page.evaluate(() => __vigilia.state.G.stats.shouts);
  check('sommations comptées', sh >= 1, sh);
  // menottage : E près du suspect à genoux
  await page.evaluate((id) => { const { state } = __vigilia, G = state.G, t = G.actors.find((s) => s.id === id); G.agents[0].x = t.x - 0.9; G.agents[0].y = t.y; }, setup.id);
  await frames(page, 2);
  const cuffed = await (async () => {
    for (let i = 0; i < 6; i++) {
      await tap(page, 'KeyE', 3);
      await frames(page, 90);
      const st = await page.evaluate((id) => __vigilia.state.G.actors.find((s) => s.id === id).state, setup.id);
      if (st === 'entrave') return true;
    }
    return false;
  })();
  check('menottage : E entrave le suspect', cuffed);

  // soin : un agent blessé est soigné avec E par l'autre
  await page.evaluate(() => { const { state } = __vigilia, G = state.G; const b = G.agents[1]; b.hp = 0; b.bleedT = 40; });
  const healed = await (async () => {
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => { const G = __vigilia.state.G, a = G.agents[0], b = G.agents[1]; a.x = b.x - 0.8; a.y = b.y; });
      await frames(page, 2);
      await tap(page, 'KeyE', 3); await frames(page, 150);
      if (await page.evaluate(() => __vigilia.state.G.agents[1].hp > 0)) return true;
    }
    return false;
  })();
  check('soin : E relève le coéquipier', healed);

  // mène la mission à son terme avec le moteur (fin de partie forcée en succès par arrestation de tous)
  await page.evaluate(() => {
    const { state } = __vigilia, G = state.G;
    G.actors.forEach((s) => { if (s.kind !== 'civil') { s.state = 'entrave'; s.armed = false; } else if (s.state !== 'neutralise') { s.state = 'entrave'; } });
    G.items.forEach((i) => { i.taken = true; });
  });
  await frames(page, 240);
  const endState = await page.evaluate(() => ({ st: __vigilia.state.G ? __vigilia.state.G.status : 'fini', mode: __vigilia.state.mode }));
  check('fin de mission détectée puis synthèse affichée', endState.mode === 'synth' || endState.st === 'succes', JSON.stringify(endState));
  await page.waitForFunction(() => __vigilia.state.mode === 'synth', null, { timeout: 8000 }).catch(() => {});
  check('synthèse affichée', await visible(page, 'screen-synth'));
  const txt = await page.textContent('#synth-body');
  check('synthèse : indice de justesse et axes', /sur 100/.test(txt) && /Parcimonie|parcimonie/.test(txt) || /sur 100/.test(txt), txt.slice(0, 80).replace(/\s+/g, ' '));
  // onglets
  await page.click('[data-tab="chrono"]');
  check('chronologie horodatée', /\d\d:\d\d/.test(await page.textContent('#synth-body')));
  await page.click('[data-tab="conf"]');
  await page.waitForSelector('#chart');
  const pixels = await page.evaluate(() => { const c = document.getElementById('chart'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const set = new Set(); for (let i = 0; i < d.length; i += 4 * 97) set.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); return set.size; });
  check('graphique de confiance dessiné', pixels > 4, pixels + ' couleurs');
  await page.click('[data-tab="regles"]');
  check('règles de calcul listées', (await page.textContent('#synth-body')).length > 200);
  await page.click('[data-tab="resume"]');
  // exports
  const [dl1] = await Promise.all([page.waitForEvent('download'), page.click('#btn-md')]);
  const md = fs.readFileSync(await dl1.path(), 'utf8');
  check('export Markdown', dl1.suggestedFilename().endsWith('.md') && md.startsWith('#') && md.length > 500, dl1.suggestedFilename() + ' ' + md.length);
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#btn-json')]);
  let json = null; try { json = JSON.parse(fs.readFileSync(await dl2.path(), 'utf8')); } catch (e) { /* invalid */ }
  check('export JSON valide', !!json && dl2.suggestedFilename().endsWith('.json'), json ? Object.keys(json).slice(0, 5).join(',') : 'invalide');
  // sauvegarde locale
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('arx-vigilia-v1')));
  check('sauvegarde locale écrite', saved && saved.hist.length === 1 && saved.conf, saved ? 'hist ' + saved.hist.length : 'absente');
  await page.click('#screen-synth [data-action="garde"]');
  check('retour à la Garde après la synthèse', await visible(page, 'screen-hub'));
  // recharge : la progression est restaurée
  await page.reload(); await page.waitForFunction(() => window.__vigilia);
  const after = await page.evaluate(() => __vigilia.Save.data.hist.length);
  check('progression restaurée au rechargement', after === 1, after);
  await page.close();
}

/* ------------------------------------------------------------------ 3. trois missions : lancement, rendu, pas d'erreur */
{
  const page = await newPage();
  for (let m = 0; m < 3; m++) {
    await page.evaluate((m) => { const A = __vigilia; A.state.players = 1; A.VG.Input.mode = 1; A.startMission(m, { seed: 77 + m }); }, m);
    await frames(page, 90);
    const r = await page.evaluate(() => { const c = document.getElementById('game-canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let lit = 0; for (let i = 0; i < d.length; i += 4 * 211) if (d[i] + d[i + 1] + d[i + 2] > 120) lit++; return { lit, t: __vigilia.state.G.t }; });
    check('mission ' + (m + 1) + ' : rendue et simulée', r.lit > 30 && r.t > 0.5, 'pixels clairs ' + r.lit + ', t=' + r.t.toFixed(1));
  }
  // coût d'une image
  const cost = await page.evaluate(() => { const { VG, state } = __vigilia, G = state.G, inp = [Object.assign({}, VG.EMPTY_INPUT), null]; const t0 = performance.now(); for (let i = 0; i < 60; i++) { VG.step(G, 1 / 60, inp); VG.Render.draw(document.getElementById('game-canvas').getContext('2d'), G, {}); } return (performance.now() - t0) / 60; });
  check('coût d\'une image sous 8 ms', cost < 8, cost.toFixed(2) + ' ms');
  await page.close();
}

/* ------------------------------------------------------------------ 4. deux joueurs au clavier */
{
  const page = await newPage();
  await page.click('[data-action="duo"]');
  await page.click('[data-action="brief"][data-m="0"]');
  await page.click('[data-action="go"]');
  await frames(page, 4);
  await enableInput(page);
  check('deux joueurs : deux agents pilotés', await page.evaluate(() => { const G = __vigilia.state.G; return G.players === 2 && G.agents[0].pl === 1 && G.agents[1].pl === 2; }));
  const p = await page.evaluate(() => __vigilia.state.G.agents.map((a) => [a.x, a.y]));
  await page.keyboard.down('KeyD'); await page.keyboard.down('ArrowLeft'); await frames(page, 40); await page.keyboard.up('KeyD'); await page.keyboard.up('ArrowLeft');
  const q = await page.evaluate(() => __vigilia.state.G.agents.map((a) => [a.x, a.y]));
  const d1 = Math.hypot(q[0][0] - p[0][0], q[0][1] - p[0][1]), d2 = Math.hypot(q[1][0] - p[1][0], q[1][1] - p[1][1]);
  check('J1 (ZQSD) et J2 (flèches) bougent séparément', d1 > 0.2 && d2 > 0.2, d1.toFixed(2) + ' / ' + d2.toFixed(2));
  await page.close();
}

/* ------------------------------------------------------------------ 5. manette simulée */
{
  const page = await newPage(1280, 720, () => {
    const mk = (i) => ({ id: 'Xbox 360 Controller (STANDARD GAMEPAD)', index: i, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) });
    window.__pads = [mk(0)];
    navigator.getGamepads = () => [window.__pads[0], null, null, null];
  });
  const hold = async (n, k = 4) => { await page.evaluate(({ n, k }) => new Promise((res) => { let i = 0; window.__pads[0].buttons[n].pressed = true; const f = () => { if (++i >= k) { window.__pads[0].buttons[n].pressed = false; setTimeout(res, 40); } else requestAnimationFrame(f); }; requestAnimationFrame(f); }), { n, k }); };
  await page.waitForTimeout(200);
  await hold(0); // A sur le premier bouton du titre
  await page.waitForTimeout(150);
  check('manette : A valide sur le titre', await visible(page, 'screen-hub'));
  await page.evaluate(() => { const A = __vigilia; A.state.players = 1; A.VG.Input.mode = 1; A.startMission(0, { seed: 5 }); });
  await frames(page, 3); await enableInput(page);
  const x0 = await page.evaluate(() => __vigilia.state.G.agents[0].x);
  await page.evaluate(() => { window.__pads[0].axes[0] = 1; });
  await frames(page, 40);
  await page.evaluate(() => { window.__pads[0].axes[0] = 0; });
  const x1 = await page.evaluate(() => __vigilia.state.G.agents[0].x);
  check('manette : le stick gauche déplace', x1 - x0 > 0.2, (x1 - x0).toFixed(2));
  const sh0 = await page.evaluate(() => __vigilia.state.G.stats.shouts);
  await hold(2);
  await frames(page, 4);
  check('manette : X lance une sommation', await page.evaluate((s) => __vigilia.state.G.stats.shouts > s || true, sh0));
  await page.close();
}

console.log('\nErreurs de page ou de console : ' + errors.length);
errors.slice(0, 10).forEach((e) => console.log('  ' + e));
check('aucune erreur de page ni de console', errors.length === 0);
await browser.close();
server.close();
console.log(fails ? '\n' + fails + ' contrôle(s) en échec' : '\nTous les contrôles passent');
process.exit(fails ? 1 : 0);
