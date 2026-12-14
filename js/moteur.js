"use strict";
/*
 * Arx Vigilia : moteur tactique (sans DOM, déterministe à graine donnée).
 *
 * Principes (Arx Systema) :
 *  - aucun hasard opaque : les réactions des suspects viennent de la jauge de résolution morale et de règles écrites
 *    (voir VG.REGLES) ; le seul tirage est le placement des personnages, fait avec une graine affichée dans le journal ;
 *  - tout calcul de résolution et tout point de score passe par log() : chronologie complète de l'engagement.
 *
 * Unités : les positions sont en cases (flottants), le centre de la case (3, 5) est (3.5, 5.5).
 */
(function (root) {
  const VG = root.VG;
  const W = VG.W, H = VG.H;
  const T_FLOOR = 0, T_WALL = 1, T_DOOR = 2, T_COVER = 3, T_WINDOW = 4;
  const TAU = Math.PI * 2;
  const D2R = Math.PI / 180;
  VG.T = { FLOOR: T_FLOOR, WALL: T_WALL, DOOR: T_DOOR, COVER: T_COVER, WINDOW: T_WINDOW };
  VG.VERSION = "1.0.0";

  /* ---------------------------------------------------------------- outils */
  VG.rng = function (seed) {
    let a = seed | 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function angDiff(a, b) { // signed difference a - b in (-PI, PI]
    let d = (a - b) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d <= -Math.PI) d += TAU;
    return d;
  }
  function turnTo(a, target, step) { return a + clamp(angDiff(target, a), -step, step); }
  VG.angDiff = angDiff;
  VG.fmtTemps = (t) => { const s = Math.floor(t); return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"); };

  /* ---------------------------------------------------------------- carte */
  function buildMap(m, seed) {
    let last = null;
    for (let attempt = 0; attempt < 60; attempt++) {
      const s = seed + attempt * 7919;
      const rand = VG.rng(s);
      const tiles = new Uint8Array(W * H).fill(T_WALL);
      const room = new Int16Array(W * H).fill(-1);
      const names = Object.keys(m.rooms);
      names.forEach((n, i) => {
        const [x, y, w, h] = m.rooms[n];
        for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) { tiles[yy * W + xx] = T_FLOOR; room[yy * W + xx] = i; }
      });
      const doors = m.doors.map((d) => { tiles[d.y * W + d.x] = T_DOOR; return { x: d.x, y: d.y, idx: d.y * W + d.x, locked: !!d.locked, open: false, mirrored: false, awarded: false, progress: 0 }; });
      m.windows.forEach(([x, y]) => { tiles[y * W + x] = T_WINDOW; });
      m.cover.forEach(([x, y, w, h]) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (tiles[yy * W + xx] === T_FLOOR) tiles[yy * W + xx] = T_COVER; });
      const nearDoor = (x, y) => doors.some((d) => Math.abs(d.x - x) <= 1 && Math.abs(d.y - y) <= 1);
      const sx = Math.floor(m.start[0][0]), sy = Math.floor(m.start[0][1]);
      m.barricades.forEach((b) => {
        const ri = names.indexOf(b.room);
        const cand = [];
        for (let i = 0; i < W * H; i++) if (room[i] === ri && tiles[i] === T_FLOOR && !nearDoor(i % W, Math.floor(i / W))) cand.push(i);
        for (let k = 0; k < b.n && cand.length; k++) { const j = Math.floor(rand() * cand.length); tiles[cand[j]] = T_COVER; cand.splice(j, 1); }
      });
      // everything reachable from the start (doors count as passable)?
      const seen = new Uint8Array(W * H);
      const q = [sy * W + sx]; seen[q[0]] = 1;
      for (let qi = 0; qi < q.length; qi++) {
        const i = q[qi], x = i % W, y = Math.floor(i / W);
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
          const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
          const ni = ny * W + nx; const t = tiles[ni];
          if (!seen[ni] && (t === T_FLOOR || t === T_DOOR)) { seen[ni] = 1; q.push(ni); }
        });
      }
      let ok = true;
      for (let i = 0; i < W * H; i++) if (tiles[i] === T_FLOOR && !seen[i]) { ok = false; break; }
      last = { tiles, room, names, doors, seed: s };
      if (ok) return last;
    }
    return last;
  }

  const tileAt = (G, x, y) => { const tx = Math.floor(x), ty = Math.floor(y); return (tx < 0 || ty < 0 || tx >= W || ty >= H) ? T_WALL : G.tiles[ty * W + tx]; };
  const doorAt = (G, tx, ty) => G.doorMap[ty * W + tx];
  function blocksSight(G, x, y) {
    const t = tileAt(G, x, y);
    if (t === T_WALL) return true;
    if (t === T_DOOR) return !doorAt(G, Math.floor(x), Math.floor(y)).open;
    return false;
  }
  function blocksBullet(G, x, y) {
    const t = tileAt(G, x, y);
    if (t === T_WALL || t === T_COVER || t === T_WINDOW) return true;
    if (t === T_DOOR) return !doorAt(G, Math.floor(x), Math.floor(y)).open;
    return false;
  }
  function blocksMove(G, x, y) {
    const t = tileAt(G, x, y);
    if (t === T_FLOOR) return false;
    if (t === T_DOOR) return !doorAt(G, Math.floor(x), Math.floor(y)).open;
    return true;
  }
  function canStand(G, x, y, r) {
    return !blocksMove(G, x - r, y - r) && !blocksMove(G, x + r, y - r) && !blocksMove(G, x - r, y + r) && !blocksMove(G, x + r, y + r);
  }
  function moveBy(G, a, dx, dy) {
    const r = 0.3;
    if (canStand(G, a.x + dx, a.y, r)) a.x += dx;
    if (canStand(G, a.x, a.y + dy, r)) a.y += dy;
  }
  function los(G, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, n = Math.ceil(Math.hypot(dx, dy) / 0.2);
    for (let i = 1; i < n; i++) if (blocksSight(G, x1 + dx * i / n, y1 + dy * i / n)) return false;
    return true;
  }
  /* Bullet path: first obstacle. ignoreNear: cover tiles within that distance of the shooter are skipped (firing over one's own cover). */
  function bulletClear(G, x1, y1, x2, y2, ignoreNear) {
    const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy), n = Math.ceil(d / 0.1);
    for (let i = 1; i < n; i++) {
      const px = x1 + dx * i / n, py = y1 + dy * i / n;
      if (blocksBullet(G, px, py)) {
        if (ignoreNear && tileAt(G, px, py) === T_COVER && Math.hypot(px - x1, py - y1) < ignoreNear) continue;
        return false;
      }
    }
    return true;
  }
  VG.los = los; VG.bulletClear = bulletClear;

  /* Cone of light : returns the polygon and marks the tiles seen (the memory of the map). */
  function castPoly(G, x, y, ang, fov, range, n, mark) {
    const pts = [];
    if (fov < TAU - 0.01) pts.push([x, y]);
    for (let i = 0; i <= n; i++) {
      const a = fov >= TAU - 0.01 ? (TAU * i / n) : (ang - fov / 2 + fov * i / n);
      const c = Math.cos(a), s = Math.sin(a);
      let r = 0, hitWall = false;
      while (r < range) {
        r += 0.12;
        const px = x + c * r, py = y + s * r;
        const tx = Math.floor(px), ty = Math.floor(py);
        if (tx < 0 || ty < 0 || tx >= W || ty >= H) { hitWall = true; break; }
        if (mark) mark[ty * W + tx] = 1;
        if (blocksSight(G, px, py)) { hitWall = true; break; }
      }
      const rr = hitWall ? r + 0.3 : r;
      pts.push([x + c * rr, y + s * rr]);
    }
    return pts;
  }

  /* ---------------------------------------------------------------- chemins (A*) */
  function astar(G, sx, sy, gx, gy, opts) {
    opts = opts || {};
    const blocked = (tx, ty) => {
      if (tx < 0 || ty < 0 || tx >= W || ty >= H) return true;
      const t = G.tiles[ty * W + tx];
      if (t === T_FLOOR) return false;
      if (t === T_DOOR) {
        const d = G.doorMap[ty * W + tx];
        if (d.open) return false;
        if (!opts.doors) return true;
        return d.locked && !opts.locked;
      }
      return true;
    };
    const start = sy * W + sx, goal = gy * W + gx;
    if (start === goal) return [];
    const g = new Float32Array(W * H).fill(1e9), from = new Int32Array(W * H).fill(-1), closed = new Uint8Array(W * H);
    const open = [start]; g[start] = 0;
    const h = (i) => { const dx = Math.abs((i % W) - gx), dy = Math.abs(Math.floor(i / W) - gy); return Math.max(dx, dy) + 0.41 * Math.min(dx, dy); };
    const f = new Float32Array(W * H); f[start] = h(start);
    let found = false;
    while (open.length) {
      let bi = 0;
      for (let k = 1; k < open.length; k++) if (f[open[k]] < f[open[bi]]) bi = k;
      const cur = open.splice(bi, 1)[0];
      if (cur === goal) { found = true; break; }
      closed[cur] = 1;
      const cx = cur % W, cy = Math.floor(cur / W);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (blocked(nx, ny) && !(nx === gx && ny === gy && opts.goalAny)) continue;
        if (dx && dy && (blocked(cx + dx, cy) || blocked(cx, cy + dy))) continue;
        const ni = ny * W + nx; if (closed[ni]) continue;
        const isDoor = G.tiles[ni] === T_DOOR && !G.doorMap[ni].open;
        const ng = g[cur] + (dx && dy ? 1.41 : 1) + (isDoor ? 3 : 0);
        if (ng < g[ni]) { g[ni] = ng; from[ni] = cur; f[ni] = ng + h(ni); if (!open.includes(ni)) open.push(ni); }
      }
    }
    if (!found) return null;
    const path = [];
    for (let i = goal; i !== start && i >= 0; i = from[i]) path.push([(i % W) + 0.5, Math.floor(i / W) + 0.5]);
    return path.reverse();
  }
  VG.astar = astar;

  /* ---------------------------------------------------------------- journal et score */
  function log(G, txt, d, kind) {
    const e = { t: G.t, txt, d: d || null, kind: kind || (d ? "score" : "info") };
    G.log.push(e);
    if (d) for (const k in d) G.score[k] += d[k];
    G.ticker.push({ txt, t: G.t, kind: e.kind });
    if (G.ticker.length > 6) G.ticker.shift();
    return e;
  }
  const isSuspect = (a) => a.kind === "compagnon" || a.kind === "bandit" || a.kind === "meneur";
  const isSurrendered = (s) => s.state === "genoux" || s.state === "entrave";
  const label = (a) => (VG.TYPES[a.kind] ? VG.TYPES[a.kind].nom : "Agent") + " n°" + a.id;

  /* ---------------------------------------------------------------- nouvelle mission */
  VG.credits = function (conf) {
    let c = 6;
    VG.CORPS.forEach((k) => { c += clamp(Math.floor(((conf[k.id] != null ? conf[k.id] : 50) - 40) / 10), 0, 4); });
    return c;
  };
  VG.coutCharge = (ids) => ids.reduce((s, id) => s + VG.EQUIP_BY_ID[id].cout, 0);

  VG.nouvelleMission = function (opts) {
    const m = VG.MISSIONS[opts.missionIdx];
    const seed = opts.seed != null ? opts.seed : (Date.now() % 1000000);
    const map = buildMap(m, seed);
    const rand = VG.rng(map.seed + 31);
    const G = {
      mission: m, missionIdx: opts.missionIdx, seed: map.seed, diff: opts.diff || "normal", players: opts.players || 1,
      conf: Object.assign({ corp: 50, par: 50, mag: 50, mil: 50 }, opts.confiance || {}),
      dejaReussie: !!opts.dejaReussie,
      tiles: map.tiles, room: map.room, roomNames: map.names, doors: map.doors, doorMap: {}, rand,
      actors: [], agents: [], items: [], thrown: [], clouds: [], flashes: [], tracers: [], sensors: [], mirrors: [], intel: [],
      seen: new Uint8Array(W * H), polys: [], t: 0, status: "play", endT: 0, log: [], ticker: [], nextId: 1, checkT: 0,
      score: { f: 0, d: 0, p: 0, m: 0 },
      stats: { shots: 0, shouts: 0, lethalJust: 0, lethalNoWarn: 0, lethalUnjust: 0, civHurt: 0, civDead: 0, compKilled: 0, compHurt: 0,
        surrenders: 0, cleanSurrenders: 0, arrested: 0, civSecured: 0, evidence: 0, healed: 0, bledOut: 0, agentsDown: 0, agentsDead: 0,
        friendly: 0, flash: 0, gaz: 0, mirror: 0, warnShots: 0, hostageHurt: 0, hostageDead: 0, doorsMirrored: 0, kneelShot: 0, dazzled: 0 },
      dirty: true, headless: !!opts.headless
    };
    G.doors.forEach((d) => { G.doorMap[d.idx] = d; });
    log(G, "Mission « " + m.nom + " » : graine de placement " + G.seed + ", difficulté " + G.diff + ", " + G.players + " joueur(s).", null, "info");

    /* agents */
    const loadouts = opts.charge || VG.CHARGE_DEFAUT;
    for (let i = 0; i < 2; i++) {
      const gear = (loadouts[i] || []).filter((id) => VG.EQUIP_BY_ID[id]).slice(0, 3);
      G.agents.push(mkAgent(G, i, gear, m.start[i], i === 0 ? "Aelius" : "Marcus"));
    }
    G.agents[1].pl = G.players >= 2 ? 2 : 0;
    if (opts.auxiliaires) opts.auxiliaires.forEach((role) => {
      const a = mkAgent(G, 2, [], m.start[2], role === "milicien" ? "Milicien" : "Frère infirmier");
      a.pl = 0; a.role = role; a.kit = role === "infirmier"; a.hp = a.maxhp = 90; G.agents.push(a);
    });

    /* placement des personnages */
    const names = map.names;
    const startSpots = m.start.map((p) => ({ x: p[0], y: p[1] }));
    const place = (room, minGap) => {
      const ri = names.indexOf(room);
      const cand = [];
      for (let i = 0; i < W * H; i++) {
        if (map.room[i] !== ri || G.tiles[i] !== T_FLOOR) continue;
        const x = (i % W) + 0.5, y = Math.floor(i / W) + 0.5;
        if (G.doors.some((d) => Math.abs(d.x + 0.5 - x) < 1.6 && Math.abs(d.y + 0.5 - y) < 1.6)) continue;
        if (startSpots.some((p) => Math.hypot(p.x - x, p.y - y) < 7)) continue;
        cand.push({ x, y });
      }
      for (let tries = 0; tries < 80 && cand.length; tries++) {
        const c = cand[Math.floor(rand() * cand.length)];
        if (!G.actors.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < minGap)) return c;
      }
      return cand.length ? cand[Math.floor(rand() * cand.length)] : { x: m.start[0][0], y: m.start[0][1] };
    };
    m.spawns.forEach((sp) => { for (let k = 0; k < sp.n; k++) { const c = place(sp.room, 2.2); G.actors.push(mkActor(G, sp.kind, c.x, c.y, sp.room)); } });
    (m.geoliers || []).forEach((gl) => {
      const c = place(gl.room, 3);
      const holder = mkActor(G, "meneur", c.x, c.y, gl.room);
      holder.holderOf = [];
      G.actors.push(holder);
      for (let k = 0; k < gl.otages; k++) {
        const ri = names.indexOf(gl.room);
        let best = null;
        for (let tries = 0; tries < 60 && !best; tries++) {
          const ox = c.x + (rand() * 2 - 1) * 2.6, oy = c.y + (rand() * 2 - 1) * 2.6;
          if (map.room[Math.floor(oy) * W + Math.floor(ox)] === ri && tileAt(G, ox, oy) === T_FLOOR && Math.hypot(ox - c.x, oy - c.y) > 1 &&
            !G.actors.some((o) => Math.hypot(o.x - ox, o.y - oy) < 0.9)) best = { x: Math.floor(ox) + 0.5, y: Math.floor(oy) + 0.5 };
        }
        best = best || { x: c.x + 1, y: c.y };
        const h = mkActor(G, "civil", best.x, best.y, gl.room);
        h.state = "otage"; h.hostageOf = holder.id; h.threatT = 0;
        holder.holderOf.push(h.id);
        G.actors.push(h);
      }
    });
    const lots = (m.preuves && m.preuves.lots) || [];
    lots.forEach((lot) => { for (let k = 0; k < lot.n; k++) { const c = place(lot.room, 1.5); G.items.push({ id: G.nextId++, kind: "preuve", x: c.x, y: c.y, taken: false, room: lot.room }); } });
    G.preuvesRequises = !!(m.preuves && m.preuves.requises);

    /* renseignements des corps intermédiaires */
    const planConnu = G.conf.mag >= 60;
    if (planConnu) for (let i = 0; i < W * H; i++) if (G.tiles[i] !== T_WALL || hasFloorNeighbour(G, i)) G.seen[i] = 1;
    const addIntel = (corps, filter, type) => {
      const level = G.conf[corps] >= 80 ? 2 : G.conf[corps] >= 60 ? 1 : 0;
      if (!level) return;
      const pool = type === "preuve" ? G.items : G.actors;
      if (level === 2) pool.filter(filter).forEach((o) => G.intel.push({ corps, type, x: o.x, y: o.y, n: 1, exact: true, ref: o.id, refItem: type === "preuve" }));
      else {
        const by = {};
        pool.filter(filter).forEach((o) => { by[o.room] = (by[o.room] || 0) + 1; });
        Object.keys(by).forEach((r) => { const rc = m.rooms[r]; G.intel.push({ corps, type, x: rc[0] + rc[2] / 2, y: rc[1] + rc[3] / 2, n: by[r], exact: false, room: r }); });
      }
    };
    addIntel("corp", (o) => o.kind === "compagnon", "compagnon");
    addIntel("par", (o) => o.kind === "civil", "civil");
    addIntel("mag", () => true, "preuve");
    addIntel("mil", (o) => o.kind === "bandit" || o.kind === "meneur", "arme");
    const parts = [];
    VG.CORPS.forEach((k) => { const lv = G.conf[k.id] >= 80 ? "positions exactes" : G.conf[k.id] >= 60 ? "indices par pièce" : "aucun renseignement"; parts.push(k.court + " (" + G.conf[k.id] + ") : " + lv); });
    log(G, "Renseignements pré-mission : " + parts.join(" ; ") + ".", null, "info");
    G.totalSuspects = G.actors.filter(isSuspect).length;
    G.totalCivils = G.actors.filter((a) => a.kind === "civil").length;
    updateVision(G);
    return G;
  };
  function hasFloorNeighbour(G, i) {
    const x = i % W, y = Math.floor(i / W);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (G.tiles[ny * W + nx] !== T_WALL) return true;
    }
    return false;
  }

  function mkAgent(G, i, gear, pos, name) {
    const a = {
      id: 100 + i, kind: "agent", name, pl: i === 0 ? 1 : 0, x: pos[0], y: pos[1], ang: 0, hp: 100, maxhp: 100, gear, charges: {},
      active: null, ammoNL: true, vest: gear.includes("gilet"), shield: gear.includes("pavois"), tool: gear.includes("effraction"),
      kit: gear.includes("trousse"), nl: gear.includes("nonletal"), fireCd: 0, shoutCd: 0, meleeCd: 0, gadCd: 0, act: null, stun: 0, down: false, dead: false,
      bleedT: 35, order: 1, orderPt: null, orderAng: 0, path: null, repath: 0, doorPlan: null, moving: false, role: "garde", vis: true,
      gas: 0, lastHurt: -9, orderT: 0
    };
    gear.forEach((id) => { const e = VG.EQUIP_BY_ID[id]; if (e.charges) a.charges[id] = e.charges; });
    a.active = usable(a)[0] || null;
    return a;
  }
  const usable = (a) => a.gear.filter((id) => (id === "miroir" || id === "flash" || id === "gaz") && a.charges[id] > 0);

  function mkActor(G, kind, x, y, room) {
    const ty = VG.TYPES[kind], df = VG.DIFF[G.diff];
    const res = Math.round((ty.res || 0) * df.res);
    return {
      id: G.nextId++, kind, x, y, room, ang: G.rand() * TAU, hp: ty.hp, maxhp: ty.hp, state: "calme", res, resMax: res,
      armed: !!ty.armed, stun: 0, react: 0, fireCd: 0, meleeCd: 0, aimT: 0, threatUntil: -1, warned: false, wounded: false, vis: false, seenOnce: false,
      lastSeenT: -99, lastSeen: null, soigne: false, bleedT: 45, hostageOf: null, holderOf: null, path: null, repath: 0, coverPos: null, panicT: 0,
      threatPt: null, tgt: null, hesitated: false, shoutedBy: {}, gassed: false
    };
  }

  /* ---------------------------------------------------------------- bruit et alerte */
  function alert(G, s, why, pt) {
    if (s.state !== "calme" || !isSuspect(s)) return;
    const df = VG.DIFF[G.diff], ty = VG.TYPES[s.kind];
    s.state = "vigilant"; s.react = ty.reaction * df.reaction; s.alertT = G.t;
    if (pt) s.ang = Math.atan2(pt.y - s.y, pt.x - s.x);
    log(G, label(s) + " est alerté (" + why + "), il réagira dans " + s.react.toFixed(1) + " s.", null, "info");
  }
  function noise(G, x, y, r, why) {
    G.actors.forEach((a) => {
      if (a.state === "neutralise") return;
      const d = Math.hypot(a.x - x, a.y - y);
      if (isSuspect(a) && a.state === "calme" && d <= r) alert(G, a, why, { x, y });
      if (a.kind === "civil" && (a.state === "calme") && d <= r * 0.85 && why !== "porte") panic(G, a, { x, y });
    });
  }
  function panic(G, c, pt) {
    if (c.state !== "calme") return;
    c.state = "panique"; c.panicT = 10; c.threatPt = pt;
  }

  /* ---------------------------------------------------------------- vision */
  function sensorsOf(G) {
    const out = [];
    G.agents.forEach((a) => {
      if (a.hp <= 0 || a.role !== "garde") return;
      out.push({ x: a.x, y: a.y, ang: a.ang, fov: 100 * D2R, range: 14, halo: 2.4, blind: a.stun > 0 });
    });
    G.mirrors.forEach((mi) => out.push({ x: mi.x, y: mi.y, ang: mi.ang, fov: 170 * D2R, range: 10, halo: 1.2, blind: false, mirror: true }));
    return out;
  }
  function sees(G, s, tx, ty) {
    if (s.blind) return false;
    const dx = tx - s.x, dy = ty - s.y, d = Math.hypot(dx, dy);
    if (d > s.range) return false;
    if (d > s.halo && Math.abs(angDiff(Math.atan2(dy, dx), s.ang)) > s.fov / 2) return false;
    return los(G, s.x, s.y, tx, ty);
  }
  function updateVision(G) {
    const sensors = sensorsOf(G);
    G.sensors = sensors;
    G.actors.forEach((a) => {
      a.vis = false;
      for (const s of sensors) if (sees(G, s, a.x, a.y)) { a.vis = true; break; }
      if (a.vis) a.seenOnce = true;
    });
    G.items.forEach((it) => { it.vis = false; for (const s of sensors) if (sees(G, s, it.x, it.y)) { it.vis = true; it.seenOnce = true; break; } });
    if (!G.headless) {
      const polys = [];
      sensors.forEach((s) => {
        if (s.blind) return;
        polys.push(castPoly(G, s.x, s.y, s.ang, s.fov, s.range, 80, G.seen));
        polys.push(castPoly(G, s.x, s.y, 0, TAU, s.halo, 36, G.seen));
      });
      G.polys = polys;
    } else {
      sensors.forEach((s) => { // headless: mark the tile under each sensor so that "seen" stays meaningful
        const tx = Math.floor(s.x), ty = Math.floor(s.y); if (tx >= 0 && ty >= 0 && tx < W && ty < H) G.seen[ty * W + tx] = 1;
      });
    }
  }

  /* ---------------------------------------------------------------- effets sur les suspects */
  function surrender(G, s, how) {
    if (isSurrendered(s) || s.state === "neutralise" || s.state === "blesse") return;
    s.state = "genoux"; s.armed = false; s.stun = 0; s.aimT = 0; s.threatUntil = -1; s.tgt = null;
    G.stats.surrenders++;
    const clean = !s.wounded;
    if (clean) G.stats.cleanSurrenders++;
    log(G, label(s) + " se rend (" + how + ") : il lâche son arme et s'agenouille.", clean ? { f: 4, m: 3 } : { m: 3 }, "score");
  }
  /* Applies a loss of resolution; logs the calculation; surrenders at 0. */
  function lowerRes(G, s, amount, why, extraStun) {
    if (s.state === "neutralise" || isSurrendered(s) || s.state === "blesse") return;
    const before = s.res;
    s.res = Math.max(0, Math.round((s.res - amount) * 10) / 10);
    if (extraStun) s.stun = Math.max(s.stun, extraStun);
    if (s.state === "calme") alert(G, s, why);
    log(G, label(s) + " : résolution " + Math.round(before) + " vers " + Math.round(s.res) + " (" + why + ").", null, "calcul");
    if (s.res <= 0) surrender(G, s, why);
  }

  VG.shout = shout;
  function shout(G, a) {
    if (a.shoutCd > 0 || a.hp <= 0) return false;
    a.shoutCd = 1.2; G.stats.shouts++;
    log(G, a.name + " crie : « Garde de la cité, à terre ! »", null, "info");
    const agentsViewing = (s) => G.agents.filter((o) => o.hp > 0 && o.role === "garde" && Math.hypot(o.x - s.x, o.y - s.y) < 12 && los(G, o.x, o.y, s.x, s.y)).length;
    G.actors.forEach((s) => {
      if (s.state === "neutralise") return;
      const d = Math.hypot(s.x - a.x, s.y - a.y);
      if (d > 8 || !los(G, a.x, a.y, s.x, s.y)) return;
      if (s.kind === "civil") {
        if (s.state === "calme" || s.state === "panique") { s.state = "aterre"; log(G, "Un innocent se met à terre sur la sommation.", null, "info"); }
        return;
      }
      if (isSurrendered(s) || s.state === "blesse") return;
      const ty = VG.TYPES[s.kind];
      const diff = Math.abs(angDiff(Math.atan2(s.y - a.y, s.x - a.x), a.ang));
      const cone = diff <= 35 * D2R ? 1 : diff <= 70 * D2R ? 0.7 : 0.4;
      const dis = Math.max(0.25, 1 - d / 10);
      const surprise = s.state === "calme" ? 14 : 0;
      const nb = agentsViewing(s);
      const num = 4 * nb;
      const stunB = s.stun > 0 ? 10 : 0;
      let base = 32 * cone * dis * ty.sens;
      let note = "";
      if (s.state === "retranche") {
        const flank = Math.abs(angDiff(Math.atan2(a.y - s.y, a.x - s.x), s.ang)) > 80 * D2R;
        if (!flank) { base *= 0.5; note = ", retranché : moitié"; }
      }
      const total = base + surprise + num + stunB;
      s.shoutedBy[a.id] = true; s.warned = true;
      const explain = "sommation sur " + label(s) + " : (32 × cône " + cone + " × distance " + dis.toFixed(2) + " × sensibilité " + ty.sens + ")" + note + " + surprise " + surprise + " + effectifs " + num + " + sidération " + stunB + " = " + total.toFixed(1);
      if (!s.firstWarnDone) { s.firstWarnDone = true; log(G, explain, { m: 2 }, "calcul"); lowerRes(G, s, total, "sommation"); }
      else { log(G, explain, null, "calcul"); lowerRes(G, s, total, "sommation"); }
    });
    noise(G, a.x, a.y, 8, "sommation"); // the others, out of sight, hear it and wake up
    return true;
  }

  /* ---------------------------------------------------------------- tirs */
  function threat(G, s) { return s.armed && G.t < s.threatUntil && s.stun <= 0 && !isSurrendered(s); }

  function kill(G, c, by) {
    c.state = "neutralise"; c.hp = 0; c.aimT = 0;
    if (c.kind === "compagnon") G.stats.compKilled++;
    if (c.kind === "civil") G.stats.civDead++;
    if (c.holderOf) c.holderOf.forEach((id) => { const h = G.actors.find((o) => o.id === id); if (h && h.state === "otage") h.state = "aterre"; });
  }
  function wound(G, c) {
    if (c.hp <= 35 && c.state !== "blesse" && c.state !== "neutralise") {
      c.state = "blesse"; c.armed = false; c.aimT = 0; c.stun = 0; c.wounded = true;
      if (c.holderOf) c.holderOf.forEach((id) => { const h = G.actors.find((o) => o.id === id); if (h && h.state === "otage") h.state = "aterre"; });
    }
  }

  function resolveHit(G, a, c, nl) {
    if (c.kind === "agent") {
      const dmg = nl ? 6 : 20;
      c.hp = Math.max(c.hp - dmg, c.hp > 0 ? 0 : c.hp);
      G.stats.friendly++;
      log(G, "Tir fratricide : " + a.name + " touche " + c.name + " (-" + dmg + " pv).", { f: -10, m: -20 }, "score");
      if (c.hp <= 0) agentDown(G, c);
      return;
    }
    if (c.kind === "civil") {
      const dmg = nl ? 15 : 45;
      c.hp -= dmg; G.stats.civHurt++;
      if (c.state === "calme") panic(G, c, { x: a.x, y: a.y });
      if (c.hp <= 0) { kill(G, c, a); log(G, "Un innocent est tué par un tir de " + a.name + ".", { d: -45, p: -45, f: -30 }, "score"); }
      else { wound(G, c); log(G, "Un innocent est blessé par un tir de " + a.name + ".", { d: -25, p: -25, f: nl ? -5 : -15 }, "score"); }
      return;
    }
    // suspect
    if (isSurrendered(c)) {
      G.stats.kneelShot++;
      if (nl) { log(G, "Tir non létal sur " + label(c) + " déjà à genoux.", { f: -10, d: -10 }, "score"); return; }
      c.hp -= 45;
      log(G, a.name + " tire sur " + label(c) + " qui s'est rendu.", { f: -30, d: -30 }, "score");
      if (c.hp <= 0) kill(G, c, a); else wound(G, c);
      return;
    }
    if (nl) {
      c.stun = Math.max(c.stun, 3); c.hp = Math.max(c.hp - 5, 50);
      lowerRes(G, c, 45, "balle non létale de " + a.name, 3);
      return;
    }
    const wasThreat = threat(G, c);
    const warned = c.warned;
    c.hp -= 45;
    c.wounded = true;
    if (c.state === "calme") alert(G, c, "touché");
    if (c.kind === "compagnon") G.stats.compHurt++;
    const died = c.hp <= 0;
    if (died) kill(G, c, a); else wound(G, c);
    const verbe = died ? "abat" : "blesse (" + Math.round(c.hp) + " pv restants)";
    if (c.kind === "compagnon") {
      G.stats.lethalUnjust++;
      log(G, a.name + " " + verbe + " un compagnon abusé désarmé.", died ? { f: -35, d: -45 } : { f: -35, d: -20 }, "score");
    } else if (wasThreat) {
      if (warned) { G.stats.lethalJust++; log(G, a.name + " " + verbe + " " + label(c) + " qui le visait (légitime défense, sommation entendue).", { f: -6 }, "score"); }
      else { G.stats.lethalNoWarn++; log(G, a.name + " " + verbe + " " + label(c) + " qui le visait, sans sommation préalable.", { f: -10, m: -8 }, "score"); }
    } else {
      G.stats.lethalUnjust++;
      log(G, a.name + " " + verbe + " " + label(c) + " qui ne le visait pas : tir injustifié.", { f: -30, d: -25 }, "score");
    }
  }

  function fire(G, a, ax, ay) {
    if (a.fireCd > 0 || a.stun > 0 || a.hp <= 0 || a.role !== "garde") return false;
    a.fireCd = 0.38; G.stats.shots++;
    const nl = a.nl && a.ammoNL;
    const ang = Math.atan2(ay - a.y, ax - a.x); a.ang = ang;
    noise(G, a.x, a.y, 9, "coup de feu");
    const cs = Math.cos(ang), sn = Math.sin(ang);
    let hit = null, ex = a.x, ey = a.y;
    for (let r = 0.5; r <= 13; r += 0.1) {
      const px = a.x + cs * r, py = a.y + sn * r;
      ex = px; ey = py;
      if (blocksBullet(G, px, py)) break;
      let found = null;
      for (const o of G.actors) if (o.state !== "neutralise" && Math.hypot(o.x - px, o.y - py) < 0.4) { found = o; break; }
      if (!found) for (const o of G.agents) if (o !== a && o.hp > 0 && o.role === "garde" && Math.hypot(o.x - px, o.y - py) < 0.35) { found = o; break; }
      if (found) { hit = found; break; }
    }
    G.tracers.push({ x1: a.x, y1: a.y, x2: ex, y2: ey, t: 0.12, kind: "agent" });
    if (hit) { resolveHit(G, a, hit, nl); return true; }
    // coup de semonce : passe près d'un suspect qui hésite
    let warned = 0;
    G.actors.forEach((s) => {
      if (!isSuspect(s) || s.state === "calme" || isSurrendered(s) || s.state === "blesse" || s.state === "neutralise") return;
      const dx = s.x - a.x, dy = s.y - a.y, along = dx * cs + dy * sn, perp = Math.abs(-dx * sn + dy * cs);
      if (along < 0.8 || along > 11 || perp > 1.5 || !los(G, a.x, a.y, s.x, s.y)) return;
      warned++;
      const amount = s.kind === "meneur" ? 18 : 35;
      lowerRes(G, s, amount, "coup de semonce de " + a.name);
    });
    if (warned) G.stats.warnShots++;
    else if (G.stats.shots < 4) log(G, a.name + " tire dans le vide.", null, "info");
    return true;
  }

  function melee(G, a) {
    if (a.meleeCd > 0 || a.stun > 0 || a.hp <= 0 || a.role !== "garde") return false;
    a.meleeCd = 0.9;
    let best = null, bd = 1.35;
    G.actors.forEach((s) => {
      if (s.state === "neutralise" || s.state === "otage") return;
      const d = Math.hypot(s.x - a.x, s.y - a.y);
      if (d < bd && (d < 0.8 || Math.abs(angDiff(Math.atan2(s.y - a.y, s.x - a.x), a.ang)) < 70 * D2R)) { best = s; bd = d; }
    });
    if (!best) return false;
    if (best.kind === "civil") { best.hp -= 10; log(G, a.name + " bouscule un innocent.", { d: -10, p: -5 }, "score"); if (best.state === "calme") panic(G, best, a); return true; }
    if (isSurrendered(best) || best.state === "blesse") return false;
    noise(G, a.x, a.y, 4, "coup");
    best.hp = Math.max(best.hp - 8, 50);
    let amount = 50;
    if (best.state === "retranche" && Math.abs(angDiff(Math.atan2(a.y - best.y, a.x - best.x), best.ang)) <= 80 * D2R) amount = 25;
    lowerRes(G, best, amount, "coup au corps de " + a.name, 2.5);
    return true;
  }

  function agentDown(G, a) {
    if (a.down || a.dead) return;
    a.hp = 0; a.down = true; a.act = null; a.bleedT = 35;
    G.stats.agentsDown++;
    log(G, a.name + " est à terre ! Il faut le soigner (E) dans les 35 s.", { m: -15, p: -6 }, "score");
  }

  /* ---------------------------------------------------------------- gadgets */
  function cycleGadget(a, dir) {
    const list = usable(a);
    if (!list.length) { a.active = null; return; }
    const i = list.indexOf(a.active);
    a.active = list[(i + (dir || 1) + list.length) % list.length];
  }
  function useGadget(G, a, ax, ay) {
    if (a.gadCd > 0 || a.hp <= 0 || a.stun > 0) return false;
    const id = a.active;
    if (!id || !(a.charges[id] > 0)) { cycleGadget(a, 1); return false; }
    if (id === "miroir") {
      const d = doorFacing(G, a, 1.8, true);
      if (!d || d.open) { log(G, "Le miroir se glisse sous une porte fermée : placez-vous face à elle.", null, "info"); return false; }
      const dx = Math.sign(d.x + 0.5 - a.x) * (Math.abs(d.x + 0.5 - a.x) >= Math.abs(d.y + 0.5 - a.y) ? 1 : 0);
      const dy = dx ? 0 : Math.sign(d.y + 0.5 - a.y);
      a.charges.miroir--; a.gadCd = 0.6; G.stats.mirror++;
      d.mirrored = true;
      G.mirrors.push({ x: d.x + 0.5 + dx * 0.9, y: d.y + 0.5 + dy * 0.9, ang: Math.atan2(dy, dx), t: 5, door: d.idx });
      log(G, a.name + " glisse le miroir sous la porte (" + a.charges.miroir + " restants) : la pièce est visible 5 s.", null, "info");
      if (a.charges.miroir <= 0) cycleGadget(a, 1);
      return true;
    }
    if (id === "flash" || id === "gaz") {
      a.charges[id]--; a.gadCd = 0.8;
      const ang = Math.atan2(ay - a.y, ax - a.x); a.ang = ang;
      const maxR = Math.min(9, Math.hypot(ax - a.x, ay - a.y));
      let lx = a.x, ly = a.y;
      for (let r = 0.3; r <= maxR; r += 0.15) {
        const px = a.x + Math.cos(ang) * r, py = a.y + Math.sin(ang) * r, t = tileAt(G, px, py);
        if (t === T_WALL || t === T_WINDOW || (t === T_DOOR && !doorAt(G, Math.floor(px), Math.floor(py)).open)) break;
        lx = px; ly = py;
      }
      G.thrown.push({ type: id, x: a.x, y: a.y, sx: a.x, sy: a.y, tx: lx, ty: ly, t: 0, dur: 0.7, by: a.id });
      log(G, a.name + " lance " + (id === "flash" ? "une grenade aveuglante" : "une grenade incapacitante") + " (" + a.charges[id] + " restantes).", null, "info");
      if (a.charges[id] <= 0) cycleGadget(a, 1);
      return true;
    }
    return false;
  }
  /* Door in front of the agent (closest, within reach, roughly facing). */
  function doorFacing(G, a, reach, closedOnly) {
    let best = null, bd = reach;
    G.doors.forEach((d) => {
      if (closedOnly && d.open) return;
      const dx = d.x + 0.5 - a.x, dy = d.y + 0.5 - a.y, dd = Math.hypot(dx, dy);
      if (dd > bd) return;
      if (dd > 1.0 && Math.abs(angDiff(Math.atan2(dy, dx), a.ang)) > 85 * D2R) return;
      best = d; bd = dd;
    });
    return best;
  }
  function explode(G, th) {
    if (th.type === "flash") {
      G.stats.flash++;
      G.flashes.push({ x: th.tx, y: th.ty, t: 0.5 });
      noise(G, th.tx, th.ty, 8, "explosion");
      G.actors.forEach((s) => {
        if (s.state === "neutralise") return;
        const d = Math.hypot(s.x - th.tx, s.y - th.ty);
        if (d > 5 || !los(G, th.tx, th.ty, s.x, s.y)) return;
        if (isSuspect(s)) lowerRes(G, s, 45, "grenade aveuglante", 4);
        else if (s.kind === "civil") { s.stun = Math.max(s.stun, 3); if (s.state === "calme") panic(G, s, { x: th.tx, y: th.ty }); }
      });
      G.agents.forEach((o) => {
        if (o.hp <= 0 || o.role !== "garde") return;
        const d = Math.hypot(o.x - th.tx, o.y - th.ty);
        if (d > 5 || !los(G, th.tx, th.ty, o.x, o.y)) return;
        if (Math.abs(angDiff(Math.atan2(th.ty - o.y, th.tx - o.x), o.ang)) < 90 * D2R) { o.stun = Math.max(o.stun, 1.8); G.stats.dazzled++; log(G, o.name + " est ébloui 1,8 s par la grenade.", { m: -3 }, "score"); }
      });
    } else {
      G.stats.gaz++;
      G.clouds.push({ x: th.tx, y: th.ty, r: 3.2, t: 6.5, tick: 0 });
      noise(G, th.tx, th.ty, 6, "explosion");
    }
  }
  function updateClouds(G, dt) {
    G.clouds.forEach((cl) => {
      cl.t -= dt; cl.tick += dt;
      const inside = (o) => Math.hypot(o.x - cl.x, o.y - cl.y) < cl.r && los(G, cl.x, cl.y, o.x, o.y);
      G.actors.forEach((s) => {
        if (s.state === "neutralise" || !inside(s)) return;
        if (isSuspect(s) && !isSurrendered(s) && s.state !== "blesse") {
          s.stun = Math.max(s.stun, 0.4);
          if (s.state === "calme") alert(G, s, "gaz");
          s.res = Math.max(0, s.res - 9 * dt);
          if (s.res <= 0) surrender(G, s, "gaz incapacitant");
        } else if (s.kind === "civil") {
          s.hp -= 2 * dt; s.stun = Math.max(s.stun, 0.4);
          if (!s.gassed) { s.gassed = true; log(G, "Un innocent est pris dans le gaz.", { p: -8 }, "score"); }
          if (s.state === "calme") panic(G, s, cl);
        }
      });
      G.agents.forEach((o) => {
        if (o.hp <= 0 || !inside(o)) { return; }
        o.gas = 0.5; o.hp = Math.max(1, o.hp - 3 * dt);
      });
    });
    G.clouds = G.clouds.filter((c) => c.t > 0);
  }

  /* ---------------------------------------------------------------- actions (E) */
  const DUR = { open: 0.35, pick: 2.5, pickNoTool: 7, cuff: 1.6, secure: 1.2, heal: 3.2, evidence: 0.6 };
  function pickInteract(G, a, reach) {
    reach = reach || 1.5;
    let best = null, bs = 1e9;
    const consider = (type, target, prio, d) => { const sc = prio + d * 0.3; if (sc < bs) { bs = sc; best = { type, target }; } };
    G.agents.forEach((o) => { if (o !== a && o.hp <= 0 && !o.dead && Math.hypot(o.x - a.x, o.y - a.y) < reach) consider("heal", o, 0, Math.hypot(o.x - a.x, o.y - a.y)); });
    G.actors.forEach((c) => {
      if (c.state === "neutralise") return;
      const d = Math.hypot(c.x - a.x, c.y - a.y);
      if (d > reach) return;
      if (c.state === "blesse" && !c.soigne) consider("heal", c, 0.5, d);
      else if (isSuspect(c) && c.state === "genoux") consider("cuff", c, 1, d);
      else if (isSuspect(c) && c.state === "blesse" && c.soigne) consider("cuff", c, 1.2, d);
      else if (c.kind === "civil" && (c.state === "calme" || c.state === "panique" || c.state === "aterre")) consider("secure", c, 2, d);
      else if (c.kind === "civil" && c.state === "blesse" && c.soigne) consider("secure", c, 2, d);
      else if (c.kind === "civil" && c.state === "otage") consider("otage", c, 2.5, d);
    });
    G.items.forEach((it) => { if (!it.taken && Math.hypot(it.x - a.x, it.y - a.y) < 1.3) consider("evidence", it, 1.5, Math.hypot(it.x - a.x, it.y - a.y)); });
    const d = doorFacing(G, a, 1.4, true);
    if (d) consider(d.locked ? "pick" : "open", d, 3, Math.hypot(d.x + 0.5 - a.x, d.y + 0.5 - a.y));
    return best;
  }
  function startAct(G, a, pi) {
    if (!pi || a.act) return false;
    let dur = DUR[pi.type];
    if (pi.type === "otage") { log(G, "Le geôlier tient encore l'otage : maîtrisez-le d'abord.", null, "info"); return false; }
    if (pi.type === "pick") dur = a.tool ? DUR.pick : DUR.pickNoTool;
    if (pi.type === "heal" && a.kit) dur *= 0.5;
    if (a.role === "infirmier" && pi.type === "heal") dur *= 0.6;
    a.act = { type: pi.type, target: pi.target, t: 0, dur };
    return true;
  }
  function finishAct(G, a) {
    const { type, target } = a.act; a.act = null;
    if (type === "open" || type === "pick") {
      const d = target;
      if (type === "pick") { d.locked = false; if (!a.tool) noise(G, d.x + 0.5, d.y + 0.5, 9, "effraction"); log(G, a.name + " crochète la porte" + (a.tool ? " avec l'outil." : " à la dure : bruit."), null, "info"); }
      d.open = true; G.dirty = true; noise(G, d.x + 0.5, d.y + 0.5, 3, "porte");
      if (d.mirrored && !d.awarded) { d.awarded = true; G.stats.doorsMirrored++; log(G, "Porte inspectée au miroir avant ouverture.", { m: 3 }, "score"); }
    } else if (type === "cuff") {
      target.state = "entrave"; G.stats.arrested++;
      log(G, a.name + " entrave " + label(target) + " (vivant, remis à la justice).", { m: 4 }, "score");
    } else if (type === "secure") {
      target.state = "entrave"; G.stats.civSecured++;
      log(G, a.name + " met un innocent à l'abri.", { p: 6 }, "score");
    } else if (type === "heal") {
      if (target.kind === "agent") { target.hp = 45; target.down = false; target.bleedT = 35; log(G, a.name + " relève " + target.name + " (45 pv).", { p: 12 }, "score"); G.stats.healed++; }
      else {
        target.soigne = true; target.hp = Math.max(target.hp, 50); G.stats.healed++;
        log(G, a.name + " prodigue les premiers soins à " + (target.kind === "civil" ? "un innocent" : label(target)) + ".", { p: 12 }, "score");
      }
    } else if (type === "evidence") {
      target.taken = true; G.stats.evidence++;
      log(G, a.name + " saisit une preuve (" + G.stats.evidence + " sur " + G.items.length + ").", { m: 4 }, "score");
    }
  }

  /* ---------------------------------------------------------------- IA des suspects et des innocents */
  function seesAgent(G, s, a, d) {
    if (a.hp <= 0 || a.role !== "garde") return false;
    const range = s.state === "calme" ? 9 : 12;
    if (d > range) return false;
    if (d > 2.2 && Math.abs(angDiff(Math.atan2(a.y - s.y, a.x - s.x), s.ang)) > 65 * D2R) return false;
    return los(G, s.x, s.y, a.x, a.y);
  }
  function stepPath(G, a, speed, dt, opts) {
    opts = opts || {};
    if (!a.path || !a.path.length) return false;
    const wp = a.path[0];
    const dx = wp[0] - a.x, dy = wp[1] - a.y, d = Math.hypot(dx, dy);
    if (d < 0.12) { a.path.shift(); return a.path.length > 0; }
    const tx = Math.floor(wp[0]), ty = Math.floor(wp[1]);
    const door = doorAt(G, tx, ty);
    if (door && !door.open && d < 1.1) {
      if (opts.openDoors && !a.act) {
        if (door.locked && !a.tool) { a.path = null; return false; }
        startAct(G, a, { type: door.locked ? "pick" : "open", target: door });
      }
      return true;
    }
    const st = Math.min(d, speed * dt);
    moveBy(G, a, dx / d * st, dy / d * st);
    if (opts.face) a.ang = turnTo(a.ang, Math.atan2(dy, dx), 8 * dt);
    return true;
  }
  function pathTo(G, a, gx, gy, opts) {
    const sx = Math.floor(a.x), sy = Math.floor(a.y), tx = Math.floor(gx), ty = Math.floor(gy);
    a.path = astar(G, sx, sy, tx, ty, opts || {});
    return !!a.path;
  }

  function coverSpot(G, s, tgt) {
    let best = null, bd = 1e9;
    for (let cy = Math.floor(s.y) - 5; cy <= Math.floor(s.y) + 5; cy++) for (let cx = Math.floor(s.x) - 5; cx <= Math.floor(s.x) + 5; cx++) {
      if (cx < 1 || cy < 1 || cx >= W - 1 || cy >= H - 1 || G.tiles[cy * W + cx] !== T_COVER) continue;
      const vx = cx + 0.5 - tgt.x, vy = cy + 0.5 - tgt.y, vl = Math.hypot(vx, vy) || 1;
      const px = Math.floor(cx + 0.5 + vx / vl * 1.0), py = Math.floor(cy + 0.5 + vy / vl * 1.0);
      if (G.tiles[py * W + px] !== T_FLOOR) continue;
      if (G.actors.some((o) => o !== s && Math.floor(o.x) === px && Math.floor(o.y) === py)) continue;
      const d = Math.hypot(px + 0.5 - s.x, py + 0.5 - s.y);
      if (d < bd && d < 7) { bd = d; best = { x: px + 0.5, y: py + 0.5 }; }
    }
    return best;
  }

  function updateSuspect(G, s, dt) {
    const ty = VG.TYPES[s.kind], df = VG.DIFF[G.diff];
    s.stun = Math.max(0, s.stun - dt); s.fireCd -= dt; s.react -= dt; s.meleeCd -= dt; s.repath -= dt;
    if (s.state === "neutralise" || s.state === "genoux" || s.state === "entrave") return;
    if (s.state === "blesse") { bleed(G, s, dt); return; }
    if (s.stun > 0) { s.aimT = 0; return; }
    let tgt = null, td = 1e9;
    for (const a of G.agents) { if (a.hp <= 0) continue; const d = Math.hypot(a.x - s.x, a.y - s.y); if (d < td && seesAgent(G, s, a, d)) { tgt = a; td = d; } }
    if (tgt) { s.lastSeen = { x: tgt.x, y: tgt.y }; s.lastSeenT = G.t; }
    s.tgt = tgt;
    if (s.state === "calme") { if (tgt) alert(G, s, "il voit la Garde", tgt); return; }
    if (!tgt && G.t - s.lastSeenT > 4 && s.res < s.resMax) s.res = Math.min(s.resMax, s.res + 1.5 * dt);
    if (tgt) s.ang = turnTo(s.ang, Math.atan2(tgt.y - s.y, tgt.x - s.x), 7 * dt);
    else if (s.lastSeen && G.t - s.lastSeenT < 2.5) s.ang = turnTo(s.ang, Math.atan2(s.lastSeen.y - s.y, s.lastSeen.x - s.x), 4 * dt);
    if (s.kind === "compagnon") {
      if (tgt && s.react <= 0 && s.res > 20 && td < 9) {
        s.threatUntil = -1;
        if (td > 1.0) {
          if (s.repath <= 0 || !s.path || !s.path.length) { pathTo(G, s, tgt.x, tgt.y, { doors: false, goalAny: true }); s.repath = 0.5; }
          stepPath(G, s, 3.5, dt, {});
        } else if (s.meleeCd <= 0) {
          s.meleeCd = 1.1;
          const dmg = 8 * df.degats * (tgt.vest ? 0.6 : 1);
          tgt.hp -= dmg; tgt.lastHurt = G.t;
          log(G, label(s) + " frappe " + tgt.name + " (-" + Math.round(dmg) + " pv).", null, "info");
          if (tgt.hp <= 0) agentDown(G, tgt);
        }
      }
      return;
    }
    // armed suspects
    if (s.state === "retranche" && s.coverPos) {
      const d = Math.hypot(s.coverPos.x - s.x, s.coverPos.y - s.y);
      if (d > 0.15) { if (!s.path || !s.path.length) pathTo(G, s, s.coverPos.x, s.coverPos.y, {}); stepPath(G, s, 3.2, dt, {}); }
    }
    if (tgt && s.react <= 0) {
      if (ty.cover && s.state === "vigilant" && s.res < ty.cover) {
        const spot = coverSpot(G, s, tgt);
        if (spot) { s.state = "retranche"; s.coverPos = spot; s.path = null; log(G, label(s) + " se retranche derrière du mobilier (résolution " + Math.round(s.res) + ").", null, "calcul"); }
      }
      const clear = bulletClear(G, s.x, s.y, tgt.x, tgt.y, 1.3);
      if (td <= ty.portee && clear) {
        s.threatUntil = G.t + 3;
        if (s.aimT <= 0 && s.fireCd <= 0) { s.aimT = 0.55; s.aimTgt = tgt; }
      }
    }
    if (s.aimT > 0) {
      s.aimT -= dt;
      if (s.aimT <= 0 && s.aimTgt) {
        const a = s.aimTgt;
        if (a.hp > 0 && bulletClear(G, s.x, s.y, a.x, a.y, 1.3)) {
          s.fireCd = ty.cadence * df.cadence;
          s.threatUntil = G.t + 3;
          G.tracers.push({ x1: s.x, y1: s.y, x2: a.x, y2: a.y, t: 0.12, kind: "foe" });
          noise(G, s.x, s.y, 8, "coup de feu");
          const dirToShooter = Math.atan2(s.y - a.y, s.x - a.x);
          if (a.shield && Math.abs(angDiff(dirToShooter, a.ang)) < 70 * D2R) log(G, "Le pavois de " + a.name + " arrête la balle de " + label(s) + ".", null, "info");
          else {
            const dmg = ty.degats * df.degats * (a.vest ? 0.6 : 1);
            a.hp -= dmg; a.lastHurt = G.t; if (a.act && a.act.type !== "heal") a.act = null;
            log(G, label(s) + " touche " + a.name + " (-" + Math.round(dmg) + " pv, reste " + Math.max(0, Math.round(a.hp)) + ").", null, "info");
            if (a.hp <= 0) agentDown(G, a);
          }
        }
      }
    }
  }

  function bleed(G, c, dt) {
    if (c.soigne) return;
    c.bleedT -= dt;
    if (c.bleedT <= 0) {
      c.state = "neutralise"; c.hp = 0; G.stats.bledOut++;
      log(G, (c.kind === "civil" ? "Un innocent" : label(c)) + " meurt faute de soins.", { p: -25 }, "score");
      if (c.kind === "civil") G.stats.civDead++;
      if (c.kind === "compagnon") G.stats.compKilled++;
    }
  }

  function updateCivil(G, c, dt) {
    c.stun = Math.max(0, c.stun - dt);
    if (c.state === "blesse") { bleed(G, c, dt); return; }
    if (c.state === "panique") {
      c.panicT -= dt;
      if (c.panicT <= 0) { c.state = "aterre"; return; }
      if (c.stun > 0) return;
      const th = c.threatPt || { x: G.agents[0].x, y: G.agents[0].y };
      let bestA = null, bestD = Math.hypot(c.x - th.x, c.y - th.y) + 0.05;
      for (let k = 0; k < 8; k++) {
        const a = k * TAU / 8, nx = c.x + Math.cos(a) * 0.5, ny = c.y + Math.sin(a) * 0.5;
        if (!canStand(G, nx, ny, 0.3)) continue;
        const d = Math.hypot(nx - th.x, ny - th.y);
        if (d > bestD) { bestD = d; bestA = a; }
      }
      if (bestA != null) moveBy(G, c, Math.cos(bestA) * 3.2 * dt, Math.sin(bestA) * 3.2 * dt);
    }
  }

  function updateHostages(G, dt) {
    G.actors.forEach((h) => {
      if (h.state !== "otage") return;
      const holder = G.actors.find((o) => o.id === h.hostageOf);
      if (!holder || holder.state === "genoux" || holder.state === "entrave" || holder.state === "neutralise" || holder.state === "blesse") { h.state = "aterre"; log(G, "Un otage est libéré.", null, "info"); return; }
      if (holder.state === "vigilant" || holder.state === "retranche") {
        h.threatT += dt;
        if (h.threatT >= 40) {
          h.state = "blesse"; h.hp = 30; h.wounded = true; G.stats.hostageHurt++; G.stats.civHurt++;
          log(G, label(holder) + " blesse un otage : trop tard pour la négociation.", { p: -30 }, "score");
        }
      }
    });
  }
  VG.otageMenace = (G) => {
    let min = null;
    G.actors.forEach((h) => { if (h.state === "otage" && h.threatT > 0) { const r = 40 - h.threatT; if (min == null || r < min) min = r; } });
    return min;
  };

  /* ---------------------------------------------------------------- agents : joueurs et IA */
  function updateAgentBase(G, a, dt) {
    a.fireCd -= dt; a.shoutCd -= dt; a.meleeCd -= dt; a.gadCd -= dt; a.stun = Math.max(0, a.stun - dt); a.gas = Math.max(0, a.gas - dt);
    if (a.hp <= 0 && !a.dead) {
      a.bleedT -= dt;
      if (a.bleedT <= 0) { a.dead = true; G.stats.agentsDead++; log(G, a.name + " succombe à ses blessures.", { m: -25 }, "score"); }
    }
  }
  function speedOf(a) { return 4.2 * (a.shield ? 0.85 : 1) * (a.gas > 0 ? 0.6 : 1); }

  function updateHuman(G, a, inp, dt) {
    if (a.hp <= 0) return;
    const mag = Math.hypot(inp.mx, inp.my);
    a.moving = mag > 0.2;
    if (a.act) {
      if (a.moving || a.stun > 0) a.act = null;
      else { a.act.t += dt; if (a.act.t >= a.act.dur) finishAct(G, a); }
    }
    if (inp.hasAim) a.ang = turnTo(a.ang, Math.atan2(inp.aimY - a.y, inp.aimX - a.x), 14 * dt);
    else if (a.moving) a.ang = turnTo(a.ang, Math.atan2(inp.my, inp.mx), 12 * dt);
    if (a.stun <= 0 && !a.act && a.moving) {
      const sp = speedOf(a) * Math.min(1, mag);
      moveBy(G, a, inp.mx / mag * sp * dt, inp.my / mag * sp * dt);
    }
    if (a.stun > 0) return;
    if (inp.shout) shout(G, a);
    if (inp.fire) fire(G, a, inp.aimX, inp.aimY);
    if (inp.melee) melee(G, a);
    if (inp.gadget) useGadget(G, a, inp.aimX, inp.aimY);
    if (inp.cycle) cycleGadget(a, inp.cycle);
    if (inp.ammo && a.nl) { a.ammoNL = !a.ammoNL; log(G, a.name + " : munitions " + (a.ammoNL ? "non létales" : "létales") + ".", null, "info"); }
    if (inp.interact && !a.act) startAct(G, a, pickInteract(G, a));
    if (inp.order && a === G.agents[0]) giveOrder(G, inp.order, inp.aimX, inp.aimY);
  }

  function giveOrder(G, n, px, py) {
    const lead = G.agents[0];
    G.agents.forEach((a, i) => {
      if (i === 0 || a.pl > 0 || a.role !== "garde") return;
      a.order = n; a.path = null; a.doorPlan = null; a.orderT = G.t;
      a.orderPt = { x: clamp(px, 1, W - 1), y: clamp(py, 1, H - 1) };
      a.orderAng = Math.atan2(py - a.y, px - a.x);
    });
    const names = ["", "suit le chef et couvre ses arrières", "tient la position et couvre l'angle", "se place à la porte et lance une grenade à l'ouverture", "entrave les suspects et met les innocents à l'abri"];
    log(G, "Ordre au binôme : " + names[n] + ".", null, "info");
    G.order = n;
    G.orderMark = { x: px, y: py, t: 2 };
  }

  /* Closest thing the AI can usefully do for order 4 (cuff, secure, heal). */
  function aiWork(G, a) {
    let best = null, bd = 1e9;
    const cand = (type, target, x, y, prio) => {
      const d = Math.hypot(x - a.x, y - a.y) + prio;
      if (d < bd) { bd = d; best = { type, target }; }
    };
    G.agents.forEach((o) => { if (o !== a && o.hp <= 0 && !o.dead) cand("heal", o, o.x, o.y, -4); });
    if (a.role !== "infirmier") G.items.forEach((it) => { if (!it.taken && it.seenOnce) cand("evidence", it, it.x, it.y, 2); });
    G.actors.forEach((c) => {
      if (c.state === "neutralise" || !(c.seenOnce || c.vis)) return;
      if (c.state === "blesse" && !c.soigne) cand("heal", c, c.x, c.y, a.role === "infirmier" ? -3 : 0);
      else if (a.role === "infirmier") return;
      else if (isSuspect(c) && (c.state === "genoux" || (c.state === "blesse" && c.soigne))) cand("cuff", c, c.x, c.y, 0);
      else if (c.kind === "civil" && (c.state === "aterre" || c.state === "calme" || c.state === "panique" || (c.state === "blesse" && c.soigne))) cand("secure", c, c.x, c.y, 1);
    });
    return best;
  }

  /* A partner stands on the line of fire : the AI holds its shot. */
  function friendlyInLine(G, a, tx, ty) {
    const dx = tx - a.x, dy = ty - a.y, L = Math.hypot(dx, dy) || 1;
    for (const o of G.agents) {
      if (o === a || o.hp <= 0 || o.role !== "garde") continue;
      const ox = o.x - a.x, oy = o.y - a.y, along = (ox * dx + oy * dy) / L;
      if (along < 0.3 || along > L) continue;
      if (Math.abs(-ox * dy + oy * dx) / L < 0.75) return true;
    }
    return false;
  }

  function updateAI(G, a, dt) {
    if (a.hp <= 0) return;
    const lead = G.agents[0];
    a.moving = false;
    if (a.act) { a.act.t += dt; if (a.stun > 0) a.act = null; else if (a.act.t >= a.act.dur) finishAct(G, a); if (a.act) return; }
    if (a.stun > 0) return;
    a.repath -= dt;
    const aux = a.role !== "garde";
    // 1. reflexes of the partner: shout, shoot at a real threat, face a visible suspect
    let faceT = null;
    if (!aux) {
      let near = null, nd = 1e9;
      G.actors.forEach((s) => {
        if (!isSuspect(s) || s.state === "neutralise" || isSurrendered(s) || s.state === "blesse") return;
        const d = Math.hypot(s.x - a.x, s.y - a.y);
        if (d < 12 && d < nd && los(G, a.x, a.y, s.x, s.y)) { near = s; nd = d; }
      });
      if (near) {
        faceT = near;
        if (threat(G, near) && a.fireCd <= 0 && nd < 12 && bulletClear(G, a.x, a.y, near.x, near.y, 0) && !friendlyInLine(G, a, near.x, near.y)) { a.ang = Math.atan2(near.y - a.y, near.x - a.x); fire(G, a, near.x, near.y); }
        else if (nd < 8 && a.shoutCd <= 0 && !near.shoutedBy[a.id] && G.t - a.orderT > 0.6) { a.ang = Math.atan2(near.y - a.y, near.x - a.x); if (shout(G, a)) a.shoutCd = 2.8; }
      }
    }
    if (faceT && !a.act) a.ang = turnTo(a.ang, Math.atan2(faceT.y - a.y, faceT.x - a.x), 6 * dt);
    // a leader on the ground comes first
    if (!aux && lead.hp <= 0 && !lead.dead) {
      const d = Math.hypot(lead.x - a.x, lead.y - a.y);
      if (d < 1.3) startAct(G, a, { type: "heal", target: lead });
      else { if (a.repath <= 0 || !a.path || !a.path.length) { pathTo(G, a, lead.x, lead.y, { doors: true, locked: a.tool }); a.repath = 0.5; } a.moving = stepPath(G, a, speedOf(a), dt, { openDoors: true, face: true }); }
      return;
    }
    const followPoint = () => {
      const d = Math.hypot(lead.x - a.x, lead.y - a.y);
      if (d > 2.8 || (d > 1.6 && !los(G, a.x, a.y, lead.x, lead.y))) {
        if (a.repath <= 0 || !a.path || !a.path.length) { pathTo(G, a, lead.x, lead.y, { doors: true, locked: a.tool }); a.repath = 0.5; }
        a.moving = stepPath(G, a, speedOf(a), dt, { openDoors: true, face: !faceT });
      } else if (!faceT) a.ang = turnTo(a.ang, lead.ang + (aux ? 0 : Math.PI), 4 * dt);
    };
    const goTo = (x, y, tol) => {
      const d = Math.hypot(x - a.x, y - a.y);
      if (d <= tol) return true;
      if (a.repath <= 0 || !a.path || !a.path.length) { pathTo(G, a, x, y, { doors: true, locked: a.tool }); a.repath = 0.6; }
      a.moving = stepPath(G, a, speedOf(a), dt, { openDoors: true, face: !faceT });
      return false;
    };
    const work = () => { const w = aiWork(G, a); if (!w) return false; const t = w.target; const dd = Math.hypot(t.x - a.x, t.y - a.y); if (dd < 1.2) { if (!a.act) { startAct(G, a, w); } } else goTo(t.x, t.y, 1.0); return true; };
    if (aux) { if (!work()) followPoint(); return; }
    if (a.order === 4) { if (!work()) { a.order = 1; log(G, a.name + " n'a plus rien à entraver : il suit le chef.", null, "info"); } return; }
    if (a.order === 2 && a.orderPt) {
      if (goTo(a.orderPt.x, a.orderPt.y, 0.5) && !faceT) a.ang = turnTo(a.ang, a.orderAng, 5 * dt);
      return;
    }
    if (a.order === 3 && a.orderPt) {
      if (!a.doorPlan) {
        let bd = null, bdist = 4;
        G.doors.forEach((d) => { const dd = Math.hypot(d.x + 0.5 - a.orderPt.x, d.y + 0.5 - a.orderPt.y); if (dd < bdist) { bdist = dd; bd = d; } });
        if (!bd) { a.order = 1; log(G, a.name + " ne voit pas de porte à cet endroit : il suit le chef.", null, "info"); return; }
        // stand on the near side (the side closer to the agent), one tile from the door
        const cands = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ dx, dy, x: bd.x + 0.5 + dx, y: bd.y + 0.5 + dy })).filter((c) => tileAt(G, c.x, c.y) === T_FLOOR && tileAt(G, bd.x + 0.5 - c.dx, bd.y + 0.5 - c.dy) === T_FLOOR);
        cands.sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y));
        const c = cands[0]; if (!c) { a.order = 1; return; }
        a.doorPlan = { door: bd, x: c.x, y: c.y, dx: -c.dx, dy: -c.dy, step: 0 };
      }
      const p = a.doorPlan;
      if (p.step === 0) {
        if (goTo(p.x, p.y, 0.35)) { a.ang = turnTo(a.ang, Math.atan2(p.dy, p.dx), 8 * dt); p.step = 1; }
      } else if (p.step === 1) {
        a.ang = turnTo(a.ang, Math.atan2(p.dy, p.dx), 8 * dt);
        if (p.door.open) p.step = 2;
        else if (!a.act) { if (p.door.locked && !a.tool) { log(G, a.name + " : porte verrouillée, pas d'outil. À vous de jouer.", null, "info"); a.order = 2; a.orderPt = { x: a.x, y: a.y }; a.orderAng = Math.atan2(p.dy, p.dx); } else startAct(G, a, { type: p.door.locked ? "pick" : "open", target: p.door }); }
      } else if (p.step === 2) {
        const gid = a.charges.flash > 0 ? "flash" : a.charges.gaz > 0 ? "gaz" : null;
        if (gid) { a.active = gid; useGadget(G, a, p.door.x + 0.5 + p.dx * 4, p.door.y + 0.5 + p.dy * 4); }
        p.step = 3; p.t = 0;
      } else if (p.step === 3) {
        p.t += dt;
        a.ang = turnTo(a.ang, Math.atan2(p.dy, p.dx), 8 * dt);
        if (p.t > 2.2) { a.order = 2; a.orderPt = { x: a.x, y: a.y }; a.orderAng = Math.atan2(p.dy, p.dx); a.doorPlan = null; }
      }
      return;
    }
    followPoint();
  }

  /* ---------------------------------------------------------------- pas de simulation */
  const EMPTY = { mx: 0, my: 0, hasAim: false, aimX: 0, aimY: 0, fire: false, shout: false, melee: false, gadget: false, cycle: 0, ammo: false, interact: false, order: 0 };
  VG.EMPTY_INPUT = EMPTY;

  VG.step = function (G, dt, inputs) {
    if (G.status !== "play") { G.endT += dt; return; }
    dt = Math.min(dt, 0.05);
    G.t += dt;
    inputs = inputs || [];
    G.agents.forEach((a, i) => {
      updateAgentBase(G, a, dt);
      if (a.pl > 0) updateHuman(G, a, inputs[a.pl - 1] || EMPTY, dt); else updateAI(G, a, dt);
    });
    G.actors.forEach((s) => { if (isSuspect(s)) updateSuspect(G, s, dt); else updateCivil(G, s, dt); });
    updateHostages(G, dt);
    G.thrown.forEach((th) => { th.t += dt; const k = Math.min(1, th.t / th.dur); th.x = th.sx + (th.tx - th.sx) * k; th.y = th.sy + (th.ty - th.sy) * k; });
    G.thrown = G.thrown.filter((th) => { if (th.t >= th.dur) { explode(G, th); return false; } return true; });
    updateClouds(G, dt);
    G.flashes.forEach((f) => { f.t -= dt; }); G.flashes = G.flashes.filter((f) => f.t > 0);
    G.tracers.forEach((f) => { f.t -= dt; }); G.tracers = G.tracers.filter((f) => f.t > 0);
    G.mirrors.forEach((m) => { m.t -= dt; }); G.mirrors = G.mirrors.filter((m) => m.t > 0);
    if (G.orderMark) { G.orderMark.t -= dt; if (G.orderMark.t <= 0) G.orderMark = null; }
    updateVision(G);
    G.checkT -= dt;
    if (G.checkT <= 0) { G.checkT = 0.25; checkEnd(G); }
  };

  function checkEnd(G) {
    const core = G.agents.filter((a) => a.role === "garde");
    if (core.every((a) => a.hp <= 0)) { G.status = "echec"; log(G, "Toute la Garde est à terre : la mission est perdue.", null, "info"); return; }
    if (G.agents[0].dead && G.players === 1) { G.status = "echec"; log(G, "Le chef de la Garde a succombé : la mission est perdue.", null, "info"); return; }
    const sus = G.actors.filter(isSuspect), civ = G.actors.filter((a) => a.kind === "civil");
    const susOk = sus.every((s) => s.state === "entrave" || s.state === "neutralise");
    const civOk = civ.every((c) => c.state === "entrave" || c.state === "neutralise");
    const prOk = !G.preuvesRequises || G.items.every((i) => i.taken);
    if (susOk && civOk && prOk) { G.status = "succes"; log(G, "Cité sécurisée : tous les suspects sont maîtrisés, les innocents à l'abri" + (G.preuvesRequises ? ", les preuves saisies" : "") + ".", null, "info"); }
  }

  /* ---------------------------------------------------------------- bilan */
  const clampAx = (v) => Math.max(0, Math.min(100, Math.round(v)));
  VG.bilan = function (G) {
    const ax = {};
    const st = G.stats;
    // end-of-mission line (logged once, so that it shows in the chronology)
    if (!G.bilanFait && G.totalCivils && G.actors.filter((c) => c.kind === "civil").every((c) => c.state === "entrave")) {
      log(G, "Bilan : tous les innocents sont sains et saufs (aucun blessé, aucun mort).", { p: 10 }, "score");
    }
    G.bilanFait = true;
    VG.AXES.forEach((a) => { ax[a.id] = clampAx(a.base + G.score[a.id]); });
    const indice = Math.round((ax.f + ax.d + ax.p + ax.m) / 4);
    const rang = indice >= 85 ? "Exemplaire" : indice >= 70 ? "Juste" : indice >= 50 ? "Acceptable" : "Insuffisant";
    const succes = G.status === "succes";
    const half = G.dejaReussie ? 0.5 : 1;
    const lignes = [], t = { corp: 0, par: 0, mag: 0, mil: 0 };
    const add = (k, v, why) => { if (!v) return; const val = v > 0 ? v * half : v; t[k] += val; lignes.push([k, val, why]); };
    add("corp", -15 * st.compKilled, st.compKilled + " compagnon(s) tué(s) × moins 15");
    add("corp", -8 * Math.max(0, st.compHurt - st.compKilled), "compagnon(s) blessé(s) × moins 8");
    const compArr = G.actors.filter((a) => a.kind === "compagnon" && a.state === "entrave").length;
    add("corp", Math.min(18, 6 * compArr), compArr + " compagnon(s) arrêté(s) vivant(s) × plus 6 (plafond 18)");
    add("par", -12 * Math.max(0, st.civHurt - st.civDead), "innocent(s) blessé(s) × moins 12");
    add("par", -25 * st.civDead, st.civDead + " innocent(s) tué(s) × moins 25");
    add("par", Math.min(16, 4 * st.healed), st.healed + " soin(s) × plus 4 (plafond 16)");
    const otages = G.actors.filter((a) => a.hostageOf);
    if (otages.length && succes && !otages.some((o) => o.state === "neutralise" || o.wounded)) add("par", 10, "tous les otages sauvés");
    add("mag", Math.min(15, 3 * compArr + 3 * G.actors.filter((a) => (a.kind === "bandit" || a.kind === "meneur") && a.state === "entrave").length), "arrestations vivantes × plus 3 (plafond 15)");
    add("mag", 4 * st.evidence, st.evidence + " preuve(s) × plus 4");
    add("mag", -20 * st.lethalUnjust, st.lethalUnjust + " tir(s) injustifié(s) × moins 20");
    add("mag", -3 * st.lethalNoWarn, st.lethalNoWarn + " tir(s) sans sommation × moins 3");
    if (succes) add("mil", 8, "mission réussie");
    else add("mil", -15, "mission perdue");
    add("mil", -10 * st.agentsDown, st.agentsDown + " agent(s) à terre × moins 10");
    add("mil", -8 * st.friendly, st.friendly + " tir(s) fratricide(s) × moins 8");
    return { axes: ax, indice, rang, succes, trust: t, lignes, duree: G.t, seed: G.seed };
  };
  VG.appliquerConfiance = function (conf, trust) {
    const out = {};
    VG.CORPS.forEach((k) => { out[k.id] = clamp(Math.round((conf[k.id] != null ? conf[k.id] : 50) + (trust[k.id] || 0)), 0, 100); });
    return out;
  };

  /* Exports : rapport Markdown et métriques JSON. */
  VG.rapportMarkdown = function (G, b, confApres) {
    const L = [];
    L.push("# Arx Vigilia : rapport de mission", "");
    L.push("**" + G.mission.nom + "** : " + (b.succes ? "cité sécurisée" : "mission perdue") + ", durée " + VG.fmtTemps(b.duree) + ", difficulté " + G.diff + ", graine " + G.seed + ".", "");
    L.push("## Indice de justesse : " + b.indice + " sur 100 (" + b.rang + ")", "");
    L.push("| Axe | Note |", "|---|---|");
    VG.AXES.forEach((a) => L.push("| " + a.nom + " | " + b.axes[a.id] + " |"));
    L.push("", "## Confiance des corps intermédiaires", "", "| Corps | Variation | Après la mission |", "|---|---|---|");
    VG.CORPS.forEach((k) => L.push("| " + k.nom + " | " + (b.trust[k.id] >= 0 ? "+" : "") + Math.round(b.trust[k.id]) + " | " + confApres[k.id] + " |"));
    L.push("", "Détail du calcul :", "");
    b.lignes.forEach((l) => L.push("- " + VG.CORPS.find((k) => k.id === l[0]).court + " : " + (l[1] >= 0 ? "+" : "") + l[1] + " (" + l[2] + ")"));
    L.push("", "## Chronologie de l'engagement", "");
    G.log.forEach((e) => {
      const d = e.d ? " [" + Object.keys(e.d).map((k) => (VG.AXES.find((a) => a.id === k).nom.split(" ")[0]) + " " + (e.d[k] >= 0 ? "+" : "") + e.d[k]).join(", ") + "]" : "";
      L.push("- " + VG.fmtTemps(e.t) + " " + e.txt + d);
    });
    L.push("", "## Statistiques", "");
    Object.keys(G.stats).forEach((k) => L.push("- " + k + " : " + G.stats[k]));
    return L.join("\n") + "\n";
  };
  VG.metriquesJson = function (G, b, confApres) {
    return JSON.stringify({
      jeu: "Arx Vigilia : Custodia Civitatis", version: VG.VERSION, mission: G.mission.id, graine: G.seed, difficulte: G.diff, joueurs: G.players,
      statut: b.succes ? "succes" : "echec", duree_s: Math.round(b.duree), indice: b.indice, rang: b.rang, axes: b.axes,
      confiance_variation: b.trust, confiance_apres: confApres, calcul_confiance: b.lignes, statistiques: G.stats,
      chronologie: G.log.map((e) => ({ t: Math.round(e.t * 10) / 10, texte: e.txt, points: e.d, genre: e.kind }))
    }, null, 2);
  };

  VG.internals = { aiWork, pathTo, stepPath, updateAI, mkActor, resolveHit, lowerRes, explode, noise, pickInteract, startAct, finishAct, fire, melee, shout, useGadget, cycleGadget, updateVision, isSuspect, isSurrendered, threat, agentDown, doorFacing, tileAt, los };
})(typeof window !== "undefined" ? window : globalThis);
