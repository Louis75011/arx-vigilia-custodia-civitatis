#!/usr/bin/env node
// Essai isolé : le binôme crie-t-il face à un compagnon qui approche ?
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "js");
await import(pathToFileURL(path.join(dir, "donnees.js")).href);
await import(pathToFileURL(path.join(dir, "moteur.js")).href);
const VG = globalThis.VG, I = VG.internals;
const G = VG.nouvelleMission({ missionIdx: 0, seed: 1000, headless: true });
G.actors.length = 0;
const A = G.agents[0], B = G.agents[1]; A.pl = 0; B.pl = 0;
B.x = 5.5; B.y = 11.5; A.x = 3.5; A.y = 11.5;
const s = I.mkActor(G, "compagnon", 10.5, 11.5, "galerie"); G.actors.push(s);
for (let i = 0; i < 40; i++) VG.step(G, 0.05, []);
console.log("shouts", G.stats.shouts, "B.shoutCd", B.shoutCd, "B.orderT", B.orderT, "s.shoutedBy", JSON.stringify(s.shoutedBy), "s.state", s.state, "t", G.t);
console.log(G.log.map((e) => e.txt).join("\n"));
