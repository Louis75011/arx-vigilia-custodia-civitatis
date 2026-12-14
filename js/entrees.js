"use strict";
/*
 * Arx Vigilia : entrées (clavier, souris, manettes).
 * Joueur 1 : ZQSD (touches physiques W A S D, donc ZQSD en AZERTY) ou flèches s'il est seul, souris pour viser, ou première manette.
 * Joueur 2 : flèches et touches de la main droite, ou seconde manette.
 * poll(G) renvoie une entrée par joueur ; les actions ponctuelles ne sont rendues qu'une fois.
 */
(function (root) {
  const VG = root.VG;
  const TILE = VG.TILE;
  const keys = {};
  const once = {};                // actions ponctuelles en attente : "p1:shout" ...
  const mouse = { x: 0, y: 0, active: false, left: false, onMap: false };
  let canvas = null, wheel = 0;
  const padPrev = [{}, {}];
  const lastDir = [{ x: 1, y: 0 }, { x: -1, y: 0 }];

  const ONCE_P1 = { Space: "shout", KeyF: "shout", KeyV: "melee", KeyE: "interact", KeyG: "gadget", Tab: "cycle", KeyR: "ammo",
    Digit1: "o1", Digit2: "o2", Digit3: "o3", Digit4: "o4", Numpad1: "o1", Numpad2: "o2", Numpad3: "o3", Numpad4: "o4" };
  const ONCE_P2 = { Enter: "shout", NumpadEnter: "shout", Period: "melee", Slash: "interact", ShiftRight: "gadget", Quote: "cycle" };

  VG.Input = {
    mode: 1,                      // number of players
    enabled: false,               // false : menus (the keys are left to the browser)
    init(cv) {
      canvas = cv;
      window.addEventListener("keydown", (e) => {
        if (!this.enabled) return;
        if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
        const c = e.code;
        if (!keys[c] && !e.repeat) {
          if (ONCE_P1[c]) once["p1:" + ONCE_P1[c]] = true;
          if (this.mode === 2 && ONCE_P2[c]) once["p2:" + ONCE_P2[c]] = true;
          if (this.mode === 1 && c === "Enter") once["p1:shout"] = false;
          if (c === "Comma" && this.mode === 2) once["p2:fire"] = true;
        }
        keys[c] = true;
        if (["Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Slash", "Quote"].includes(c)) e.preventDefault();
      });
      window.addEventListener("keyup", (e) => { keys[e.code] = false; });
      window.addEventListener("blur", () => { for (const k in keys) keys[k] = false; mouse.left = false; });
      canvas.addEventListener("mousemove", (e) => this.moveMouse(e));
      canvas.addEventListener("mousedown", (e) => { this.moveMouse(e); if (e.button === 0) { mouse.left = true; once["p1:fire"] = true; } if (e.button === 2) once["p1:gadget"] = true; e.preventDefault(); });
      window.addEventListener("mouseup", (e) => { if (e.button === 0) mouse.left = false; });
      canvas.addEventListener("contextmenu", (e) => e.preventDefault());
      canvas.addEventListener("wheel", (e) => { if (this.enabled) { wheel += Math.sign(e.deltaY); e.preventDefault(); } }, { passive: false });
    },
    moveMouse(e) {
      const r = canvas.getBoundingClientRect();
      mouse.x = (e.clientX - r.left) / r.width * canvas.width / TILE;
      mouse.y = (e.clientY - r.top) / r.height * canvas.height / TILE;
      mouse.active = true;
    },
    aimPoint() { return { x: mouse.x, y: mouse.y, active: mouse.active }; },
    clear() { for (const k in once) delete once[k]; wheel = 0; },
    pads() { const l = (navigator.getGamepads ? navigator.getGamepads() : []) || []; return Array.from(l).filter((p) => p && p.connected); },
    padCount() { return this.pads().length; },

    poll(G) {
      const out = [null, null];
      const pads = this.pads();
      const n = this.mode;
      for (let pi = 0; pi < n; pi++) {
        const ag = G.agents.find((a) => a.pl === pi + 1);
        if (!ag) continue;
        const inp = Object.assign({}, VG.EMPTY_INPUT);
        const p = pi + 1, pre = "p" + p + ":";
        let mx = 0, my = 0;
        const kb1 = (pi === 0);
        if (kb1) {
          if (keys.KeyA) mx -= 1; if (keys.KeyD) mx += 1; if (keys.KeyW) my -= 1; if (keys.KeyS) my += 1;
          if (n === 1) { if (keys.ArrowLeft) mx -= 1; if (keys.ArrowRight) mx += 1; if (keys.ArrowUp) my -= 1; if (keys.ArrowDown) my += 1; }
        } else {
          if (keys.ArrowLeft) mx -= 1; if (keys.ArrowRight) mx += 1; if (keys.ArrowUp) my -= 1; if (keys.ArrowDown) my += 1;
        }
        const pad = pads[pi];
        let padAim = null;
        if (pad) {
          const ax = pad.axes || [];
          const dz = (v) => (Math.abs(v) < 0.25 ? 0 : v);
          const px = dz(ax[0] || 0), py = dz(ax[1] || 0);
          if (px || py) { mx += px; my += py; }
          const rx = ax[2] || 0, ry = ax[3] || 0;
          if (Math.hypot(rx, ry) > 0.35) padAim = { x: ag.x + rx / Math.hypot(rx, ry) * 7, y: ag.y + ry / Math.hypot(rx, ry) * 7 };
          const b = (i) => !!(pad.buttons[i] && (pad.buttons[i].pressed || pad.buttons[i].value > 0.5));
          const prev = padPrev[pi];
          const edge = (i) => { const now = b(i); const was = !!prev[i]; prev[i] = now; return now && !was; };
          if (edge(7)) inp.fire = true;
          if (edge(0)) inp.interact = true;
          if (edge(1)) inp.melee = true;
          if (edge(2)) inp.shout = true;
          if (edge(3)) inp.gadget = true;
          if (edge(4)) inp.cycle = -1;
          if (edge(5)) inp.cycle = 1;
          if (edge(10)) inp.ammo = true;
          if (pi === 0 || n === 1) {
            if (edge(12)) inp.order = 1; if (edge(14)) inp.order = 2; if (edge(15)) inp.order = 3; if (edge(13)) inp.order = 4;
          }
        }
        const mag = Math.hypot(mx, my);
        if (mag > 1) { mx /= mag; my /= mag; }
        inp.mx = mx; inp.my = my;
        if (mag > 0.2) lastDir[pi] = { x: mx / (mag || 1), y: my / (mag || 1) };
        // aim
        if (padAim) { inp.hasAim = true; inp.aimX = padAim.x; inp.aimY = padAim.y; }
        else if (kb1 && mouse.active) { inp.hasAim = true; inp.aimX = mouse.x; inp.aimY = mouse.y; }
        else if (!kb1 || mag > 0.2) { inp.hasAim = !!(mag > 0.2 || !kb1); inp.aimX = ag.x + lastDir[pi].x * 6; inp.aimY = ag.y + lastDir[pi].y * 6; if (mag <= 0.2 && !kb1) inp.hasAim = false; }
        if (!inp.hasAim) { inp.aimX = ag.x + Math.cos(ag.ang) * 6; inp.aimY = ag.y + Math.sin(ag.ang) * 6; }
        // one-shot actions
        if (once[pre + "shout"]) inp.shout = true;
        if (once[pre + "melee"]) inp.melee = true;
        if (once[pre + "interact"]) inp.interact = true;
        if (once[pre + "gadget"]) inp.gadget = true;
        if (once[pre + "cycle"]) inp.cycle = 1;
        if (once[pre + "ammo"]) inp.ammo = true;
        if (once[pre + "fire"]) inp.fire = true;
        if (kb1 && mouse.left && mouse.active) inp.fire = true;
        if (pi === 0) {
          if (wheel) inp.cycle = Math.sign(wheel);
          for (let k = 1; k <= 4; k++) if (once["p1:o" + k]) inp.order = k;
        }
        if (n === 2 && pi === 1 && keys.Comma) inp.fire = true;
        out[pi] = inp;
      }
      this.clear();
      return out;
    },

    /* Menu navigation with a pad : returns "up", "down", "ok", "back" or null (one result per press). */
    menuNav() {
      const pad = this.pads()[0]; if (!pad) return null;
      const prev = padPrev[2] || (padPrev[2] = {});
      const b = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
      const ay = (pad.axes && pad.axes[1]) || 0, ax = (pad.axes && pad.axes[0]) || 0;
      const st = { up: b(12) || ay < -0.6, down: b(13) || ay > 0.6, left: b(14) || ax < -0.6, right: b(15) || ax > 0.6, ok: b(0), back: b(1) };
      let r = null;
      for (const k of ["up", "down", "left", "right", "ok", "back"]) { if (st[k] && !prev[k]) r = r || k; prev[k] = st[k]; }
      return r;
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
