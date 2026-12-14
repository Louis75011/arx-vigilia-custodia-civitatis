#!/usr/bin/env python3
"""Adds the Arx Vigilia card and captions to the portal (one-shot, idempotent)."""
import os, re
portal = os.path.expanduser("~/Projets/jeux/portail_jeux")
p = os.path.join(portal, "index.html")
s = open(p, encoding="utf8").read()
if "arx-vigilia-custodia-civitatis" in s:
    print("déjà présent")
else:
    card = '''
  <li style="--accent: #e8a820">
    <a class="card" href="https://arx-vigilia-custodia-civitatis.vercel.app">
      <div class="art" aria-hidden="true"><img src="img/arx-vigilia-custodia-civitatis/vignette.jpg" width="640" height="360" alt=""></div>
      <div class="body">
        <h3>Arx Vigilia : Custodia Civitatis</h3>
        <p class="genre">Simili de Police Stories, en vue de dessus</p>
        <p class="text">La Garde de la Cité intervient : sommer, désarmer, entraver, soigner. Trois missions, quatre corps intermédiaires dont il faut gagner la confiance, un bilan de justesse à la fin.</p>
        <div class="tags"><span>1 ou 2 joueurs</span><span>Manette</span><span>Clavier</span></div>
        <div class="play">Jouer</div>
      </div>
    </a>
    <button type="button" class="show" data-game="arx-vigilia-custodia-civitatis" aria-haspopup="dialog" aria-label="Présentation de Arx Vigilia : Custodia Civitatis">Présentation</button>
    <a class="local" data-folder="arx-vigilia-custodia-civitatis" hidden>Copie locale</a>
  </li>
'''
    marker = '<a class="local" data-folder="insula-chartarum-bestiarium" hidden>Copie locale</a>\n  </li>\n'
    assert s.count(marker) == 1
    s = s.replace(marker, marker + card)
    s = s.replace("Mosaïque des dix jeux", "Mosaïque des onze jeux")
    s = s.replace("partage.jpg?v=6", "partage.jpg?v=7")
    open(p, "w", encoding="utf8").write(s)
    print("carte ajoutée")

p = os.path.join(portal, "img/photos.js")
s = open(p, encoding="utf8").read()
if "arx-vigilia-custodia-civitatis" not in s:
    caps = [
        "L'Entrepôt du Port : une sommation fait agenouiller un bandit, un compagnon est alerté",
        "L'Atelier des Tisserands : le cône de lumière de la Garde dans le brouillard",
        "Le Presbytère Saint-Martin : otages, geôliers et portes verrouillées",
        "Écran titre : campagne à un ou deux joueurs",
        "La Garde : la confiance des quatre corps intermédiaires et les trois interventions",
        "Briefing : huit équipements, trois par agent, selon les crédits gagnés",
        "Synthèse : l'indice de justesse sur quatre axes et sa justification",
        "Le graphique de confiance au fil des missions",
        "Le menu Pause commun de la salle de jeux",
    ]
    block = ',\n  "arx-vigilia-custodia-civitatis": [\n' + ",\n".join('    "%s"' % c for c in caps) + "\n  ]\n};"
    idx = s.rstrip().rfind("\n};")
    s = s[:idx].rstrip("\n") + block + "\n"
    open(p, "w", encoding="utf8").write(s)
    print("légendes ajoutées")
