// Garage : la voiture tourne sur le parvis du garage (vue « showroom »).
// - choix de la voiture parmi celles possédées ;
// - améliorations : barres de stats avant / après au survol, confirmation avant chaque achat ;
// - cosmétiques possédés : peinture, jantes, traces, klaxon, appliqués tout de suite.

import { Screen } from './UIManager.js';
import { h, coins, statBar } from './dom.js';
import { CARS, getCar } from '../config/cars.js';
import { UPGRADES, UPGRADE_MAX_LEVEL } from '../config/upgrades.js';
import { COSMETIC_CATEGORIES } from '../config/cosmetics.js';
import { STAT_LABELS } from '../economy/Garage.js';

const TABS = [
  { id: 'upgrades', label: 'Améliorations' },
  { id: 'paints', label: 'Peinture' },
  { id: 'rims', label: 'Jantes' },
  { id: 'trails', label: 'Traces' },
  { id: 'horns', label: 'Klaxon' },
];

export class GarageScreen extends Screen {
  constructor(ui) {
    super(ui);
    this.view = 'showroom';
    this.tab = 'upgrades';
    this.preview = null; // amélioration survolée
  }

  onShow() {
    this.tab = 'upgrades';
    this.preview = null;
    this.game.enterShowroom();
  }

  onHide() {
    this.game.leaveShowroom();
  }

