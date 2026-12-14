#!/usr/bin/env node
/*
 * Essai du moteur sans navigateur : cartes, règles de calcul, boucle complète jouée par un robot
 * (briefing -> inspection -> sommation -> reddition -> menottage -> soin -> synthèse), exports.
 * Usage : node outils/essai_moteur.mjs [nombre de graines par mission]
 */
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "js");
await import(pathToFileURL(path.join(dir, "donnees.js")).href);
await import(pathToFileURL(path.join(dir, "moteur.js")).href);
const VG = globalThis.VG;
const I = VG.internals;
let bad = 0;
const check = (ok, msg) => { console.log((ok ? "ok    " : "ECHEC ") + msg); if (!ok) bad++; };
const N = Number(process.argv[2] || 3);

/* ---- 1. cartes : toutes les pièces accessibles, portes cohérentes */
for (let mi = 0; mi < VG.MISSIONS.length; mi++) {
  const G = VG.nouvelleMission({ missionIdx: mi, seed: 12345, headless: true });
  const m = G.mission;
  const doorsOk = m.doors.every((d) => {
    const around = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => I.tileAt(G, d.x + 0.5 + dx, d.y + 0.5 + dy));
    return (I.tileAt(G, d.x - 0.5 + 1, d.y + 0.5) === 2) && ((around[0] === 0 && around[1] === 0) || (around[2] === 0 && around[3] === 0) || around.filter((t) => t === 0).length >= 2);
  });
  check(doorsOk, m.nom + " : chaque porte a un sol de chaque côté");
  const startOk = m.start.every((p) => I.tileAt(G, p[0], p[1]) === 0);
  check(startOk, m.nom + " : départs sur le sol");
  // reachability of every actor and item from the start (locked doors passable)
  let reach = true;
  [...G.actors, ...G.items].forEach((o) => {
    const p = VG.astar(G, Math.floor(m.start[0][0]), Math.floor(m.start[0][1]), Math.floor(o.x), Math.floor(o.y), { doors: true, locked: true, goalAny: true });
    if (!p) reach = false;
  });
  check(reach, m.nom + " : tous les personnages et preuves sont accessibles");
  check(G.actors.length > 5, m.nom + " : " + G.actors.length + " acteurs, " + G.items.length + " preuves");
}

