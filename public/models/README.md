# Modèles 3D de NeoDrift

NeoDrift n'utilise **aucun fichier de modèle externe** : toutes les voitures, maisons, arbres,
rochers, la station-service, le garage et les pièces sont construits en code (low-poly,
ombrage plat), ce qui garde le jeu sous quelques mégaoctets et sans licence à respecter.

- Voitures : `src/vehicle/Car.js` (silhouettes extrudées depuis un profil latéral propre à chaque modèle)
- Relief et lac : `src/world/Terrain.js`
- Routes, ponts et glissières : `src/world/Roads.js`
- Décor (arbres, rochers, village, station, garage, cônes) : `src/world/Props.js`
- Ciel et montagnes lointaines : `src/world/Sky.js`

Ce dossier reste disponible pour ajouter des modèles glTF (`.glb`) libres de droits si l'on
souhaite enrichir le jeu : ils seraient servis tels quels à l'adresse `models/<fichier>.glb`.
