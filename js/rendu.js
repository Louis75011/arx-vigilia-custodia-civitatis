"use strict";
/*
 * Arx Vigilia : rendu Canvas 2D (vue de dessus, brouillard de guerre par lancer de rayons, interface de mission).
 * Palette : marine profond, ardoise sombre, parchemin clair, or mat.
 */
(function (root) {
  const VG = root.VG;
  const T = VG.TILE, W = VG.W, H = VG.H;
  const P = VG.PAL;
  const MAP_H = H * T;                      // 576
  const COLORS = {
    floor: ["#16213d", "#26385f"],          // [memory, lit]
    wall: ["#0a1a44", "#1e3f94"],
    cover: ["#2b3648", "#5b6b84"],
    window: ["#16365a", "#5fb4e6"],
    doorClosed: ["#6b4e16", "#c58a1e"],
    doorOpen: ["#2a2a3a", "#4a4a62"]
  };
  const KIND = { civil: "#f8fafc", compagnon: "#e8a820", bandit: "#d9534f", meneur: "#7a1230" };

  function tileColor(G, i, lit) {
    const t = G.tiles[i], k = lit ? 1 : 0;
    if (t === VG.T.WALL) return COLORS.wall[k];
    if (t === VG.T.COVER) return COLORS.cover[k];
    if (t === VG.T.WINDOW) return COLORS.window[k];
    if (t === VG.T.DOOR) return G.doorMap[i].open ? COLORS.doorOpen[k] : COLORS.doorClosed[k];
    return COLORS.floor[k];
  }
  function drawTiles(ctx, G, lit) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!G.seen[i]) continue;
      ctx.fillStyle = tileColor(G, i, lit);
      ctx.fillRect(x * T, y * T, T, T);
      if (lit) {
        const t = G.tiles[i];
        if (t === VG.T.COVER) { ctx.strokeStyle = "rgba(255,255,255,.18)"; ctx.strokeRect(x * T + 3.5, y * T + 3.5, T - 7, T - 7); }
        else if (t === VG.T.DOOR) {
          const d = G.doorMap[i];
          ctx.strokeStyle = d.locked ? "#ff7b7b" : "#ffe08a"; ctx.lineWidth = 2;
          ctx.strokeRect(x * T + 2, y * T + 2, T - 4, T - 4); ctx.lineWidth = 1;
          if (d.locked && !d.open) { ctx.fillStyle = "#ff7b7b"; ctx.fillRect(x * T + 9, y * T + 9, 6, 6); }
        } else if (t === VG.T.FLOOR && ((x + y) & 1)) { ctx.fillStyle = "rgba(255,255,255,.025)"; ctx.fillRect(x * T, y * T, T, T); }
      }
    }
  }

  function resBar(ctx, a, px, py) {
    const w = 24, f = Math.max(0, Math.min(1, a.res / Math.max(1, a.resMax)));
    ctx.fillStyle = "rgba(0,0,0,.65)"; ctx.fillRect(px - w / 2 - 1, py - 21, w + 2, 6);
    ctx.fillStyle = f > 0.6 ? "#d9534f" : f > 0.3 ? "#e8a820" : "#7ee0a5";
    ctx.fillRect(px - w / 2, py - 20, w * f, 4);
  }

  const STATE_TXT = { genoux: "À GENOUX", entrave: "ENTRAVÉ", blesse: "BLESSÉ", neutralise: "TERRASSÉ", otage: "OTAGE", panique: "PANIQUE", aterre: "À TERRE", retranche: "RETRANCHÉ" };

  function drawActor(ctx, G, a) {
    const px = a.x * T, py = a.y * T, r = T * 0.36;
    const dead = a.state === "neutralise";
    ctx.save();
    ctx.globalAlpha = a.vis ? 1 : 0.5;
    ctx.fillStyle = dead ? "#3b3b45" : KIND[a.kind];
    ctx.strokeStyle = "#0b1226"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (a.kind === "meneur" && !dead) { ctx.fillStyle = "#ffe08a"; ctx.beginPath(); ctx.arc(px, py, 3, 0, Math.PI * 2); ctx.fill(); }
    if (a.kind === "civil" && !dead) { ctx.strokeStyle = "#8ec5ff"; ctx.beginPath(); ctx.arc(px, py, r - 3, 0, Math.PI * 2); ctx.stroke(); }
    const still = ["genoux", "entrave", "blesse", "neutralise", "aterre", "otage"].includes(a.state);
    if (!still) {
      ctx.strokeStyle = a.armed ? "#111" : "#6b4e16"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(a.ang) * (r + 7), py + Math.sin(a.ang) * (r + 7)); ctx.stroke();
    }
    if (a.stun > 0) { ctx.fillStyle = "#fff"; ctx.font = "bold 11px system-ui"; ctx.textAlign = "center"; ctx.fillText("***", px, py - 14); }
    if (a.vis && (a.kind === "compagnon" || a.kind === "bandit" || a.kind === "meneur") && !still && a.state !== "calme") resBar(ctx, a, px, py - 2);
    if (a.vis && a.state === "vigilant" && a.stun <= 0) { ctx.fillStyle = "#ff5a5a"; ctx.font = "bold 14px system-ui"; ctx.textAlign = "center"; ctx.fillText("!", px, py - 24); }
    const txt = STATE_TXT[a.state];
    if (txt && (a.vis || a.seenOnce)) { ctx.fillStyle = "rgba(11,18,38,.8)"; const w = ctx.measureText(txt).width; ctx.font = "bold 9px system-ui"; ctx.textAlign = "center"; const tw = ctx.measureText(txt).width + 6; ctx.fillRect(px - tw / 2, py + 10, tw, 12); ctx.fillStyle = a.state === "neutralise" ? "#aaa" : "#f8fafc"; ctx.fillText(txt, px, py + 19); }
    ctx.restore();
  }

  function drawAgent(ctx, G, a, idx) {
    const px = a.x * T, py = a.y * T, r = T * 0.38;
    ctx.save();
    if (a.hp <= 0) {
      ctx.fillStyle = "#6b2230"; ctx.strokeStyle = "#e8a820"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#fff"; ctx.font = "bold 10px system-ui"; ctx.textAlign = "center"; ctx.fillText("À TERRE " + Math.ceil(a.bleedT) + "s", px, py - 14);
      ctx.restore(); return;
    }
    const col = a.role === "milicien" ? "#7ee0a5" : a.role === "infirmier" ? "#8ec5ff" : idx === 0 ? P.or : "#8ec5ff";
    ctx.fillStyle = P.marine; ctx.strokeStyle = col; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(a.ang) * (r + 9), py + Math.sin(a.ang) * (r + 9)); ctx.stroke();
    if (a.shield) { ctx.strokeStyle = "#f8fafc"; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(px, py, r + 5, a.ang - 0.9, a.ang + 0.9); ctx.stroke(); }
    ctx.fillStyle = "#f8fafc"; ctx.font = "bold 11px system-ui"; ctx.textAlign = "center";
    ctx.fillText(a.role === "garde" ? (a.pl ? "J" + a.pl : idx === 0 ? "A" : "B") : "+", px, py + 4);
    if (a.act) {
      ctx.strokeStyle = "#ffe08a"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(px, py, r + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, a.act.t / a.act.dur)); ctx.stroke();
    }
    if (a.stun > 0) { ctx.fillStyle = "#fff"; ctx.font = "bold 12px system-ui"; ctx.fillText("***", px, py - 16); }
    ctx.restore();
  }

  function drawEffects(ctx, G) {
    G.clouds.forEach((c) => {
      const g = ctx.createRadialGradient(c.x * T, c.y * T, 4, c.x * T, c.y * T, c.r * T);
      const a = Math.min(0.45, c.t / 3);
      g.addColorStop(0, "rgba(140,230,150," + a + ")"); g.addColorStop(1, "rgba(140,230,150,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x * T, c.y * T, c.r * T, 0, Math.PI * 2); ctx.fill();
    });
    G.flashes.forEach((f) => { ctx.fillStyle = "rgba(255,255,255," + Math.min(1, f.t * 2) + ")"; ctx.beginPath(); ctx.arc(f.x * T, f.y * T, T * (5 - f.t * 6), 0, Math.PI * 2); ctx.fill(); });
    G.thrown.forEach((th) => { ctx.fillStyle = th.type === "flash" ? "#fff" : "#8ee79a"; ctx.strokeStyle = "#0b1226"; ctx.beginPath(); ctx.arc(th.x * T, th.y * T, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
    G.tracers.forEach((t) => { ctx.strokeStyle = t.kind === "agent" ? "rgba(255,224,138," + (t.t * 8) + ")" : "rgba(255,90,90," + (t.t * 8) + ")"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(t.x1 * T, t.y1 * T); ctx.lineTo(t.x2 * T, t.y2 * T); ctx.stroke(); });
    G.actors.forEach((s) => {
      if (s.aimT > 0 && s.aimTgt && (s.vis || true)) {
        ctx.strokeStyle = "rgba(255,60,60,.75)"; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(s.x * T, s.y * T); ctx.lineTo(s.aimTgt.x * T, s.aimTgt.y * T); ctx.stroke(); ctx.setLineDash([]);
      }
    });
    G.mirrors.forEach((m) => { ctx.strokeStyle = "#8ec5ff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(m.x * T, m.y * T, 6, 0, Math.PI * 2); ctx.stroke(); });
    if (G.orderMark) { ctx.strokeStyle = "#ffe08a"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(G.orderMark.x * T, G.orderMark.y * T, 10 + (2 - G.orderMark.t) * 4, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = "#ffe08a"; ctx.font = "bold 12px system-ui"; ctx.textAlign = "center"; ctx.fillText(String(G.order), G.orderMark.x * T, G.orderMark.y * T + 4); }
  }

  function drawIntel(ctx, G) {
    G.intel.forEach((m) => {
      const corps = VG.CORPS.find((k) => k.id === m.corps);
      if (m.exact) {
        const ref = m.refItem ? G.items.find((i) => i.id === m.ref) : G.actors.find((i) => i.id === m.ref);
        if (ref && (ref.seenOnce || ref.taken)) return;
      } else if (G.seen[Math.floor(m.y) * W + Math.floor(m.x)]) return;
      const px = m.x * T, py = m.y * T;
      ctx.strokeStyle = corps.couleur; ctx.fillStyle = corps.couleur; ctx.lineWidth = 2;
      if (m.exact) { ctx.beginPath(); ctx.moveTo(px, py - 7); ctx.lineTo(px + 7, py); ctx.lineTo(px, py + 7); ctx.lineTo(px - 7, py); ctx.closePath(); ctx.globalAlpha = 0.55; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke(); }
      else { ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.arc(px, py, 12, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.font = "bold 11px system-ui"; ctx.textAlign = "center"; ctx.fillText("~" + m.n, px, py + 4); }
    });
  }

  function drawTicker(ctx, G) {
    const now = G.t;
    const lines = G.ticker.filter((e) => now - e.t < 7 && e.kind !== "calcul").slice(-4);
    if (!lines.length) return;
    ctx.font = "12px system-ui"; ctx.textAlign = "left";
    lines.forEach((e, i) => {
      const txt = e.txt.length > 96 ? e.txt.slice(0, 94) + "…" : e.txt;
      const w = ctx.measureText(txt).width + 12, y = 8 + i * 18;
      ctx.globalAlpha = Math.min(1, (7 - (now - e.t)) / 1.5);
      ctx.fillStyle = "rgba(7,13,30,.78)"; ctx.fillRect(8, y, w, 16);
      ctx.fillStyle = e.kind === "score" ? "#ffe08a" : "#f8fafc"; ctx.fillText(txt, 14, y + 12);
      ctx.globalAlpha = 1;
    });
  }

  function hudAgent(ctx, G, a, x, label) {
    const y0 = MAP_H;
    ctx.fillStyle = "#101a38"; ctx.fillRect(x, y0 + 6, 296, 52);
    ctx.strokeStyle = "rgba(232,168,32,.5)"; ctx.strokeRect(x + .5, y0 + 6.5, 296, 52);
    ctx.fillStyle = "#f8fafc"; ctx.font = "bold 12px system-ui"; ctx.textAlign = "left";
    ctx.fillText(label + (a.pl ? " (J" + a.pl + ")" : " (binôme)"), x + 8, y0 + 21);
    const f = Math.max(0, a.hp / a.maxhp);
    ctx.fillStyle = "#0b1226"; ctx.fillRect(x + 8, y0 + 26, 110, 8);
    ctx.fillStyle = f > 0.5 ? "#7ee0a5" : f > 0.25 ? "#e8a820" : "#ff5a5a"; ctx.fillRect(x + 8, y0 + 26, 110 * f, 8);
    ctx.fillStyle = "#cbd5e1"; ctx.font = "11px system-ui"; ctx.fillText(Math.max(0, Math.round(a.hp)) + " pv", x + 124, y0 + 34);
    let gx = x + 8;
    a.gear.forEach((id) => {
      const e = VG.EQUIP_BY_ID[id], ch = a.charges[id];
      const act = a.active === id;
      const txt = e.court + (e.charges ? " " + ch : "") + (id === "nonletal" ? (a.ammoNL ? " ON" : " off") : "");
      const w = ctx.measureText(txt).width + 10;
      ctx.fillStyle = act ? P.or : "#1e293b"; ctx.fillRect(gx, y0 + 40, w, 14);
      ctx.fillStyle = act ? "#0b1226" : (e.charges && ch <= 0 ? "#64748b" : "#e2e8f0"); ctx.font = "bold 10px system-ui"; ctx.fillText(txt, gx + 5, y0 + 51);
      gx += w + 4;
    });
  }

  VG.Render = {
    MAP_H,
    draw(ctx, G, ui) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#04070f"; ctx.fillRect(0, 0, W * T, MAP_H + VG.HUD_H);
      drawTiles(ctx, G, false);
      // lit zone
      ctx.save();
      ctx.beginPath();
      G.polys.forEach((poly) => { poly.forEach((p, i) => { if (i === 0) ctx.moveTo(p[0] * T, p[1] * T); else ctx.lineTo(p[0] * T, p[1] * T); }); ctx.closePath(); });
      ctx.clip();
      drawTiles(ctx, G, true);
      ctx.restore();
      // items, people
      G.items.forEach((it) => {
        if (it.taken || !(it.vis || it.seenOnce)) return;
        ctx.globalAlpha = it.vis ? 1 : 0.5;
        ctx.fillStyle = "#ffe08a"; ctx.strokeStyle = "#0b1226"; ctx.lineWidth = 2;
        ctx.fillRect(it.x * T - 6, it.y * T - 6, 12, 12); ctx.strokeRect(it.x * T - 6, it.y * T - 6, 12, 12);
        ctx.fillStyle = "#0b1226"; ctx.font = "bold 9px system-ui"; ctx.textAlign = "center"; ctx.fillText("P", it.x * T, it.y * T + 3);
        ctx.globalAlpha = 1;
      });
      drawIntel(ctx, G);
      G.actors.forEach((a) => { if (a.vis || ((a.seenOnce) && ["genoux", "entrave", "blesse", "neutralise", "aterre", "otage"].includes(a.state))) drawActor(ctx, G, a); });
      G.agents.forEach((a, i) => drawAgent(ctx, G, a, i));
      drawEffects(ctx, G);
      // aim cursor (mouse, player 1)
      if (ui && ui.aim && ui.aim.active && VG.Input.mode >= 1) {
        const a = G.agents.find((o) => o.pl === 1);
        if (a && a.hp > 0) {
          ctx.strokeStyle = "rgba(255,224,138,.9)"; ctx.lineWidth = 1.5;
          const cx = ui.aim.x * T, cy = ui.aim.y * T;
          ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.moveTo(cx - 12, cy); ctx.lineTo(cx - 4, cy); ctx.moveTo(cx + 4, cy); ctx.lineTo(cx + 12, cy); ctx.moveTo(cx, cy - 12); ctx.lineTo(cx, cy - 4); ctx.moveTo(cx, cy + 4); ctx.lineTo(cx, cy + 12); ctx.stroke();
        }
      }
      drawTicker(ctx, G);
      // HUD strip
      ctx.fillStyle = "#070d1e"; ctx.fillRect(0, MAP_H, W * T, VG.HUD_H);
      ctx.fillStyle = P.or; ctx.fillRect(0, MAP_H, W * T, 2);
      hudAgent(ctx, G, G.agents[0], 8, G.agents[0].name);
      hudAgent(ctx, G, G.agents[1], W * T - 304, G.agents[1].name);
      const sus = G.actors.filter((a) => a.kind !== "civil"), civ = G.actors.filter((a) => a.kind === "civil");
      const susOk = sus.filter((s) => s.state === "entrave" || s.state === "neutralise").length;
      const civOk = civ.filter((s) => s.state === "entrave" || s.state === "neutralise").length;
      ctx.textAlign = "center"; ctx.fillStyle = "#f8fafc"; ctx.font = "bold 13px system-ui";
      ctx.fillText(G.mission.nom + "  " + VG.fmtTemps(G.t), W * T / 2, MAP_H + 20);
      ctx.font = "12px system-ui"; ctx.fillStyle = "#cbd5e1";
      let line = "Suspects maîtrisés " + susOk + "/" + sus.length + "  ·  Innocents à l'abri " + civOk + "/" + civ.length;
      if (G.preuvesRequises) line += "  ·  Preuves " + G.items.filter((i) => i.taken).length + "/" + G.items.length;
      ctx.fillText(line, W * T / 2, MAP_H + 38);
      const menace = VG.otageMenace(G);
      if (menace != null) { ctx.fillStyle = "#ff7b7b"; ctx.font = "bold 12px system-ui"; ctx.fillText("Otage menacé : " + Math.max(0, Math.ceil(menace)) + " s", W * T / 2, MAP_H + 55); }
      else { ctx.fillStyle = "#94a3b8"; ctx.font = "11px system-ui"; const o = ["", "binôme : suit", "binôme : tient l'angle", "binôme : porte et grenade", "binôme : entrave et sécurise"][G.order || 1]; ctx.fillText(G.players === 1 ? o + "  ·  H : aide" : "H : aide", W * T / 2, MAP_H + 55); }
      // end banner
      if (G.status !== "play") {
        ctx.fillStyle = "rgba(7,13,30,.72)"; ctx.fillRect(0, MAP_H / 2 - 48, W * T, 96);
        ctx.fillStyle = G.status === "succes" ? "#7ee0a5" : "#ff7b7b"; ctx.font = "bold 36px system-ui"; ctx.textAlign = "center";
        ctx.fillText(G.status === "succes" ? "CITÉ SÉCURISÉE" : "MISSION PERDUE", W * T / 2, MAP_H / 2 + 12);
      }
    },
    /* Line chart : trust of the four bodies and the justesse index over the missions played. */
    chart(canvas, hist) {
      const ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#0b1226"; ctx.fillRect(0, 0, w, h);
      const L = 44, R = 12, Tp = 14, B = 34;
      const n = hist.length + 1;
      const X = (i) => L + (n <= 1 ? 0 : (w - L - R) * i / (n - 1));
      const Y = (v) => Tp + (h - Tp - B) * (1 - v / 100);
      ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.fillStyle = "#94a3b8"; ctx.font = "11px system-ui"; ctx.textAlign = "right";
      for (let v = 0; v <= 100; v += 25) { ctx.beginPath(); ctx.moveTo(L, Y(v)); ctx.lineTo(w - R, Y(v)); ctx.stroke(); ctx.fillText(String(v), L - 6, Y(v) + 4); }
      ctx.textAlign = "center";
      const labels = ["Départ"].concat(hist.map((e, i) => (i + 1) + ". " + (VG.MISSIONS[e.idx] ? VG.MISSIONS[e.idx].nom.replace(/^(L'|Le |La )/, "").split(" ")[0] : "")));
      labels.forEach((t, i) => ctx.fillText(t, Math.min(w - 40, Math.max(36, X(i))), h - 12));
      const series = VG.CORPS.map((k) => ({ nom: k.court, col: k.couleur, vals: [50].concat(hist.map((e) => e.conf[k.id])) }));
      series.push({ nom: "Justesse", col: "#ffffff", dash: true, vals: [null].concat(hist.map((e) => e.indice)) });
      series.forEach((s) => {
        ctx.strokeStyle = s.col; ctx.lineWidth = 2.5; ctx.setLineDash(s.dash ? [6, 4] : []);
        ctx.beginPath(); let started = false;
        s.vals.forEach((v, i) => { if (v == null) return; if (!started) { ctx.moveTo(X(i), Y(v)); started = true; } else ctx.lineTo(X(i), Y(v)); });
        ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = s.col; s.vals.forEach((v, i) => { if (v == null) return; ctx.beginPath(); ctx.arc(X(i), Y(v), 3.5, 0, Math.PI * 2); ctx.fill(); });
      });
      return series;
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
