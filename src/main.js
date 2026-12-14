// Point d'entrée de NeoDrift : polices, styles, puis démarrage du jeu.
// DA arcade : Lilita One (titres, chiffres), Nunito (texte). Barlow Condensed reste pour les
// enseignes des magasins dans la map.
import '@fontsource/lilita-one/400.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/800.css';
import '@fontsource/nunito/900.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import './ui/styles.css';
import { Game } from './core/Game.js';

const boot = document.getElementById('boot');
const fill = document.getElementById('boot-fill');
const step = document.getElementById('boot-step');

/** Met à jour la barre de l'écran de chargement. */
function setProgress(value, label) {
  if (fill) fill.style.width = `${Math.round(value * 100)}%`;
  if (step && label) step.textContent = label;
}

async function start() {
  const game = new Game({
    container: document.getElementById('app'),
    uiRoot: document.getElementById('ui'),
    onProgress: setProgress,
  });
  try {
    await game.init();
  } catch (err) {
    console.error(err);
    setProgress(1, `Le jeu n'a pas pu démarrer : ${err.message}. Recharge la page ou essaie un autre navigateur.`);
    return;
  }
  performance.mark('neodrift-ready');
  if (import.meta.env.DEV) console.info(`NeoDrift prêt en ${Math.round(performance.now())} ms`);
  game.showStart();
  boot?.classList.add('done');
  setTimeout(() => boot?.remove(), 700);
  // Accès de test en développement uniquement (Game Forge · threejs-qa-release)
  if (import.meta.env.DEV) window.__NEODRIFT__ = game;
}

start();
