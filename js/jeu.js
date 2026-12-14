"use strict";
/*
 * Arx Vigilia : boucle principale, enchaînement des écrans, son, branchement du menu Pause commun.
 */
(function (root) {
  const VG = root.VG;
  const UI = VG.UI, Save = UI.Save;
  const $ = (id) => document.getElementById(id);
  const canvas = $("game-canvas"), ctx = canvas.getContext("2d");
  const state = { mode: "title", G: null, pausedBySalle: false, helpOpen: false, finishing: false, players: 1, result: null, lastStats: null };

  Save.load();
  VG.Input.init(canvas);
  UI.renderHelp();

  /* ------------------------------------------------------------ son (effets seulement, discrets) */
  const Sfx = {
    ac: null, vol: 0.8,
    ensure() { if (!this.ac) { const C = root.AudioContext || root.webkitAudioContext; if (C) this.ac = new C(); } if (this.ac && this.ac.state === "suspended") this.ac.resume(); return this.ac; },
    tone(f0, f1, dur, type, gain) {
      const ac = this.ensure(); if (!ac || this.vol <= 0) return;
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
      o.type = type || "sine"; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
      g.gain.setValueAtTime((gain || 0.15) * this.vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
    },
    noise(dur, gain) {
      const ac = this.ensure(); if (!ac || this.vol <= 0) return;
      const n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = buf; g.gain.value = (gain || 0.2) * this.vol;
      s.connect(g); g.connect(ac.destination); s.start();
    },
    react(G) {
      const s = G.stats, p = state.lastStats || s;
      if (s.shots > p.shots) this.noise(0.12, 0.25);
      if (s.shouts > p.shouts) this.tone(420, 200, 0.28, "sawtooth", 0.12);
      if (s.flash > p.flash) this.noise(0.5, 0.3);
      if (s.gaz > p.gaz) this.noise(0.4, 0.12);
      if (s.surrenders > p.surrenders || s.arrested > p.arrested) this.tone(520, 780, 0.16, "triangle", 0.12);
      if (s.agentsDown > p.agentsDown || s.friendly > p.friendly) this.tone(180, 60, 0.4, "square", 0.12);
      state.lastStats = Object.assign({}, s);
    }
  };

  /* ------------------------------------------------------------ flux des écrans */
  function setMode(mode) {
    state.mode = mode;
    VG.Input.enabled = mode === "play" && !state.helpOpen;
  }
  function toTitle() { state.G = null; state.finishing = false; setMode("title"); UI.renderHub(); UI.show("screen-title"); redrawIdle(); }
  function toHub() { state.G = null; setMode("hub"); UI.renderHub(); UI.show("screen-hub"); redrawIdle(); }
  function toBrief(i) { setMode("brief"); UI.renderBrief(i); UI.show("screen-brief"); }
  function toSynth(res, tab) { setMode("synth"); UI.renderSynth(res, tab); UI.show("screen-synth"); }

  function auxiliaires() {
    const c = Save.data.conf, out = [];
    if (c.mil >= 70) out.push("milicien");
    if (c.par >= 70) out.push("infirmier");
    return out;
  }
  function startMission(idx, opts) {
    opts = opts || {};
    const m = VG.MISSIONS[idx];
    state.G = VG.nouvelleMission({
      missionIdx: idx, seed: opts.seed, diff: root.Salle.difficulty(), players: state.players, confiance: Save.data.conf,
      dejaReussie: !!Save.data.won[m.id], charge: UI.state.charge || Save.data.charge, auxiliaires: auxiliaires(), headless: !!opts.headless
    });
    state.finishing = false; state.lastStats = null;
    UI.hideAll(); VG.Input.mode = state.players; setMode("play");
    root.Salle.firstGuide("mission", missionGuide());
    return state.G;
  }
  function missionGuide() {
    return [
      { title: "Votre mission", text: "Maîtrisez tous les suspects sans verser de sang inutile, et mettez les innocents à l'abri. Les lumières montrent ce que voient vos agents." },
      { title: "Sommez avant de tirer", text: "Espace ou F : la sommation entame la résolution morale des suspects en face de vous. À zéro, ils se rendent. Tirer en premier est lourdement sanctionné." },
      { title: "Commandez le binôme", text: "1 : suivre. 2 : tenir l'angle visé. 3 : poster à la porte visée et lancer une grenade. 4 : entraver et sécuriser." },
      { title: "Entravez et soignez", text: "E : ouvrir, entraver un homme à genoux, mettre un innocent à l'abri, soigner un blessé (même un suspect). Le miroir (G) montre une pièce sous la porte." }
    ];
  }
  function finishMission() {
    const G = state.G;
    const b = VG.bilan(G);
    const before = Object.assign({}, Save.data.conf);
    const after = VG.appliquerConfiance(before, b.trust);
    const id = G.mission.id;
    Save.data.hist.push({ idx: G.missionIdx, indice: b.indice, axes: b.axes, conf: after, succes: b.succes, t: Date.now(), seed: G.seed });
    Save.data.conf = after;
    if (b.succes) Save.data.won[id] = true;
    if (Save.data.best[id] == null || b.indice > Save.data.best[id]) Save.data.best[id] = b.indice;
    Save.data.charge = UI.state.charge || Save.data.charge;
    Save.data.players = state.players;
    Save.persist();
    root.Salle.add("interventions", 1);
    root.Salle.best("justesse", b.indice, "max");
    state.result = { G, b, before, after };
    state.G = null; state.finishing = false;
    toSynth(state.result, "resume");
  }

  /* ------------------------------------------------------------ clics */
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-action],[data-tab]");
    if (!t) return;
    Sfx.ensure();
    if (t.dataset.tab) { UI.renderSynth(state.result && state.mode === "synth" && !state.campaign ? state.result : state.campaign ? null : state.result, t.dataset.tab); return; }
    const a = t.dataset.action;
    state.campaign = false;
    switch (a) {
      case "solo": state.players = 1; VG.Input.mode = 1; toHub(); break;
      case "duo": state.players = 2; VG.Input.mode = 2; toHub(); break;
      case "garde": toHub(); break;
      case "titre": toTitle(); break;
      case "brief": toBrief(Number(t.dataset.m)); break;
      case "go": startMission(UI.state.missionIdx); break;
      case "synth-camp": state.campaign = true; state.result = state.result; toSynth(null, "resume"); break;
      case "export-md": UI.exportCurrent("md"); break;
      case "export-json": UI.exportCurrent("json"); break;
      case "aide": openHelp(true); break;
      case "help-close": openHelp(false); break;
      case "reset": root.Salle.confirm("Effacer toute la progression de la Garde (confiance, interventions, équipement) ?", { yes: "Effacer", no: "Garder" }).then((ok) => { if (ok) { Save.reset(); UI.state.charge = null; toTitle(); } }); break;
    }
  });
  // the "Synthèse" tab of a finished mission or of the campaign
  $("synth-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    UI.renderSynth(state.campaign ? null : state.result, b.dataset.tab);
  });

  function openHelp(on) {
    state.helpOpen = on;
    if (on) { $("screen-help").classList.remove("hidden"); const b = $("screen-help").querySelector("button"); if (b) b.focus(); }
    else { $("screen-help").classList.add("hidden"); }
    VG.Input.enabled = state.mode === "play" && !state.helpOpen;
  }
  window.addEventListener("keydown", (e) => {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.code === "KeyH" && !(root.Salle.isOpen && root.Salle.isOpen())) { openHelp(!state.helpOpen); e.preventDefault(); }
    else if (e.code === "Escape" && state.helpOpen) { openHelp(false); e.stopImmediatePropagation(); }
    else if (e.code === "KeyF" && state.mode !== "play") { toggleFs(); }
  }, true);
  function toggleFs() {
    const el = document.documentElement;
    if (!document.fullscreenElement) { (el.requestFullscreen || el.webkitRequestFullscreen || function () {}).call(el); }
    else (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document);
  }
  $("btn-bar-fs").addEventListener("click", toggleFs);
  $("btn-bar-help").addEventListener("click", () => openHelp(!state.helpOpen));
  $("btn-bar-pause").addEventListener("click", () => root.Salle.open());
  $("btn-bar-hub").addEventListener("click", () => root.Salle.goPortal());

  /* ------------------------------------------------------------ menu Pause commun */
  root.Salle.init({
    id: "arx-vigilia-custodia-civitatis",
    music: false,
    sfx: true,
    onVolume: ({ sfx }) => { Sfx.vol = sfx; },
    difficulty: true,
    onDifficulty: () => {},
    controls: [
      ["Déplacement", "Z Q S D ou flèches (seul)", "Stick gauche"],
      ["Viser", "Souris", "Stick droit"],
      ["Sommation", "Espace ou F", "X"],
      ["Tir (semonce si visé à côté)", "Clic gauche", "Gâchette droite"],
      ["Coup au corps", "V", "B"],
      ["Interagir : porte, entraver, soigner, preuve", "E", "A"],
      ["Gadget : utiliser, changer, munitions", "Clic droit ou G, Tab ou molette, R", "Y, bumpers, clic du stick gauche"],
      ["Ordres au binôme", "1 suivre, 2 tenir, 3 porte, 4 entraver", "Croix : haut, gauche, droite, bas"],
      ["Joueur 2 (clavier)", "Flèches, Entrée, virgule, point, barre oblique, Maj droite", "Seconde manette"],
      ["Aide", "H", ""],
      ["Pause", "Échap", "Start"]
    ],
    onPause: () => { state.pausedBySalle = true; },
    onResume: () => { state.pausedBySalle = false; },
    onTitle: () => { state.pausedBySalle = false; toTitle(); },
    canTitle: () => state.mode !== "title",
    leaveWarning: "L'intervention en cours sera perdue.",
    saveKeys: ["arx-vigilia-v1"],
    records: () => [
      ["Interventions menées", Save.data.hist.length],
      ["Interventions réussies", Object.keys(Save.data.won).length + " sur 3"],
      ["Meilleure justesse", Math.max(0, ...Object.values(Save.data.best)) || "aucune"],
      ["Confiance : Corporations, Paroisses, Magistrature, Milice", VG.CORPS.map((k) => Save.data.conf[k.id]).join(" / ")]
    ],
    guide: () => missionGuide(),
    canOpenByKey: () => !state.helpOpen,
    canOpenByPad: () => true,
    button: false
  });

  /* ------------------------------------------------------------ boucle */
  let last = performance.now(), focusIdx = 0;
  function redrawIdle() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#04070f"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  function menuNav() {
    if (state.mode === "play" && !state.helpOpen) return;
    if (root.Salle.isOpen && root.Salle.isOpen()) return;
    const nav = VG.Input.menuNav(); if (!nav) return;
    const open = Array.from(document.querySelectorAll(".overlay:not(.hidden)")).pop(); if (!open) return;
    const items = Array.from(open.querySelectorAll("button:not(:disabled), input:not(:disabled)")).filter((b) => b.offsetParent);
    if (!items.length) return;
    let i = items.indexOf(document.activeElement); if (i < 0) i = 0;
    if (nav === "down" || nav === "right") i = (i + 1) % items.length;
    else if (nav === "up" || nav === "left") i = (i - 1 + items.length) % items.length;
    else if (nav === "ok") { items[i].click(); return; }
    else if (nav === "back") { const b = open.querySelector("[data-back]"); if (b) b.click(); return; }
    items[i].focus();
  }
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const G = state.G;
    if (G) {
      const paused = state.pausedBySalle || state.helpOpen;
      if (state.mode === "play" && !paused) {
        VG.step(G, dt, VG.Input.poll(G));
        Sfx.react(G);
        if (G.status !== "play" && !state.finishing) state.finishing = true;
        if (state.finishing && G.endT > 2.4) finishMission();
      }
      if (state.G) VG.Render.draw(ctx, G, { aim: VG.Input.aimPoint() });
    }
    menuNav();
    requestAnimationFrame(frame);
  }
  redrawIdle();
  UI.renderHub();
  UI.show("screen-title");
  requestAnimationFrame(frame);

  /* Hooks for the automatic checks (outils/controle.mjs). */
  root.__vigilia = { VG, state, startMission, toHub, toTitle, toSynth, finishMission, Save, UI, Sfx, openHelp };
})(typeof window !== "undefined" ? window : globalThis);
