// Code secret du créateur : taper le code au clavier (n'importe où dans le jeu, hors champ de texte)
// remplit le porte-monnaie au maximum. Seule l'empreinte SHA-256 du code est dans les sources.

const CODE_LENGTH = 10;
const CODE_HASH = '74030bd34421ef71832f68ccdc344376a01615da7c18a5f500c1d240e5bf9c14';

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function installCheats(game) {
  if (!globalThis.crypto?.subtle) return;
  let typed = '';
  window.addEventListener('keydown', async (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    // lettre réellement tapée (marche en AZERTY comme en QWERTY), majuscule ou minuscule
    const letter = (e.key || '').toUpperCase();
    if (!/^[A-Z]$/.test(letter)) return;
    typed = (typed + letter).slice(-CODE_LENGTH);
    if (typed.length < CODE_LENGTH) return;
    if ((await sha256(typed)) !== CODE_HASH) return;
    typed = '';
    const n = game.wallet.add(9_999_999 - game.wallet.balance, 'Code secret');
    if (game.ui.top) game.ui.refresh(); // solde affiché (accueil, garage, boutique)
    game.ui.toast('Code secret activé', { amount: n, kind: 'coin' });
  });
}
