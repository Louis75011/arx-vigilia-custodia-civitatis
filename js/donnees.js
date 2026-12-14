"use strict";
/*
 * Arx Vigilia : données du jeu (palette, corps intermédiaires, équipement, trois missions, règles de calcul).
 * Aucun accès au DOM : ce fichier se charge aussi sous Node pour les essais automatiques.
 * Les cartes sont décrites par des pièces rectangulaires [x, y, largeur, hauteur] et des portes ; le moteur
 * construit la grille à partir de cette description (voir moteur.js, buildMap).
 */
(function (root) {
  const VG = root.VG = root.VG || {};

  VG.TILE = 24;
  VG.W = 40;
  VG.H = 24;
  VG.HUD_H = 64;

  VG.PAL = {
    marine: "#0F2A6B", ardoise: "#1E293B", parchemin: "#F8FAFC", or: "#E8A820",
    fond: "#070d1e", rouge: "#c2410c", vert: "#3f9d6b"
  };

  /* Les quatre corps intermédiaires de la cité. */
  VG.CORPS = [
    { id: "corp", nom: "Corporations artisanales", court: "Corporations", couleur: "#E8A820", apport: "les effectifs et les emplacements des compagnons" },
    { id: "par", nom: "Paroisses et Œuvres", court: "Paroisses", couleur: "#8ec5ff", apport: "les emplacements des innocents et des otages" },
    { id: "mag", nom: "Magistrature", court: "Magistrature", couleur: "#d6b3ff", apport: "le plan des lieux et les preuves à saisir" },
    { id: "mil", nom: "Milice bourgeoise", court: "Milice", couleur: "#7ee0a5", apport: "les emplacements des hommes armés" }
  ];

  /* Équipement : coût en crédits légitimes, charges par mission. Chaque agent emporte trois objets. */
  VG.EQUIP = [
    { id: "miroir", nom: "Miroir sous la porte", cout: 1, charges: 3, court: "MIR", desc: "Glissé sous une porte fermée (G, face à la porte) : montre la pièce 5 secondes." },
    { id: "flash", nom: "Grenade aveuglante", cout: 2, charges: 2, court: "FLA", desc: "Sidère les personnes qui la voient éclater : résolution fortement réduite, immobiles 4 s." },
    { id: "gaz", nom: "Grenade incapacitante (gaz)", cout: 2, charges: 2, court: "GAZ", desc: "Nuage de 6 s : les suspects perdent leur résolution, mais le gaz gêne aussi la Garde et les innocents." },
    { id: "pavois", nom: "Bouclier de pavois", cout: 3, charges: 0, court: "PAV", desc: "Arrête les balles venant de face (cône de 140 degrés) ; marche plus lente." },
    { id: "effraction", nom: "Outil d'effraction", cout: 1, charges: 0, court: "EFF", desc: "Crochète une porte verrouillée en 2,5 s et sans bruit (7 s et bruyant sans l'outil)." },
    { id: "nonletal", nom: "Munitions non létales", cout: 2, charges: 0, court: "NLT", desc: "Balles de caoutchouc (touche R pour changer) : sidèrent et font perdre la résolution, sans tuer." },
    { id: "trousse", nom: "Trousse de secours complète", cout: 2, charges: 0, court: "SOI", desc: "Soins deux fois plus rapides, et ils relèvent mieux." },
    { id: "gilet", nom: "Gilet renforcé", cout: 3, charges: 0, court: "GIL", desc: "Réduit de 40 % les dégâts des balles reçues." }
  ];
  VG.EQUIP_BY_ID = {};
  VG.EQUIP.forEach((e) => { VG.EQUIP_BY_ID[e.id] = e; });

  VG.CHARGE_DEFAUT = [["miroir", "flash", "nonletal"], ["effraction", "gaz", "trousse"]];

  /* Types d'acteurs : résolution morale de départ, sensibilité aux sommations, armement, rythme. */
  VG.TYPES = {
    civil: { nom: "Innocent", res: 0, hp: 60 },
    compagnon: { nom: "Compagnon abusé", res: 42, sens: 1.35, hp: 100, armed: false, reaction: 0.9 },
    bandit: { nom: "Bandit de droit commun", res: 55, sens: 1.0, hp: 100, armed: true, reaction: 1.4, cadence: 1.7, degats: 22, portee: 11 },
    meneur: { nom: "Meneur subversif", res: 88, sens: 0.62, hp: 110, armed: true, reaction: 0.45, cadence: 1.15, degats: 30, portee: 12, cover: 45 }
  };

  /* Difficulté : agit sur les suspects (résolution, délai de réaction, dégâts, cadence). */
  VG.DIFF = {
    facile: { res: 0.82, reaction: 1.4, degats: 0.7, cadence: 1.3 },
    normal: { res: 1, reaction: 1, degats: 1, cadence: 1 },
    difficile: { res: 1.12, reaction: 0.75, degats: 1.25, cadence: 0.8 }
  };

  /*
   * Missions. rooms : pièces [x, y, l, h]. doors : portes (locked = verrouillée). windows : fenêtres (laissent passer
   * le regard, pas le corps). cover : mobilier fixe [x, y, l, h]. barricades : tableaux de caisses posées au hasard
   * dans une pièce. spawns : placement au hasard (graine) dans la pièce nommée.
   */
  VG.MISSIONS = [
    {
      id: "tisserands", nom: "L'Atelier des Tisserands", num: 1,
      resume: "Un trouble social a gagné l'atelier : des artisans abusés, des meneurs armés parmi eux. Priorité absolue au discernement : on ne tire pas sur un homme désarmé.",
      accroche: "Les compagnons ont arrêté les métiers et fermé les portes. Deux meneurs les poussent à l'émeute. Ramenez-les à la raison, sans verser de sang.",
      start: [[2.5, 11.5], [2.5, 12.5], [3.5, 12.5]],
      rooms: {
        galerie: [1, 10, 38, 4], nord1: [1, 1, 12, 8], nord2: [14, 1, 12, 8], nord3: [27, 1, 12, 8],
        sud1: [1, 15, 10, 8], atelier: [12, 15, 16, 8], sud3: [29, 15, 10, 8]
      },
      noms: { galerie: "Galerie", nord1: "Magasin de laine", nord2: "Teinturerie", nord3: "Salle des maîtres", sud1: "Logement", atelier: "Grand atelier", sud3: "Réserve" },
      doors: [{ x: 6, y: 9 }, { x: 19, y: 9 }, { x: 32, y: 9 }, { x: 5, y: 14 }, { x: 19, y: 14 }, { x: 33, y: 14 },
        { x: 13, y: 4 }, { x: 26, y: 5 }, { x: 11, y: 19 }, { x: 28, y: 19 }],
      windows: [[3, 9], [9, 9], [23, 9], [36, 9], [15, 14], [30, 14]],
      cover: [[3, 3, 6, 1], [3, 6, 6, 1], [16, 3, 8, 1], [16, 6, 8, 1], [29, 3, 2, 3], [34, 3, 2, 3], [3, 17, 2, 2],
        [14, 17, 12, 1], [14, 20, 12, 1], [31, 17, 6, 1], [31, 20, 6, 1]],
      barricades: [],
      spawns: [
        { kind: "compagnon", room: "nord1", n: 2 }, { kind: "compagnon", room: "nord2", n: 2 }, { kind: "compagnon", room: "atelier", n: 2 },
        { kind: "compagnon", room: "nord3", n: 1 }, { kind: "meneur", room: "nord3", n: 1 }, { kind: "meneur", room: "atelier", n: 1 },
        { kind: "civil", room: "sud1", n: 2 }, { kind: "civil", room: "nord1", n: 1 }, { kind: "civil", room: "sud3", n: 1 }
      ],
      preuves: { requises: false }
    },
    {
      id: "entrepot", nom: "L'Entrepôt du Port", num: 2,
      resume: "Contrebande armée au port : bandits de droit commun, un meneur, des portes verrouillées, des embuscades derrière les caisses et quatre preuves à saisir.",
      accroche: "Des caisses d'armes ont été débarquées de nuit. Les hommes de l'entrepôt sont armés. Saisissez les preuves, arrêtez-les vivants, protégez les dockers.",
      start: [[2.5, 11.5], [2.5, 12.5], [3.5, 12.5]],
      rooms: {
        quai: [1, 9, 5, 6], hall: [7, 2, 20, 12], bureau1: [28, 2, 10, 6], bureau2: [28, 9, 10, 5],
        reserve: [7, 15, 14, 7], cale: [22, 15, 16, 7]
      },
      noms: { quai: "Quai", hall: "Grand entrepôt", bureau1: "Bureau du fond", bureau2: "Comptoir", reserve: "Réserve", cale: "Cale sèche" },
      doors: [{ x: 6, y: 11 }, { x: 27, y: 4, locked: true }, { x: 27, y: 11 }, { x: 12, y: 14, locked: true },
        { x: 24, y: 14 }, { x: 32, y: 8 }, { x: 21, y: 18 }, { x: 32, y: 14, locked: true }],
      windows: [[6, 9], [6, 13], [27, 6], [27, 9]],
      cover: [[30, 3, 3, 1], [34, 5, 3, 1], [30, 11, 5, 1], [9, 17, 4, 1], [15, 19, 4, 1], [24, 17, 4, 1], [30, 19, 6, 1]],
      barricades: [{ room: "hall", n: 16 }],
      spawns: [
        { kind: "bandit", room: "hall", n: 3 }, { kind: "bandit", room: "bureau1", n: 1 }, { kind: "meneur", room: "bureau1", n: 1 },
        { kind: "bandit", room: "cale", n: 2 }, { kind: "compagnon", room: "hall", n: 2 },
        { kind: "civil", room: "hall", n: 1 }, { kind: "civil", room: "reserve", n: 1 }
      ],
      preuves: { requises: true, lots: [{ room: "bureau1", n: 1 }, { room: "bureau2", n: 1 }, { room: "cale", n: 1 }, { room: "reserve", n: 1 }] }
    },
    {
      id: "presbytere", nom: "Le Presbytère Saint-Martin", num: 3,
      resume: "Prise d'otages par des subversifs endurcis. Forte contrainte de précision et de sauvetage : un otage dont le geôlier se sent acculé finit par être blessé.",
      accroche: "Trois meneurs tiennent le presbytère avec cinq otages. Chaque minute compte : avancez vite, mais ne tirez que pour sauver une vie.",
      start: [[2.5, 11.5], [2.5, 12.5], [3.5, 12.5]],
      rooms: {
        parvis: [1, 10, 6, 4], couloir: [8, 2, 4, 20], paroissiale: [13, 2, 12, 8], cuisine: [13, 11, 10, 5],
        sacristie: [13, 17, 10, 5], chapelle: [26, 2, 12, 10], biblio: [24, 13, 14, 9], bureau: [1, 2, 6, 6], dortoir: [1, 15, 6, 7]
      },
      noms: { parvis: "Parvis", couloir: "Grand couloir", paroissiale: "Salle paroissiale", cuisine: "Cuisine", sacristie: "Sacristie",
        chapelle: "Chapelle", biblio: "Bibliothèque", bureau: "Bureau du curé", dortoir: "Dortoir" },
      doors: [{ x: 7, y: 11 }, { x: 12, y: 5 }, { x: 12, y: 13 }, { x: 12, y: 19, locked: true }, { x: 25, y: 5 },
        { x: 23, y: 14 }, { x: 23, y: 19 }, { x: 31, y: 12 }, { x: 7, y: 5 }, { x: 7, y: 18 }],
      windows: [[18, 10], [20, 16], [34, 12], [4, 14]],
      cover: [[15, 4, 6, 1], [15, 7, 6, 1], [28, 3, 1, 4], [34, 3, 1, 4], [31, 8, 3, 1], [15, 13, 5, 1], [26, 15, 1, 5], [30, 16, 5, 1],
        [34, 19, 3, 1], [15, 19, 5, 1], [3, 4, 2, 1], [3, 17, 2, 1], [3, 20, 2, 1]],
      barricades: [],
      spawns: [
        { kind: "bandit", room: "couloir", n: 1 }, { kind: "bandit", room: "cuisine", n: 1 },
        { kind: "civil", room: "bureau", n: 1 }, { kind: "civil", room: "dortoir", n: 1 }
      ],
      /* Un geôlier (meneur) et ses otages : le geôlier est placé au hasard dans la pièce, les otages à moins de 2,6 cases. */
      geoliers: [{ room: "chapelle", otages: 2 }, { room: "paroissiale", otages: 1 }, { room: "sacristie", otages: 2 }],
      preuves: { requises: false }
    }
  ];

  /* Règles de calcul, affichées dans l'onglet « Règles » de la synthèse. Chaque ligne est appliquée par le moteur. */
  VG.REGLES = [
    ["Résolution morale (0 à 100)", "Chaque suspect a une résolution de départ : compagnon 42, bandit 55, meneur 88 (selon la difficulté). À 0, il se rend : il lâche son arme et s'agenouille. Elle remonte de 1,5 par seconde si aucun agent ne le voit depuis 4 s."],
    ["Sommation (Espace ou F)", "Perte = (32 × cône × distance × sensibilité) + surprise 14 si le suspect ne se doutait de rien + 4 par agent qui le voit + 10 s'il est sidéré. Cône : 1,0 si vous le visez à 35 degrés près, 0,7 jusqu'à 70, 0,4 au delà. Distance : 1 moins la distance sur 10 (au moins 0,25). Sensibilité : compagnon 1,35, bandit 1,0, meneur 0,62. Un meneur retranché ne perd que la moitié, sauf s'il est pris de flanc."],
    ["Coup de semonce", "Un tir qui passe à moins de 1,5 case d'un suspect qui hésite lui retire 35 de résolution (18 pour un meneur). Il ne blesse personne."],
    ["Grenade aveuglante", "Tout suspect qui la voit éclater à moins de 5 cases perd 45 de résolution et reste sidéré 4 s. Un agent qui la regardait de face est ébloui 1,8 s."],
    ["Gaz incapacitant", "Nuage de 3,2 cases pendant 6,5 s : les suspects perdent 9 de résolution par seconde et restent sidérés ; la Garde marche à 60 % et perd 3 points de vie par seconde ; un innocent perd 2 points par seconde."],
    ["Coup au corps (V)", "À moins de 1,3 case : le suspect perd 50 de résolution et reste sidéré 2,5 s. Il ne peut pas être tué par ce coup."],
    ["Balles non létales", "Ne tuent jamais : la cible perd 45 de résolution et reste sidérée 3 s."],
    ["Tir létal : trois cas", "Justifié : sur un homme armé qui vous vise ou a déjà tiré (légitime défense). Justifié mais sans sommation entendue : même chose, mais la maîtrise procédurale baisse. Injustifié : sur un suspect qui ne vous visait pas, un homme désarmé, un innocent ou un homme à genoux."],
    ["Indice de justesse (0 à 100)", "Moyenne de quatre axes, chacun entre 0 et 100. Parcimonie de la force : départ 100. Discernement des statuts : départ 100. Protection et soin des vies : départ 30. Maîtrise procédurale : départ 50 (sommations, preuves, sécurité du binôme)."],
    ["Parcimonie de la force", "Tir létal justifié : moins 6. Justifié mais sans sommation : moins 10. Injustifié : moins 30 (moins 35 sur un homme désarmé). Tir sur un homme à genoux ou entravé : moins 30. Tir fratricide : moins 10. Reddition obtenue sans blessure : plus 4."],
    ["Discernement des statuts", "Compagnon abusé tué : moins 45. Bandit ou meneur tué sans qu'il vous vise : moins 25. Innocent blessé : moins 25, tué : moins 45. Tir sur un homme à genoux : moins 30."],
    ["Protection et soin des vies", "Innocent mis à l'abri : plus 6. Premiers soins : plus 12 par blessé soigné (suspect ou innocent). Blessé mort faute de soins : moins 25. Innocent blessé : moins 25, tué : moins 45. Otage blessé : moins 30. Agent à terre : moins 6. Gaz sur un innocent : moins 8."],
    ["Maîtrise procédurale", "Reddition obtenue : plus 3. Suspect entravé : plus 4. Première sommation sur un suspect : plus 2. Porte inspectée au miroir avant ouverture : plus 3. Preuve saisie : plus 4. Tir sans sommation (légitime défense) : moins 8. Agent à terre : moins 15, mort : moins 25. Tir fratricide : moins 20. Binôme ébloui : moins 3."],
    ["Confiance des corps", "Corporations : compagnon tué moins 15, blessé moins 8, arrêté vivant plus 6 (plafond 18). Paroisses : innocent blessé moins 12, tué moins 25, soin plus 4 (plafond 16), otages tous sauvés plus 10. Magistrature : arrestation vivante plus 3 (plafond 15), preuve plus 4, tir injustifié moins 20, tir sans sommation moins 3. Milice : mission réussie plus 8, agent à terre moins 10, tir fratricide moins 8, échec moins 15. Bonus divisés par deux si la mission est déjà réussie."],
    ["Renseignements et crédits", "À 60 de confiance, un corps fournit des indices par pièce ; à 80, les positions exactes de ce qu'il connaît. Les crédits d'équipement valent 6, plus 1 par tranche de 10 points de confiance au dessus de 40 (corps par corps, jusqu'à 4). À 70 de confiance, la Milice prête un milicien et les Paroisses un frère infirmier."]
  ];

  /* Texte d'aide (touche H). */
  VG.AIDE = [
    ["Se déplacer", "Z Q S D ou flèches (souris : orienter et viser)"],
    ["Sommation", "Espace ou F : crier « Garde de la cité, à terre ! »"],
    ["Tir", "Clic gauche (près d'un suspect qui hésite : coup de semonce)"],
    ["Coup au corps", "V"],
    ["Interagir", "E : porte, crochetage, entraver, mettre à l'abri, preuve, premiers soins"],
    ["Gadget", "Clic droit ou G (utiliser), Tab ou molette (changer), R (munitions)"],
    ["Binôme", "1 suivre, 2 tenir cet angle, 3 porte et grenade, 4 entraver et sécuriser"],
    ["Joueur 2 (clavier)", "Flèches, Entrée sommation, virgule tir, point coup, barre oblique interagir, Maj droite gadget, apostrophe suivant"],
    ["Manette", "Stick gauche, stick droit viser, A interagir, B coup, X sommation, Y gadget, gâchette droite tir, croix : ordres"],
    ["Aide", "H ; pause : Échap ou Start"]
  ];

  /* Axes de la justesse. */
  VG.AXES = [
    { id: "f", nom: "Parcimonie de la force", base: 100 },
    { id: "d", nom: "Discernement des statuts", base: 100 },
    { id: "p", nom: "Protection et soin des vies", base: 30 },
    { id: "m", nom: "Maîtrise procédurale", base: 50 }
  ];
})(typeof window !== "undefined" ? window : globalThis);