  build() {
    const g = this.game;
    const carId = g.garage.selected;
    const car = getCar(carId);
    const owned = CARS.filter((c) => g.saves.data.ownedCars.includes(c.id));
    this.statsBox = h('div.garage-stats');
    this._renderStats();
    return h(
      'section.garage',
      h(
        'header.screen-head',
        h('button.btn.back', { type: 'button', onclick: () => this.ui.close() }, 'Retour'),
        h('h1.screen-title', 'Garage'),
        h('span.head-wallet', coins(g.wallet.balance)),
      ),
      h(
        'div.car-switch',
        { role: 'tablist', 'aria-label': 'Voitures possédées' },
        owned.map((c) =>
          h(
            `button.car-tab${c.id === carId ? '.active' : ''}`,
            { type: 'button', role: 'tab', 'aria-selected': String(c.id === carId), 'data-key': `car-${c.id}`, onclick: () => this._selectCar(c.id) },
            c.name,
          ),
        ),
      ),
      h('div.garage-car', h('h2.car-name', car.name), h('p.car-style', car.style), this.statsBox),
      h(
        'div.panel.garage-panel',
        h(
          'div.tabs',
          { role: 'tablist' },
          TABS.map((t) =>
            h(`button.tab${t.id === this.tab ? '.active' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(t.id === this.tab), 'data-key': `tab-${t.id}`, onclick: () => this._tab(t.id) }, t.label),
          ),
        ),
        h('div.panel-body', { 'data-scroll': true }, this.tab === 'upgrades' ? this._upgrades(carId) : this._cosmetics(carId, this.tab)),
      ),
    );
  }

  _renderStats() {
    const g = this.game;
    const carId = g.garage.selected;
    const now = g.garage.stats(carId);
    const after = this.preview ? g.garage.previewStats(carId, this.preview) : null;
    this.statsBox.replaceChildren(...Object.keys(STAT_LABELS).map((k) => statBar(STAT_LABELS[k], now[k], after ? after[k] : null)));
  }

  _upgrades(carId) {
    const g = this.game;
    const levels = g.garage.levels(carId);
    return h(
      'ul.upgrade-list',
      UPGRADES.map((u) => {
        const level = levels[u.id] || 0;
        const price = g.garage.nextPrice(carId, u.id);
        const maxed = price === null;
        const affordable = !maxed && g.wallet.canAfford(price);
        const btn = h(
          'button.upgrade-buy',
          {
            type: 'button',
            'data-key': `up-${u.id}`,
            disabled: maxed,
            'aria-label': maxed ? `${u.name} : niveau maximal` : `Améliorer ${u.name} au niveau ${level + 1} pour ${price} NeoCoins`,
            onclick: () => this._buyUpgrade(carId, u, price),
          },
          maxed ? 'Niveau max' : h('span.buy-price', affordable ? '' : 'Il manque ', coins(affordable ? price : price - g.wallet.balance)),
        );
        const showPreview = () => {
          if (this.preview === u.id || !u.stat || maxed) return;
          this.preview = u.id;
          this._renderStats();
        };
        const hidePreview = () => {
          if (this.preview !== u.id) return;
          this.preview = null;
          this._renderStats();
        };
        btn.addEventListener('focus', showPreview);
        btn.addEventListener('blur', hidePreview);
        const row = h(
          'li.upgrade',
          { onpointerenter: showPreview, onpointerleave: hidePreview },
          h('div.upgrade-info', h('strong', u.name), h('span', u.effect)),
          h(
            'div.pips',
            { 'aria-label': `Niveau ${level} sur ${UPGRADE_MAX_LEVEL}` },
            Array.from({ length: UPGRADE_MAX_LEVEL }, (_, i) => h(`i${i < level ? '.on' : ''}`)),
          ),
          btn,
        );
        if (!affordable && !maxed) row.classList.add('poor');
        return row;
      }),
    );
  }

  _cosmetics(carId, category) {
    const g = this.game;
    const cat = COSMETIC_CATEGORIES[category];
    const equipped = g.garage.look(carId)[cat.slot];
    const ownedIds = g.saves.data.cosmetics.owned[category];
    const items = cat.list.filter((c) => ownedIds.includes(c.id));
    const missing = cat.list.length - items.length;
    return h(
      'div',
      h(
        'div.swatches',
        items.map((item) =>
          h(
            `button.swatch${item.id === equipped ? '.active' : ''}`,
            {
              type: 'button',
              'data-key': `cos-${item.id}`,
              'aria-pressed': String(item.id === equipped),
              onclick: () => this._equip(carId, category, item),
            },
            item.color ? h(`span.swatch-chip.${item.finish || 'gloss'}`, { style: { background: item.color, '--glow': item.glow || 'transparent' } }) : h('span.swatch-chip.horn'),
            h('span.swatch-name', item.name),
          ),
        ),
      ),
      missing > 0
        ? h('p.panel-note', `${missing} autre${missing > 1 ? 's' : ''} à débloquer dans la boutique. `, h('button.link', { type: 'button', onclick: () => this.ui.open('shop', { category }) }, 'Ouvrir la boutique'))
        : null,
    );
  }

  _tab(id) {
    this.tab = id;
    this.preview = null;
    this.ui.refresh(this);
    this.el.querySelector(`[data-key="tab-${id}"]`)?.focus({ preventScroll: true });
  }

  _selectCar(carId) {
    const g = this.game;
    g.setCar(carId);
    g.enterShowroom();
    this.preview = null;
    this.ui.refresh(this);
    this.el.querySelector(`[data-key="car-${carId}"]`)?.focus({ preventScroll: true });
  }

  _equip(carId, category, item) {
    const g = this.game;
    g.garage.equip(carId, category, item.id);
    if (category === 'horns') g.audio.horn(item.id);
    g.applyCar();
    g.enterShowroom();
    this.ui.refresh(this);
  }

  async _buyUpgrade(carId, u, price) {
    const g = this.game;
    if (!g.wallet.canAfford(price)) {
      this.ui.toast(`Il te manque ${price - g.wallet.balance} NeoCoins pour cette amélioration.`, { kind: 'warn' });
      return;
    }
    const level = g.garage.levels(carId)[u.id] + 1;
    this.preview = u.stat ? u.id : null;
    this._renderStats();
    const ok = await this.ui.confirm({
      title: `${u.name} niveau ${level}`,
      text: `${u.effect}. Cette amélioration coûte ${price} NeoCoins et s’applique à ta ${getCar(carId).name}.`,
      confirmLabel: `Acheter pour ${price}`,
      extra: u.stat ? h('div.dialog-stats', this.statsBox.cloneNode(true)) : null,
    });
    if (!ok) return;
    const res = g.garage.buyUpgrade(carId, u.id);
    if (!res.ok) {
      this.ui.toast(res.reason, { kind: 'warn' });
      return;
    }
    g.audio.play('ui-buy');
    g.applyCar();
    g.enterShowroom();
    this.preview = null;
    this.ui.refresh(this);
    this.ui.toast(`${u.name} niveau ${level} installé`);
  }
}