/* ---- 2. règles de calcul : une sommation, une grenade, un coup de semonce, tirs justes et injustes */
function scene(kind, opts) {
  const G = VG.nouvelleMission({ missionIdx: 0, seed: 7, headless: true, diff: "normal", charge: [["miroir", "flash", "nonletal"], ["effraction", "gaz", "trousse"]], players: 1 });
  G.actors.length = 0; G.agents[1].hp = 100;
  const a = G.agents[0];
  a.x = 5.5; a.y = 11.5; a.ang = 0;
  const s = I.mkActor(G, kind, 11.5, 11.5, "galerie");
  Object.assign(s, opts || {});
  G.actors.push(s);
  return { G, a, s };
}
{
  const { G, a, s } = scene("bandit"); // bandit, calme, à 6 cases en face
  const r0 = s.res;
  VG.shout(G, a);
  check(s.res < r0 && s.state === "vigilant", "sommation : résolution du bandit " + r0 + " vers " + s.res + " (calcul : " + G.log.filter((e) => e.kind === "calcul").map((e) => e.txt).slice(-2)[0] + ")");
  for (let i = 0; i < 3; i++) { a.shoutCd = 0; VG.shout(G, a); }
  check(s.state === "genoux", "trois sommations de plus : le bandit se rend (état " + s.state + ")");
  check(G.score.f >= 4 && G.score.m >= 5, "reddition propre : points de force " + G.score.f + " et de maîtrise " + G.score.m);
  // kneeling man shot: penalty
  const f0 = G.score.f;
  a.nl = false; a.ammoNL = false; a.fireCd = 0; I.fire(G, a, s.x, s.y);
  check(G.score.f <= f0 - 30 && G.stats.kneelShot === 1, "tir sur un homme à genoux : pénalité " + (G.score.f - f0));
}
{
  const { G, a, s } = scene("meneur");
  VG.shout(G, a);
  check(s.res > 40, "meneur : résolution morale élevée après une sommation (" + s.res + ")");
  s.stun = 0;
  I.explode(G, { type: "flash", tx: 9, ty: 11.5 });
  check(s.stun > 3 && s.res < 45, "grenade aveuglante : sidéré " + s.stun.toFixed(1) + " s, résolution " + Math.round(s.res));
}
{
  const { G, a, s } = scene("bandit");
  // an aiming bandit is shot: justified (warned) or not
  s.state = "vigilant"; s.threatUntil = G.t + 3; s.warned = true;
  a.nl = false; a.ammoNL = false; a.fireCd = 0;
  I.fire(G, a, s.x, s.y);
  check(G.stats.lethalJust === 1 && G.score.f === -6, "tir létal justifié sur un bandit qui visait, sommation entendue (force " + G.score.f + ")");
}
{
  const { G, a, s } = scene("compagnon");
  a.nl = false; a.ammoNL = false; a.fireCd = 0;
  I.fire(G, a, s.x, s.y);
  check(G.stats.lethalUnjust === 1 && G.score.d <= -20, "tir létal sur un compagnon désarmé : pénalité de discernement " + G.score.d);
}
{
  const { G, a, s } = scene("bandit");
  s.state = "vigilant"; a.fireCd = 0; a.nl = true; a.ammoNL = true;
  I.fire(G, a, s.x, s.y);
  check(s.stun >= 3 && s.res < s.resMax, "balle non létale : sidère et réduit la résolution (" + s.res + ")");
  // warning shot
  const sc = scene("bandit"); sc.s.state = "vigilant"; sc.a.fireCd = 0; sc.s.res = 60;
  I.fire(sc.G, sc.a, sc.s.x + 0.8, sc.s.y + 1.1); // aims beside the man
  check(sc.G.stats.warnShots === 1 && sc.s.res < 60, "coup de semonce : résolution " + sc.s.res + " (tir passé à côté)");
}
{
  // gas
  const { G, a, s } = scene("bandit");
  s.state = "vigilant";
  I.explode(G, { type: "gaz", tx: 11.5, ty: 11.5 });
  for (let i = 0; i < 160; i++) VG.step(G, 0.05, []);
  check(s.state === "genoux" || s.res < 20, "gaz : le bandit perd sa résolution (" + Math.round(s.res) + ", état " + s.state + ")");
}
{
  // mirror, door, first aid, cuffing, evidence through the real interaction code
  const G = VG.nouvelleMission({ missionIdx: 1, seed: 3, headless: true, charge: [["miroir", "flash", "nonletal"], ["effraction", "gaz", "trousse"]] });
  const a = G.agents[0];
  const door = G.doors.find((d) => d.x === 6 && d.y === 11);
  a.x = 5.5; a.y = 11.5; a.ang = 0; a.active = "miroir";
  check(I.useGadget(G, a, 8, 11.5) && G.mirrors.length === 1, "miroir : glissé sous la porte du quai");
  const pi = I.pickInteract(G, a);
  check(pi && pi.type === "open", "interaction : ouvrir la porte");
  I.startAct(G, a, pi);
  for (let i = 0; i < 20; i++) VG.step(G, 0.05, []);
  check(door.open && G.stats.doorsMirrored === 1, "porte ouverte après inspection au miroir : bonus de maîtrise");
  // wounded suspect : healing then cuffing
  const s = I.mkActor(G, "bandit", 7.5, 11.5, "hall"); G.actors.push(s);
  s.state = "blesse"; s.hp = 10;
  a.x = 7.0; a.y = 11.5;
  let p2 = I.pickInteract(G, a);
  check(p2 && p2.type === "heal", "blessé : premiers soins proposés en premier");
  I.startAct(G, a, p2); for (let i = 0; i < 100; i++) VG.step(G, 0.05, []);
  check(s.soigne && G.stats.healed === 1, "premiers soins prodigués (trousse : plus rapides)");
  p2 = I.pickInteract(G, a); check(p2 && p2.type === "cuff", "blessé soigné : on peut l'entraver");
  I.startAct(G, a, p2); for (let i = 0; i < 60; i++) VG.step(G, 0.05, []);
  check(s.state === "entrave", "suspect entravé");
}

