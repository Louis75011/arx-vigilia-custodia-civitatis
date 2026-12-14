# Arx Vigilia : Custodia Civitatis

Onzième jeu de la [salle de jeux](https://salle-de-jeux-louis.vercel.app). Simili de *Police Stories* : la Garde de la Cité intervient en vue de dessus, au tir mesuré, à la sommation et au soin, et se bâtit la confiance des corps intermédiaires. Un ou deux joueurs, clavier, souris ou manette.

Jouer en ligne : <https://arx-vigilia-custodia-civitatis.vercel.app>

*Police Stories* n'est ici qu'une inspiration de genre : aucun nom, aucun personnage, aucune image ni aucun son n'en est repris. Tout (cartes, personnages, effets, règles de justesse) est écrit et dessiné par le code, sans bibliothèque.

## Principe

Trois interventions : **l'Atelier des Tisserands**, **l'Entrepôt du Port**, **le Presbytère Saint-Martin**. Chaque lieu est généré à partir d'une graine (affichée dans le journal) : pièces, portes, portes verrouillées, fenêtres, mobilier qui fait couvert.

- **Vision et brouillard** : chaque agent éclaire un cône (lancer de rayons). Ce que vous ne voyez pas n'est que mémoire ; les ennemis ne se montrent que dans la lumière.
- **Quatre sortes de personnes** : innocents, compagnons abusés (qui cèdent vite), bandits, meneurs (qui tiennent longtemps). Chacun a un état (calme, vigilant, retranché, à genoux, entravé, blessé, otage...) et une **résolution morale** de 0 à 100, visible au-dessus de la tête.
- **Sommation avant tout** : crier à bonne portée, bien en face, par surprise ou à plusieurs fait baisser la résolution. À zéro, le suspect lâche son arme et se met à genoux. On l'entrave ensuite (E), on soigne les blessés (E), on met les innocents à l'abri.
- **Tir justifié ou non** : le journal compte chaque tir (sommation préalable, menace réelle, blessé, innocent touché) et note la justesse sur quatre axes.
- **Équipement** (huit pièces, trois par agent) : miroir sous la porte, grenade aveuglante, grenade incapacitante (gaz), bouclier de pavois, outil d'effraction, munitions non létales, trousse de secours complète, gilet renforcé.
- **Le binôme** : en solo, le second agent obéit à quatre ordres (1 suivre, 2 tenir l'angle, 3 porter la porte et lancer, 4 entraver et sécuriser) et garde des réflexes (crier, ne pas tirer dans la ligne d'un allié, relever un chef à terre). À deux, chacun pilote un agent.
- **La Garde (stratégie)** : quatre corps intermédiaires, les Corporations artisanales, les Paroisses et Œuvres, la Magistrature et la Milice bourgeoise. Leur confiance monte avec une conduite juste et descend avec la brutalité. Elle donne des renseignements avant la mission (indices par pièce à 60, positions exactes à 80, plan des lieux par la Magistrature), des crédits d'équipement et des auxiliaires (milicien, frère infirmier, à 70).
- **Synthèse** : indice de justesse sur quatre axes (parcimonie de la force, discernement des statuts, protection et soin des vies, maîtrise procédurale), chronologie horodatée, graphique de la confiance au fil des missions, règles de calcul, export du rapport en Markdown et des métriques en JSON.

## Commandes

| Action | Clavier et souris (J1) | Joueur 2 (clavier) | Manette |
|---|---|---|---|
| Déplacement | Z Q S D (flèches en solo) | Flèches | Stick gauche |
| Viser | Souris | Direction | Stick droit |
| Sommation | Espace ou F | Entrée | X |
| Tir (semonce) | Clic gauche | Virgule | Gâchette droite |
| Coup au corps | V | Point | B |
| Interagir : porte, entraver, soigner, preuve | E | Barre oblique | A |
| Gadget : utiliser, changer, munitions | Clic droit ou G, Tab ou molette, R | Maj droite, apostrophe | Y, bumpers |
| Ordres au binôme | 1, 2, 3, 4 | | Croix |
| Aide | H | | |
| Pause | Échap | | Start |

Le menu Pause est commun à tous les jeux de la salle (volumes, difficulté, plein écran, retour au titre, retour à la salle). La progression est sauvegardée dans le navigateur.

Pas de commande tactile pour l'instant : le jeu se joue au clavier, à la souris ou à la manette.

## Lancer et contrôler

Site statique : `python3 -m http.server 8080` dans le dossier, puis <http://localhost:8080>.

```
bash outils/syntaxe.sh                      contrôle de syntaxe
node outils/essai_moteur.mjs 3              moteur sans navigateur : cartes, règles, parties de robot sur les trois missions
node outils/controle.mjs                    Chromium invisible : écrans, boucle complète, exports, deux joueurs, manette
node outils/captures.mjs                    captures pour le portail
node outils/partage.mjs                     bandeau de partage
node outils/en_ligne.mjs                    contrôle de la version publiée
```

## Organisation du code

```
index.html, css/style.css       page et styles
js/socle.js                     menu Pause commun (copie de la salle de jeux)
js/donnees.js                   corps, équipements, types de personnes, missions, textes de règles
js/moteur.js                    simulation sans DOM : cartes, vision, A*, morale, tirs, binôme, bilan, exports
js/entrees.js                   clavier, souris, deux manettes
js/rendu.js                     dessin Canvas et graphique de confiance
js/interface.js                 écrans HTML, sauvegarde, exports
js/jeu.js                       boucle principale, son, menu Pause
js/extras.js, sw.js             version et service worker (réseau d'abord)
outils/                         contrôles
```

## Déploiement

Dépôt public relié à Vercel (site statique, aucun réglage) : chaque `git push` sur `main` redéploie. `vercel.json` règle les en-têtes (service worker sans cache, manifeste, `nosniff`).

## Licence

MIT (voir `LICENSE`).
