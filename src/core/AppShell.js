// Appli sur l'écran d'accueil (PWA) : service worker (lancement même sans bon réseau),
// bouton « Installer », plein écran et orientation paysage sur téléphone.

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export class AppShell {
  constructor() {
    this.deferred = null; // invitation d'installation d'Android / Chrome
    this.listeners = new Set();
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault(); // on la garde pour notre propre bouton
      this.deferred = e;
      this._changed();
    });
    window.addEventListener('appinstalled', () => {
      this.deferred = null;
      this.justInstalled = true;
      this._changed();
    });
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      const register = () => navigator.serviceWorker.register('./sw.js').catch(() => {});
      if (document.readyState === 'complete') register();
      else window.addEventListener('load', register, { once: true });
    }
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  _changed() {
    for (const fn of this.listeners) fn();
  }

  /** Lancé depuis l'icône de l'écran d'accueil ? */
  get standalone() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      navigator.standalone === true
    );
  }

  get ios() {
    return isIOS();
  }

  /** Le bouton « Installer » a-t-il un sens ici ? */
  canOffer(isTouch) {
    if (this.standalone || this.justInstalled) return false;
    return !!this.deferred || isTouch;
  }

  /** Installe directement si le navigateur le permet ; sinon renvoie false (afficher la marche à suivre). */
  async install() {
    if (!this.deferred) return false;
    const e = this.deferred;
    this.deferred = null;
    e.prompt();
    try {
      await e.userChoice;
    } catch {
      /* fenêtre fermée */
    }
    this._changed();
    return true;
  }

  /** Marche à suivre quand le navigateur n'a pas de bouton d'installation direct. */
  instructions() {
    if (this.ios) {
      return [
        'Ouvre NeoDrift dans Safari.',
        'Appuie sur le bouton Partager (le carré avec une flèche vers le haut).',
        'Choisis « Sur l’écran d’accueil », puis « Ajouter ».',
      ];
    }
    return [
      'Ouvre le menu du navigateur (les trois points ⋮ en haut à droite).',
      'Choisis « Installer l’application » ou « Ajouter à l’écran d’accueil ».',
      'Lance NeoDrift depuis sa nouvelle icône : il s’ouvre en plein écran.',
    ];
  }

  /** Plein écran + paysage (Android ; l'iPhone ne le permet que depuis l'écran d'accueil). */
  async enterGameMode() {
    if (this.standalone) {
      screen.orientation?.lock?.('landscape').catch(() => {});
      return;
    }
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      try {
        await el.requestFullscreen({ navigationUI: 'hide' });
      } catch {
        return;
      }
    }
    screen.orientation?.lock?.('landscape').catch(() => {});
  }
}
