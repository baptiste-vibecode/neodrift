// Petits outils DOM pour les écrans (sans framework).

/**
 * Crée un élément : h('button.primary', { onclick }, 'Texte', enfant…)
 * Le sélecteur accepte une balise, des classes (.a.b) et un id (#x).
 */
export function h(selector, props, ...children) {
  const m = selector.match(/^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i);
  const el = document.createElement((m && m[1]) || 'div');
  if (m && m[2]) {
    for (const part of m[2].match(/[.#][\w-]+/g)) {
      if (part[0] === '.') el.classList.add(part.slice(1));
      else el.id = part.slice(1);
    }
  }
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) {
    children.unshift(props);
    props = null;
  }
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'style' && typeof v === 'object') {
        for (const [prop, val] of Object.entries(v)) {
          if (prop.startsWith('--')) el.style.setProperty(prop, val);
          else el.style[prop] = val;
        }
      }
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** Remplace le contenu d'un élément. */
export function setChildren(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

/** Pastille NeoCoin (pièce dessinée en SVG). */
export function coinIcon(size = 16) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('coin-icon');
  svg.innerHTML =
    '<circle cx="10" cy="10" r="8.6" fill="#F5D94A"/><circle cx="10" cy="10" r="6.2" fill="none" stroke="#B8932A" stroke-width="1.4"/>' +
    '<path d="M7.4 13.2V6.8l5.2 6.4V6.8" fill="none" stroke="#8A6A16" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';
  return svg;
}

/** Montant en NeoCoins : pièce + nombre formaté. */
export function coins(amount, { sign = false } = {}) {
  const n = Math.round(amount);
  const txt = (sign && n > 0 ? '+' : '') + n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return h('span.coins', coinIcon(), h('span', txt));
}

/** Barre de statistique sur 10, avec aperçu « après amélioration ». */
export function statBar(label, value, preview = null, max = 10) {
  const pct = (v) => `${Math.max(0, Math.min(1, v / max)) * 100}%`;
  return h(
    'div.stat',
    h('span.stat-label', label),
    h(
      'span.stat-track',
      { role: 'img', 'aria-label': `${label} : ${value} sur ${max}${preview !== null && preview !== value ? `, ${preview} après amélioration` : ''}` },
      preview !== null && preview > value ? h('span.stat-preview', { style: { width: pct(preview) } }) : null,
      h('span.stat-fill', { style: { width: pct(value) } }),
    ),
    h('span.stat-value', preview !== null && preview !== value ? `${fmtStat(value)} → ${fmtStat(preview)}` : fmtStat(value)),
  );
}

function fmtStat(v) {
  return Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', ',');
}

/** Libellé lisible d'une touche / d'un bouton selon l'appareil utilisé. */
export function hintKey(device, keyboard, pad) {
  return device === 'gamepad' ? pad : keyboard;
}