/* ---- 3. parties complètes jouées par un robot (deux agents commandés par l'IA) */
function robot(G) {
  const A = G.agents[0], B = G.agents[1];
  A.pl = 0; B.pl = 0; A.tool = true; B.tool = true; A.nl = false;
  const rooms = Object.keys(G.mission.rooms).map((n) => { const r = G.mission.rooms[n]; const cx = r[0] + r[2] / 2, cy = r[1] + r[3] / 2; let best = null, bd = 1e9; for (let yy = r[1]; yy < r[1] + r[3]; yy++) for (let xx = r[0]; xx < r[0] + r[2]; xx++) { if (I.tileAt(G, xx + 0.5, yy + 0.5) !== 0) continue; const d = Math.hypot(xx + 0.5 - cx, yy + 0.5 - cy); if (d < bd) { bd = d; best = { x: xx + 0.5, y: yy + 0.5 }; } } return { n, x: best.x, y: best.y, done: false }; });
  let target = null;
  return function tick(dt) {
    const w = I.aiWork(G, A);
    if (G.agents[0].hp <= 0) return;
    if (w) { A.order = 4; B.order = 1; return; }
    // no work : explore the nearest room not visited yet
    if (A.order !== 2 || !target || Math.hypot(target.x - A.x, target.y - A.y) < 2.5) {
      if (target && Math.hypot(target.x - A.x, target.y - A.y) < 2.5) target.done = true;
      const left = rooms.filter((r) => !r.done).sort((p, q) => Math.hypot(p.x - A.x, p.y - A.y) - Math.hypot(q.x - A.x, q.y - A.y));
      if (!left.length) { rooms.forEach((r) => { r.done = false; }); return; }
      target = left[0]; A.order = 2; A.orderPt = { x: target.x, y: target.y }; A.orderAng = 0; A.path = null;
    }
    B.order = 1;
  };
}
const summary = [];
for (let mi = 0; mi < VG.MISSIONS.length; mi++) {
  for (let k = 0; k < N; k++) {
    const G = VG.nouvelleMission({ missionIdx: mi, seed: 1000 + k * 17 + mi, headless: true, diff: "normal", charge: [["effraction", "flash", "nonletal"], ["effraction", "gaz", "trousse"]] });
    const tick = robot(G);
    let steps = 0;
    try {
      while (G.status === "play" && G.t < 900) { tick(0.05); VG.step(G, 0.05, []); steps++; }
    } catch (e) { check(false, "exception pendant la mission " + mi + " graine " + k + " : " + e.stack); continue; }
    const b = VG.bilan(G);
    const conf = VG.appliquerConfiance({ corp: 50, par: 50, mag: 50, mil: 50 }, b.trust);
    const md = VG.rapportMarkdown(G, b, conf), js = JSON.parse(VG.metriquesJson(G, b, conf));
    summary.push({ mission: G.mission.id, seed: G.seed, statut: G.status, t: Math.round(G.t), indice: b.indice, axes: b.axes, stats: G.stats, trust: b.trust });
    check(G.status !== "play", G.mission.nom + " graine " + G.seed + " : " + G.status + " en " + VG.fmtTemps(G.t) + ", justesse " + b.indice + " " + JSON.stringify(b.axes));
    check(md.length > 500 && js.chronologie.length > 5 && js.axes.f != null, "exports Markdown (" + md.length + " caractères) et JSON (" + js.chronologie.length + " lignes)");
  }
}
const ok = summary.filter((s) => s.statut === "succes").length;
check(ok >= summary.length * 0.5, "le robot réussit au moins la moitié des missions (" + ok + " sur " + summary.length + ")");
console.log(JSON.stringify(summary.map((s) => [s.mission, s.statut, s.t, s.indice, s.stats.shots, s.stats.surrenders, s.stats.arrested, s.stats.agentsDown])));
process.exit(bad ? 1 : 0);
