"use strict";
/*
 * Arx Vigilia : écrans HTML (titre, Garde, briefing, synthèse, aide), sauvegarde, exports.
 */
(function (root) {
  const VG = root.VG;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const SAVE_KEY = "arx-vigilia-v1";
  const SCREENS = ["screen-title", "screen-hub", "screen-brief", "screen-synth", "screen-help"];

  /* ------------------------------------------------------------ sauvegarde */
  const Save = {
    data: null,
    fresh() { return { conf: { corp: 50, par: 50, mag: 50, mil: 50 }, hist: [], best: {}, won: {}, charge: JSON.parse(JSON.stringify(VG.CHARGE_DEFAUT)), players: 1 }; },
    load() {
      let d = null;
      try { d = JSON.parse(localStorage.getItem(SAVE_KEY) || "null"); } catch (e) { d = null; }
      const f = this.fresh();
      this.data = d && typeof d === "object" ? Object.assign(f, d) : f;
      this.data.conf = Object.assign(f.conf, this.data.conf || {});
      return this.data;
    },
    persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.data)); } catch (e) { /* storage full or refused */ } },
    reset() { this.data = this.fresh(); this.persist(); }
  };

  /* ------------------------------------------------------------ outils */
  function show(id) {
    SCREENS.forEach((s) => $(s).classList.toggle("hidden", s !== id));
    if (id) { const first = $(id).querySelector("button.primary") || $(id).querySelector("button"); if (first) first.focus({ preventScroll: true }); }
  }
  function hideAll() { SCREENS.forEach((s) => $(s).classList.add("hidden")); }
  const sgn = (v) => (v > 0 ? "+" : "") + v;
  const dCls = (v) => (v > 0 ? "d p" : v < 0 ? "d n" : "d");
  function download(name, mime, text) {
    const blob = new Blob([text], { type: mime + ";charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function levelOf(v) { return v >= 80 ? 2 : v >= 60 ? 1 : 0; }
  const NIVEAU = ["aucun renseignement", "indices par pièce", "positions exactes"];

  /* ------------------------------------------------------------ la Garde */
  function renderHub() {
    const s = Save.data;
    $("hub-corps").innerHTML = VG.CORPS.map((k) => {
      const v = s.conf[k.id], lv = levelOf(v);
      const credit = Math.max(0, Math.min(4, Math.floor((v - 40) / 10)));
      return '<div class="corps"><b style="color:' + k.couleur + '">' + esc(k.nom) + ' : ' + v + '</b>' +
        '<div class="bar"><i style="width:' + v + '%;background:' + k.couleur + '"></i></div>' +
        '<small>Fournit ' + esc(k.apport) + ' : ' + NIVEAU[lv] + '.<br>Crédits : ' + credit + (v >= 70 ? ' · auxiliaire : ' + (k.id === "mil" ? "milicien" : k.id === "par" ? "frère infirmier" : "aucun") : "") + '</small></div>';
    }).join("");
    $("hub-missions").innerHTML = VG.MISSIONS.map((m, i) => {
      const won = s.won[m.id] ? "Réussie" : "Pas encore réussie";
      const best = s.best[m.id] != null ? " · meilleure justesse " + s.best[m.id] : "";
      return '<div class="mission"><h4>' + m.num + '. ' + esc(m.nom) + '</h4><p>' + esc(m.resume) + '</p><div class="st">' + won + best + '</div>' +
        '<button class="primary" data-action="brief" data-m="' + i + '" type="button">Briefing</button></div>';
    }).join("");
    $("title-note").textContent = s.hist.length ? "Campagne en cours : " + s.hist.length + " intervention(s) menée(s)." : "Trois interventions : l'Atelier des Tisserands, l'Entrepôt du Port, le Presbytère Saint-Martin.";
  }

  /* ------------------------------------------------------------ briefing */
  const UIstate = { missionIdx: 0, charge: null, players: 1 };
  function renderBrief(idx) {
    UIstate.missionIdx = idx;
    const m = VG.MISSIONS[idx], s = Save.data;
    if (!UIstate.charge) UIstate.charge = JSON.parse(JSON.stringify(s.charge || VG.CHARGE_DEFAUT));
    $("brief-title").textContent = m.num + ". " + m.nom;
    $("brief-text").textContent = m.accroche;
    const intel = VG.CORPS.map((k) => '<span style="color:' + k.couleur + '">' + esc(k.court) + ' (' + s.conf[k.id] + ')</span> : ' + NIVEAU[levelOf(s.conf[k.id])]).join("<br>");
    $("brief-intel").innerHTML = "<b>Renseignements des corps intermédiaires</b><br>" + intel + (s.conf.mag >= 60 ? "<br>Le plan des lieux vous est communiqué." : "<br>Le plan des lieux est inconnu : explorez.");
    const total = VG.credits(s.conf);
    $("brief-total").textContent = total;
    const aux = [];
    if (s.conf.mil >= 70) aux.push("un milicien (entrave et met à l'abri)");
    if (s.conf.par >= 70) aux.push("un frère infirmier (soigne)");
    $("brief-aux").textContent = aux.length ? "Auxiliaires prêtés : " + aux.join(", ") + "." : "Aucun auxiliaire : il faut 70 de confiance auprès de la Milice ou des Paroisses.";
    renderLoadouts(total);
  }
  function renderLoadouts(total) {
    const used = UIstate.charge.reduce((sum, g) => sum + VG.coutCharge(g), 0);
    $("brief-credits").textContent = total - used;
    [0, 1].forEach((ai) => {
      const g = UIstate.charge[ai];
      const box = $("load-" + ai);
      box.innerHTML = "<h4>" + (ai === 0 ? "Aelius, chef de la Garde" : "Marcus, binôme") + " (" + g.length + " sur 3)</h4>" +
        VG.EQUIP.map((e) => {
          const on = g.includes(e.id);
          const can = on || (g.length < 3 && VG.coutCharge([e.id]) <= total - used);
          return '<label class="eq' + (can ? "" : " off") + '"><input type="checkbox" data-a="' + ai + '" data-e="' + e.id + '"' + (on ? " checked" : "") + (can ? "" : " disabled") + '><span><b>' + esc(e.nom) + '</b> (' + e.cout + ')<small>' + esc(e.desc) + '</small></span></label>';
        }).join("");
      box.querySelectorAll("input").forEach((inp) => inp.addEventListener("change", () => {
        const e = inp.dataset.e;
        if (inp.checked) UIstate.charge[ai].push(e); else UIstate.charge[ai] = UIstate.charge[ai].filter((x) => x !== e);
        renderLoadouts(total);
      }));
    });
  }

  /* ------------------------------------------------------------ synthèse */
  let synth = { res: null, tab: "resume" };
  function axisRows(b) {
    return VG.AXES.map((a) => '<div class="row"><span>' + esc(a.nom) + '</span><div class="bar"><i style="width:' + b.axes[a.id] + '%;background:' + (b.axes[a.id] >= 70 ? "#7ee0a5" : b.axes[a.id] >= 50 ? "#e8a820" : "#ff7b7b") + '"></i></div><b>' + b.axes[a.id] + '</b></div>').join("");
  }
  function justification(G) {
    return VG.AXES.map((a) => {
      const rows = G.log.filter((e) => e.d && e.d[a.id]);
      const lines = rows.map((e) => '<div class="chrono-line"><time>' + VG.fmtTemps(e.t) + '</time><span class="' + dCls(e.d[a.id]) + '">' + sgn(e.d[a.id]) + '</span> ' + esc(e.txt) + '</div>').join("");
      return "<details><summary><b>" + esc(a.nom) + "</b> : départ " + a.base + ", " + rows.length + " événement(s)</summary>" + (lines || '<div class="note">Aucun événement.</div>') + "</details>";
    }).join("");
  }
  function tabHtml(tab) {
    const r = synth.res;
    if (tab === "regles") return '<table class="t"><tr><th>Règle</th><th>Calcul</th></tr>' + VG.REGLES.map((x) => "<tr><td><b>" + esc(x[0]) + "</b></td><td>" + esc(x[1]) + "</td></tr>").join("") + "</table>";
    if (tab === "conf") {
      let html = '<canvas id="chart" width="900" height="300"></canvas><div class="legend" id="chart-legend"></div>';
      if (r) {
        html += '<table class="t"><tr><th>Corps</th><th>Avant</th><th>Variation</th><th>Après</th></tr>' + VG.CORPS.map((k) => "<tr><td>" + esc(k.nom) + "</td><td>" + r.before[k.id] + '</td><td class="' + dCls(Math.round(r.b.trust[k.id])) + '">' + sgn(Math.round(r.b.trust[k.id])) + "</td><td>" + r.after[k.id] + "</td></tr>").join("") + "</table>";
        html += "<h3 class=\"group-title\">Détail du calcul</h3>" + (r.b.lignes.length ? r.b.lignes.map((l) => '<div class="chrono-line"><b style="color:' + VG.CORPS.find((k) => k.id === l[0]).couleur + '">' + esc(VG.CORPS.find((k) => k.id === l[0]).court) + '</b> <span class="' + dCls(l[1]) + '">' + sgn(l[1]) + "</span> " + esc(l[2]) + "</div>").join("") : '<div class="note">Aucune variation.</div>');
      }
      return html;
    }
    if (!r) { // synthèse de campagne
      const h = Save.data.hist;
      if (!h.length) return '<p class="note">Aucune intervention menée : la campagne commence au premier briefing.</p>';
      return '<table class="t"><tr><th>#</th><th>Mission</th><th>Issue</th><th>Justesse</th><th>F</th><th>D</th><th>P</th><th>M</th></tr>' + h.map((e, i) => "<tr><td>" + (i + 1) + "</td><td>" + esc(VG.MISSIONS[e.idx].nom) + "</td><td>" + (e.succes ? "Réussie" : "Perdue") + "</td><td><b>" + e.indice + "</b></td><td>" + e.axes.f + "</td><td>" + e.axes.d + "</td><td>" + e.axes.p + "</td><td>" + e.axes.m + "</td></tr>").join("") + "</table><p class=\"note\">F : parcimonie de la force, D : discernement, P : protection et soin, M : maîtrise procédurale.</p>";
    }
    if (tab === "chrono") return r.G.log.map((e) => '<div class="chrono-line ' + e.kind + '"><time>' + VG.fmtTemps(e.t) + "</time>" + esc(e.txt) + (e.d ? " " + Object.keys(e.d).map((k) => '<span class="' + dCls(e.d[k]) + '">[' + esc(VG.AXES.find((a) => a.id === k).nom.split(" ")[0]) + " " + sgn(e.d[k]) + "]</span>").join(" ") : "") + "</div>").join("");
    const st = r.G.stats;
    return '<div class="score-big">' + r.b.indice + ' <small style="font-size:16px;color:#cbd5e1">sur 100 : ' + esc(r.b.rang) + "</small></div>" +
      '<p class="note">' + (r.b.succes ? "Cité sécurisée" : "Mission perdue") + " en " + VG.fmtTemps(r.b.duree) + ", difficulté " + esc(r.G.diff) + ", graine " + r.G.seed + ".</p>" +
      '<div class="axes">' + axisRows(r.b) + "</div>" +
      '<p class="note">Sommations : ' + st.shouts + " · reddition(s) : " + st.surrenders + " · entravés vivants : " + st.arrested + " · soins : " + st.healed + " · tirs : " + st.shots + " (létaux justifiés " + st.lethalJust + ", sans sommation " + st.lethalNoWarn + ", injustifiés " + st.lethalUnjust + ") · portes inspectées au miroir : " + st.doorsMirrored + ".</p>" +
      "<h3 class=\"group-title\">Justification des notes</h3>" + justification(r.G);
  }
  function renderSynth(res, tab) {
    synth.res = res; synth.tab = tab || "resume";
    $("synth-title").textContent = res ? (res.b.succes ? "Intervention réussie : " : "Intervention perdue : ") + res.G.mission.nom : "Synthèse de campagne";
    $("synth-tabs").querySelectorAll("button").forEach((b) => {
      b.classList.toggle("on", b.dataset.tab === synth.tab);
      if (b.dataset.tab === "chrono") b.style.display = res ? "" : "none";
    });
    $("synth-body").innerHTML = tabHtml(synth.tab);
    $("btn-md").textContent = res ? "Exporter le rapport (.md)" : "Exporter la campagne (.md)";
    $("btn-json").textContent = res ? "Exporter les métriques (.json)" : "Exporter la campagne (.json)";
    if (synth.tab === "conf") {
      const series = VG.Render.chart($("chart"), Save.data.hist);
      $("chart-legend").innerHTML = series.map((s) => '<span><i style="background:' + s.col + '"></i>' + esc(s.nom) + "</span>").join("");
    }
  }
  function campagneMarkdown() {
    const h = Save.data.hist, L = ["# Arx Vigilia : synthèse de campagne", ""];
    L.push("| # | Mission | Issue | Justesse | Force | Discernement | Protection | Maîtrise |", "|---|---|---|---|---|---|---|---|");
    h.forEach((e, i) => L.push("| " + (i + 1) + " | " + VG.MISSIONS[e.idx].nom + " | " + (e.succes ? "Réussie" : "Perdue") + " | " + e.indice + " | " + e.axes.f + " | " + e.axes.d + " | " + e.axes.p + " | " + e.axes.m + " |"));
    L.push("", "## Confiance actuelle", "");
    VG.CORPS.forEach((k) => L.push("- " + k.nom + " : " + Save.data.conf[k.id]));
    return L.join("\n") + "\n";
  }
  function exportCurrent(kind) {
    const r = synth.res;
    if (r) {
      const base = "arx-vigilia-" + r.G.mission.id + "-" + r.G.seed;
      if (kind === "md") download(base + ".md", "text/markdown", VG.rapportMarkdown(r.G, r.b, r.after));
      else download(base + ".json", "application/json", VG.metriquesJson(r.G, r.b, r.after));
    } else if (kind === "md") download("arx-vigilia-campagne.md", "text/markdown", campagneMarkdown());
    else download("arx-vigilia-campagne.json", "application/json", JSON.stringify({ jeu: "Arx Vigilia", version: VG.VERSION, confiance: Save.data.conf, historique: Save.data.hist, meilleurs: Save.data.best }, null, 2));
  }

  function renderHelp() {
    $("help-table").innerHTML = VG.AIDE.map((r) => "<tr><td>" + esc(r[0]) + "</td><td>" + esc(r[1]) + "</td></tr>").join("");
  }

  VG.UI = { Save, show, hideAll, renderHub, renderBrief, renderSynth, renderHelp, exportCurrent, state: UIstate, esc };
})(typeof window !== "undefined" ? window : globalThis);
