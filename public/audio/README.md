# Sons de NeoDrift

Tous les fichiers de ce dossier sont **synthétisés par le script `scripts/generate-audio.mjs`**
(aucun enregistrement ni banque de sons extérieure). Ils sont placés sous licence
**CC0 1.0** (domaine public) : libres d'utilisation, de modification et de redistribution.

Pour les régénérer :

```bash
npm run audio
```

| Fichier | Usage |
| --- | --- |
| `coin.wav` | NeoCoin caché ramassé |
| `checkpoint.wav` | point de passage franchi |
| `countdown.wav` | 3, 2, 1 du départ |
| `go.wav` | départ |
| `crash.wav` | choc contre un obstacle |
| `ui-click.wav` | navigation dans les menus |
| `ui-buy.wav` | achat confirmé |
| `medal.wav` | médaille obtenue |
| `finish.wav` | ligne d'arrivée |
| `horn-*.wav` | les 4 klaxons de la boutique |

Le moteur, le crissement des pneus, le vent et la musique synthwave ne sont pas des fichiers :
ils sont générés en direct par la Web Audio API (`src/core/Audio.js`), ce qui garde le jeu
léger et permet au son du moteur de suivre exactement le régime.
