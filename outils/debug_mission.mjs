#!/usr/bin/env node
// Joue une mission avec le robot et affiche le journal. Usage : node outils/debug_mission.mjs <mission 0-2> <graine> [secondes]
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "js");
await import(pathToFileURL(path.join(dir, "donnees.js")).href);
await import(pathToFileURL(path.join(dir, "moteur.js")).href);
const VG = globalThis.VG, I = VG.internals;
const mi = Number(process.argv[2] || 0), seed = Number(process.argv[3] || 1000), maxT = Number(process.argv[4] || 60);
const G = VG.nouvelleMission({ missionIdx: mi, seed, headless: true, charge: [["effraction", "flash", "nonletal"], ["effraction", "gaz", "trousse"]] });
const A = G.agents[0], B = G.agents[1];
A.pl = 0; B.pl = 0; A.tool = true; B.tool = true; A.nl = false;
const rooms = Object.keys(G.mission.rooms).map((n) => { const r = G.mission.rooms[n]; const cx = r[0] + r[2] / 2, cy = r[1] + r[3] / 2; let best = null, bd = 1e9; for (let yy = r[1]; yy < r[1] + r[3]; yy++) for (let xx = r[0]; xx < r[0] + r[2]; xx++) { if (I.tileAt(G, xx + 0.5, yy + 0.5) !== 0) continue; const d = Math.hypot(xx + 0.5 - cx, yy + 0.5 - cy); if (d < bd) { bd = d; best = { x: xx + 0.5, y: yy + 0.5 }; } } return { n, x: best.x, y: best.y, done: false }; });
let target = null;
function tick() {
  const w = I.aiWork(G, A);
  if (A.hp <= 0) return;
  if (w) { A.order = 4; B.order = 1; return; }
  if (A.order !== 2 || !target || Math.hypot(target.x - A.x, target.y - A.y) < 2.5) {
    if (target && Math.hypot(target.x - A.x, target.y - A.y) < 2.5) target.done = true;
    const left = rooms.filter((r) => !r.done).sort((p, q) => Math.hypot(p.x - A.x, p.y - A.y) - Math.hypot(q.x - A.x, q.y - A.y));
    if (!left.length) { rooms.forEach((r) => { r.done = false; }); return; }
    target = left[0]; A.order = 2; A.orderPt = { x: target.x, y: target.y }; A.orderAng = 0; A.path = null;
  }
  B.order = 1;
}
let last = 0;
while (G.status === "play" && G.t < maxT) {
  tick(); VG.step(G, 0.05, []);
  if (G.t - last >= 5) { last = G.t; console.log("t=" + G.t.toFixed(0) + " A(" + A.x.toFixed(1) + "," + A.y.toFixed(1) + ") hp " + Math.round(A.hp) + " order " + A.order + " path " + (A.path ? A.path.length : "-") + " act " + (A.act ? A.act.type : "-") + " | B(" + B.x.toFixed(1) + "," + B.y.toFixed(1) + ") hp " + Math.round(B.hp) + " | cible " + (target ? target.n : "-")); }
}
G.log.forEach((e) => console.log(VG.fmtTemps(e.t) + " " + e.txt + (e.d ? " " + JSON.stringify(e.d) : "")));
console.log(G.status, G.stats);
console.log(G.actors.map((a) => a.kind + ":" + a.state + "@" + a.x.toFixed(0) + "," + a.y.toFixed(0)).join(" "));
