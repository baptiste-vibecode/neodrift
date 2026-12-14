# NeoDrift

Jeu de voiture en 3D low-poly qui se joue dans le navigateur, seul, au clavier, à la manette ou au doigt.
On roule librement sur une carte de 2 × 2 km (village, col de montagne, lac, plaine de sable, boucle rapide),
on enchaîne les drifts, on ramasse des NeoCoins et on court contre la montre sur deux épreuves
dont les meilleurs temps partent dans un classement en ligne.

- **Sprint du Col** : point à point, du village au sommet du col (environ 1:30 à 2:00 pour un premier essai).
- **Circuit du Lac** : 3 tours autour du lac (environ 2:30 à 3:00).

On peut aussi jouer **à plusieurs** (jusqu'à 4) dans un salon privé : voir [Multijoueur](#multijoueur).

Tout est gratuit : aucun service payant, aucune clé d'API, aucun asset payant. Les modèles 3D, les textures,
les sons et la musique sont fabriqués par le code ; les polices Barlow (licence SIL OFL) sont livrées avec le jeu.

## Commandes

| Action | Clavier | Manette | Tactile |
| --- | --- | --- | --- |
| Accélérer | Z, W ou ↑ | Gâchette droite | Pédale Gaz (ou accélération auto) |
| Freiner, marche arrière | S ou ↓ | Gâchette gauche | Pédale Frein |
| Tourner | Q, A, D ou ← → | Stick gauche | Joystick (pouce n'importe où à gauche), flèches ou inclinaison |
| Frein à main (drift) | Espace | A / Croix | Bouton Drift |
| Nitro (maintenir) | Maj ou N | RB / LB (R1 / L1) | Bouton Nitro |
| Replacer la voiture | R | Y / Triangle | Bouton ↺ |
| Changer de caméra | C | B / Rond | Bouton caméra |
| Klaxon | H | X / Carré | — |
| Pause | Échap ou P | Start | Bouton pause |
| Carte complète | M | Select / Share | Bouton carte |
| En l'air : salto avant / arrière | Z / S | Gâchettes | Pédales |
| En l'air : rotation à plat | Q / D | Stick gauche | Stick |
| En l'air : tonneau | Espace + Q / D | A + stick | Frein à main + stick |

En l'air, une touche déjà enfoncée au décollage (l'accélérateur sur la rampe) ne compte qu'après
avoir été relâchée : on ne part pas en salto par accident.

Le nitro pousse la voiture et relève sa vitesse de pointe de 22 % (68 m/s au plus) tant que la
touche est tenue. Une jauge pleine dure 3,5 s ; elle se recharge doucement en roulant, plus vite
en drift et en l'air, et d'un coup après une cascade réussie (`nitro*` dans `TUNING` de
`src/vehicle/CarPhysics.js`).

Dans les menus : flèches, stick ou croix directionnelle pour se déplacer, Entrée ou A pour valider,
Échap ou B pour revenir.

## Installation

Il faut [Node.js](https://nodejs.org) 20.19 ou plus récent (npm est fourni avec).

```bash
npm install
```

## Lancer le jeu en local

```bash
npm run dev
```

Ouvrir l'adresse affichée (par défaut http://localhost:5173). Le jeu fonctionne entièrement sans serveur :
si le classement n'est pas lancé, les temps sont gardés dans le navigateur et envoyés plus tard.

Pour tester la version finale (fichiers optimisés) :

```bash
npm run build
npm run preview
```

## Classement en local (base D1)

Le classement est une fonction Cloudflare Pages (`functions/api/scores.js`) reliée à une base D1
(SQLite). Wrangler (installé avec le projet) les fait tourner sur votre machine, sans compte Cloudflare.

Dans un premier terminal, une seule fois puis après chaque changement de la base :

```bash
npm run build
npm run db:local      # crée les tables de migrations/0001_scores.sql dans .wrangler/
```

Puis lancer le serveur du classement (port 8788) :

```bash
npm run api
```

Dans un second terminal, `npm run dev` : le serveur de développement redirige `/api` vers le port 8788.
On peut aussi jouer directement sur http://localhost:8788 (version construite + classement).

Pour vérifier le serveur, avec `npm run api` lancé :

```bash
npm run test:api
```

### Ce que vérifie le serveur

- Pseudo de 3 à 16 caractères (lettres, chiffres, espace, `_ . -`), filtré contre les insultes, et unique :
  « Neo Drift » et « neodrift » sont le même pseudo. Il est choisi au premier lancement et modifiable dans Options.
- Un seul temps par pilote et par course : le meilleur. Un temps moins bon ne remplace rien.
- Temps minimal par course (`minTimeMs` dans `src/config/races.js`).
- Temps de passage cohérents : chaque tronçon entre deux portes doit être possible à la vitesse maximale
  du jeu, sur le vrai tracé recalculé par le serveur.
- Un envoi toutes les 30 secondes par adresse IP. L'adresse n'est jamais enregistrée : seule une empreinte
  SHA-256 salée est gardée, effacée au bout d'un jour.

Le jeu affiche le Top 50 de chaque course et, si vous n'y êtes pas, votre propre ligne avec votre rang.
Sans connexion, le meilleur temps de chaque course attend dans la sauvegarde et part dès que le réseau revient.

## Déploiement sur Cloudflare (offre gratuite)

Il faut un compte Cloudflare gratuit. Toutes les commandes passent par Wrangler, déjà installé.

1. Se connecter :

   ```bash
   npx wrangler login
   ```

2. Créer la base du classement :

   ```bash
   npx wrangler d1 create neodrift-scores
   ```

   Recopier l'identifiant affiché (`database_id`) dans `wrangler.toml`, à la place de
   `00000000-0000-0000-0000-000000000000`.

3. Créer les tables dans la base en ligne :

   ```bash
   npm run db:remote
   ```

4. Construire et publier le site avec ses fonctions :

   ```bash
   npm run build
   npx wrangler pages deploy dist
   ```

   Au premier déploiement, Wrangler propose de créer le projet Pages « neodrift ». Le site est ensuite en ligne
   sur `https://neodrift.pages.dev` (ou un nom proche si celui-ci est pris).

5. Facultatif mais conseillé : choisir un sel secret pour les empreintes d'adresse IP.

   ```bash
   npx wrangler pages secret put IP_SALT
   ```

   Taper une phrase longue et aléatoire. Sans ce secret, un sel par défaut est utilisé.

**Déployer depuis GitHub** : dans le tableau de bord Cloudflare, *Workers & Pages* → *Créer* → *Pages* →
*Se connecter à Git*, choisir le dépôt, commande de build `npm run build`, dossier de sortie `dist`.
Cloudflare lit `wrangler.toml` et relie la base D1 ; chaque `git push` republie le jeu.
Penser à lancer `npm run db:remote` à chaque nouvelle migration.

L'offre gratuite de Cloudflare (Pages, Functions et D1) suffit largement pour ce jeu.

## Multijoueur

Menu **Multijoueur** : *Créer un salon* donne un code de 4 caractères (par exemple `K4RN`) et un lien
à partager (`…/?salon=K4RN`). Les autres choisissent *Rejoindre* et tapent le code, ou ouvrent le lien.

- jusqu'à 4 joueurs par salon ; chacun voit les autres rouler sur la map, avec leur pseudo au-dessus
  de la voiture et un point bleu sur la mini-carte ;
- l'hôte (le premier arrivé) lance le Sprint du Col ou le Circuit du Lac : tout le salon est placé sur la grille
  et part en même temps, avec la place en direct dans le HUD et le classement du salon à l'arrivée ;
- les temps comptent aussi pour le classement en ligne et rapportent des NeoCoins, comme en solo ;
- pas de collisions entre joueurs : les voitures se traversent ;
- si l'hôte quitte le salon, le joueur suivant devient l'hôte ; le salon disparaît quand tout le monde est parti.

Le serveur des salons est un petit Worker Cloudflare séparé (`multiplayer/`, nom `neodrift-multi`), avec un
Durable Object par salon. Il relaie les positions (10 par seconde en roulant) sans rien simuler.
Le site y accède par `/api/multi/room/<CODE>` (`functions/api/multi/[[path]].js`, liaison `ROOMS` dans `wrangler.toml`).

**Gratuit** : sur l'offre gratuite de Cloudflare, rien n'est jamais facturé. Si les limites du jour sont
atteintes (largement plusieurs heures de jeu à 4), les salons refusent les connexions jusqu'à minuit (heure UTC).

**En local**, dans un terminal à part :

```bash
npm run multi        # serveur des salons sur le port 8790
npm run test:multi   # 17 tests du serveur (avec npm run multi lancé)
```

Avec `npm run dev`, le jeu passe automatiquement par ce serveur local. Pour essayer à deux sur un seul ordinateur,
ouvrir deux fenêtres côte à côte (un onglet caché est mis en pause par le navigateur).

**Mettre à jour le serveur des salons en ligne** (seulement si `multiplayer/` change) :

```bash
npx wrangler deploy -c multiplayer/wrangler.toml
```

## Sauvegarde

La progression (NeoCoins, voitures, améliorations, apparences, records, fantômes, options) est enregistrée
dans le navigateur (`localStorage`), avec une copie de secours en cas de sauvegarde abîmée.

Pour changer d'appareil : **Options** → **Exporter** copie un code de sauvegarde (`ND1-…`) ; sur l'autre
appareil, **Options** → **Importer** et coller le code. Le code est compressé et vérifié avant d'être chargé.

## NeoCoins

| Gain | NeoCoins |
| --- | --- |
| Course terminée | 50 |
| Première médaille bronze / argent / or | 50 / 100 / 200 |
| Nouveau record personnel | 75 |
| Drift | 1 par tranche de 1 000 points, 150 par heure de jeu au plus |
| NeoCoin caché (30 sur la carte) | 25, plus 500 pour les avoir tous |
| Défi du jour | 100 |
| Cascade (saut d'au moins 0,9 s, atterri sur les roues) | selon le temps en l'air, la distance et les figures, 120 au plus |
| Classement : Top 50 / 10 / 3 / 1er (une fois par palier et par course) | 25 / 75 / 150 / 300 |

On les dépense dans la **Boutique** (voitures : Vandal 1 500, Titan 2 500, Kaze 4 000, Nova GT 10 000 ;
peintures, jantes, traînées, klaxons) et au **Garage** (moteur, transmission, pneus, suspension, poids).
Tous les montants se règlent dans `src/config/`.

## Sur téléphone

- **Appli sur l'écran d'accueil** : bouton « Installer l'appli » sur l'accueil (Android : installation
  directe ; iPhone : Safari, bouton Partager, « Sur l'écran d'accueil »). Le jeu s'ouvre alors en
  plein écran, en paysage, et se lance même avec un mauvais réseau (`public/manifest.webmanifest`,
  `public/sw.js`, `src/core/AppShell.js`). Dans le navigateur, le plein écran et le paysage sont
  demandés dès qu'on prend le volant (désactivable dans les options).
- **Commandes** (`src/ui/TouchControls.js`) : joystick flottant qui apparaît sous le pouce, ou
  deux flèches, ou l'inclinaison du téléphone ; pédales Gaz, Frein, Drift et Nitro (avec sa jauge
  autour du bouton) entre lesquelles on peut glisser le pouce ; plusieurs doigts à la fois ;
  vibrations à l'appui et aux chocs (Android). Options : direction, accélération automatique,
  taille des boutons, vibrations, plein écran.
- **Fluidité** : qualité basse par défaut, résolution dynamique (le rendu descend jusqu'à 60 % de
  la résolution quand les images ralentissent, puis remonte), moins de voitures et de piétons.

## Réglages et qualité graphique

Au premier lancement, le jeu choisit la qualité (basse, moyenne, haute) selon l'appareil. S'il descend
longtemps sous 42 images par seconde, il passe à la qualité inférieure et le signale. On peut choisir
la qualité à la main dans **Options**. En développement, un compteur d'images par seconde s'affiche en bas.

Tous les réglages de conduite, de caméra, d'économie et de qualité sont dans `src/config/`
(`cars.js`, `upgrades.js`, `races.js`, `rewards.js`, `cosmetics.js`, `settings.js`).

## Voitures 3D (Blender)

Les neuf voitures sont inspirées de vraies voitures (coupé sport allemand, berline de rallye,
muscle car, supercar…) mais avec des noms et des designs originaux, sans marque ni logo.
Plus une voiture est chère, plus elle est rapide et détaillée :

| Voiture | Style | Prix |
|---|---|---|
| Pulse | Petite sportive à hayon | offerte |
| Vandal | Muscle car américaine | 1 500 |
| Titan | 4×4 baroudeur | 2 500 |
| Kaze | Coupé japonais à phares escamotables | 4 000 |
| Raiden | Berline de rallye préparée | 6 000 |
| Falke | Coupé sport allemand | 8 000 |
| Nova GT | Supercar à moteur central | 11 000 |
| Ronin | Grand coupé japonais | 15 000 |
| Furia | Hypercar | 25 000 |

Les carrosseries sont modélisées dans Blender par script, puis exportées en GLB dans
`public/models/cars/` :

- `tools/blender/carkit.py` : la boîte à outils (caisse lissée par sections, passages de roue,
  ailerons, détails projetés sur la carrosserie : phares, calandres, vitres, prises d'air…) ;
- `tools/blender/cars_specs.py` et `tools/blender/cars_more.py` : la forme et les détails de chaque voiture ;
- `tools/blender/build_cars.py` : construit, allège et exporte.

```
blender --background --python tools/blender/build_cars.py -- --out public/models/cars
```

Ajoute `--only falke,furia` pour ne reconstruire que certaines voitures, et `--render dossier` pour
obtenir des images de contrôle (avant, arrière, profil, face). Chaque voiture fait environ 15 000 triangles.
Le jeu applique ses propres matériaux (peinture choisie, feux animés) et construit les roues
(pneu, jante selon le cosmétique, disque et étrier de frein) ; si un fichier manque, la voiture
construite dans le code prend le relais.
Les réglages du post-traitement (bloom, étalonnage, vignette) sont dans `RENDER` et ceux de
l'habillage des routes dans `ROAD_DRESSING` (`src/config/settings.js`).

## Décor de la map (Blender)

Tous les bâtiments et objets du décor (61 modèles : maisons, commerces, mairie, église, fontaine,
fermes, silos, chalets, maisons du lac, pontons, phare, entrepôts, conteneurs, éoliennes, pylônes,
lampadaires, bancs, clôtures, arbres, rochers…) sont modélisés dans Blender par
`tools/blender/build_world.py` et exportés dans `public/models/world/kit.glb`.
Pour les régénérer, depuis Blender (scène dédiée, la scène ouverte n'est pas touchée) :

```
blender --background --python tools/blender/build_world.py -- --out public/models/world
```

Chaque matériau porte un « rôle » (`wall`, `roof`, `glass`, `glow`…) que le jeu recolore
(façades, toits, fenêtres allumées). L'emprise et les obstacles physiques de chaque modèle sont dans
`src/world/kitSpecs.js`, leur placement dans `src/world/propLayout.js` (village, fermes et champs,
lac, zone industrielle, éoliennes, hameaux le long des routes). `npm run check:map` vérifie que rien
ne bloque une route ni un NeoCoin.

Les petits objets (lampadaires, clôtures, barrières, poubelles, bancs, panneaux, pneus, tonneaux,
bottes de foin, jeunes arbres…) sont cassables : touchés doucement, ils restent des obstacles ;
percutés assez vite, ils sont arrachés et tombent avec la physique, puis réapparaissent hors de vue
(`src/world/Breakables.js`, masses et vitesses dans `BREAKABLE` de `kitSpecs.js`).

### Tremplins et cascades

Cinq tremplins (triangles jaunes sur la carte) : quatre petits (plaine de sable, ferme, zone
industrielle) et le **Saut du lac**, une rampe de 11,6 m sur la rive sud précédée d'une plaque
d'accélération, qui envoie la voiture à environ 260 m, de l'autre côté de l'eau. Emplacements et
profils dans `src/world/rampData.js` ; les couloirs d'élan et de réception sont gardés libres
d'arbres et de rochers, et une dalle en pente douce gomme la marche des routes traversées
(`src/world/Ramps.js`). En vol, les saltos, rotations et tonneaux sont comptés à l'atterrissage et
rapportent des NeoCoins (`src/vehicle/Stunts.js`).

## Vérifications

| Commande | Ce qu'elle vérifie |
| --- | --- |
| `npm run build` | Le jeu se construit sans erreur. |
| `npm run check:map` | Routes, pentes, portes de course et emplacements des NeoCoins de la carte. |
| `npm run bot` | Un pilote automatique termine les deux courses avec chaque voiture, sans tricher. |
| `node scripts/drive-test.mjs` | Accélération, vitesse maximale, freinage, virage et drift de chaque voiture. |
| `npm run test:economy` | Gains, plafonds, boutique, garage, sauvegarde de secours, migration, code d'export. |
| `npm run test:api` | Le serveur du classement (à lancer avec `npm run api`). |
| `npm run test:multi` | Le serveur des salons multijoueur (à lancer avec `npm run multi`). |

Mesures sur la version construite : environ 6 Mo au total (1,9 Mo transférés grâce à la compression),
jeu prêt en moins d'une seconde en local, entre 80 et 180 appels de dessin par image selon la zone et la qualité.

### Circulation, piétons et police

En balade libre (et en multijoueur), la ville vit : des voitures conduites par une IA roulent sur
la voie de droite, tournent aux carrefours, ralentissent dans les virages, gardent leurs distances
et freinent derrière toi. Des piétons marchent sur les trottoirs du village et de la zone
industrielle ; ils s'écartent d'un bond quand tu fonces sur eux (pas toujours à temps).

Renverser un piéton, emboutir une voiture sous les yeux de la police ou percuter une voiture de
police te donne des **étoiles** (jusqu'à 5, sous les NeoCoins). Chaque étoile fait venir une
voiture de police de plus, plus agressive (gyrophares, sirène, nitro). Pour t'en sortir, sors de
leur champ de vision : les étoiles clignotent pendant qu'ils te cherchent, puis la poursuite
s'arrête. Si tu t'arrêtes à côté d'un policier, tu es arrêté et payes une amende (75 NeoCoins par
étoile). Pendant les courses chronométrées, circulation, piétons et police sont
retirés pour que les temps restent comparables. Code : `src/ai/` (`Traffic.js`, `Police.js`,
`Pedestrians.js`, `RoadNet.js` pour le réseau de routes).

## Organisation du code

```
index.html               écran de chargement
src/main.js              démarrage
src/config/              tous les réglages (voitures, courses, gains, qualité, caméra…)
src/core/                boucle de jeu, rendu, entrées, son, caméra, qualité automatique
src/world/               relief, routes, décor, ciel, NeoCoins cachés
src/vehicle/             modèles des voitures, physique (Rapier), drift, effets
src/race/                courses, portes, fantôme
src/ai/                  circulation, piétons, police et niveau de recherche
src/economy/             porte-monnaie, gains, boutique, garage
src/save/                sauvegarde locale et code d'export
src/net/                 classement en ligne, règles de pseudo, multijoueur (salons, voitures des autres)
src/ui/                  menus, HUD, mini-carte, commandes tactiles, styles
functions/api/scores.js  serveur du classement (Cloudflare Pages Functions)
functions/api/multi/     accès aux salons multijoueur
multiplayer/             serveur des salons (Worker et Durable Object « Room »)
migrations/              tables de la base D1
scripts/                 tests, pilote automatique, génération des sons
public/                  sons et icône
```

## Technologies

[Three.js](https://threejs.org) pour la 3D, [Rapier](https://rapier.rs) pour la physique, [Vite](https://vite.dev)
pour le développement et la construction, Cloudflare Pages Functions et D1 pour le classement, Durable Objects (WebSocket) pour le multijoueur.
