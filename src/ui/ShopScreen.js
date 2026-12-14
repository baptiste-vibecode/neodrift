// Boutique : voitures et cosmétiques. Un objet survolé est essayé sur la voiture (peinture, jantes),
// un klaxon est joué ; chaque achat demande une confirmation.

import { Screen } from './UIManager.js';
import { h, coins, statBar } from './dom.js';
import { CARS, getCar } from '../config/cars.js';
import { COSMETIC_CATEGORIES } from '../config/cosmetics.js';
import { STAT_LABELS } from '../economy/Garage.js';

const TABS = [
  { id: 'cars', label: 'Voitures' },
  { id: 'paints', label: 'Peintures' },
  { id: 'rims', label: 'Jantes' },
  { id: 'trails', label: 'Traces' },
  { id: 'horns', label: 'Klaxons' },
];

export class ShopScreen extends Screen {
  constructor(ui) {
    super(ui);
    this.view = 'showroom';
    this.tab = 'cars';
  }

  onShow(params) {
    this.tab = params.category || 'cars';
    this.trying = null;
    this.game.enterShowroom();
  }

  onHide() {
    this._stopTrying();
    this.game.leaveShowroom();
  }

  build() {
    const g = this.game;
    return h(
      'section.shop',
      h('header.screen-head', h('button.btn.back', { type: 'button', onclick: () => this.ui.close() }, 'Retour'), h('h1.screen-title', 'Boutique'), h('span.head-wallet', coins(g.wallet.balance))),
      h(
        'div.panel.shop-panel',
        h(
          'div.tabs',
          { role: 'tablist' },
          TABS.map((t) => h(`button.tab${t.id === this.tab ? '.active' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(t.id === this.tab), 'data-key': `tab-${t.id}`, onclick: () => this._tab(t.id) }, t.label)),
        ),
        h('div.panel-body', { 'data-scroll': true }, this.tab === 'cars' ? this._cars() : this._cosmetics(this.tab)),
      ),
    );
  }

  _cars() {
    const g = this.game;
    return h(
      'ul.shop-list.cars',
      CARS.map((car) => {
        const owned = g.shop.ownsCar(car.id);
        const affordable = g.wallet.canAfford(car.price);
        return h(
          `li.shop-car${owned ? '.owned' : ''}`,
          h('div.shop-car-head', h('strong', car.name), h('span', car.style)),
          h('div.shop-car-stats', Object.keys(STAT_LABELS).map((k) => statBar(STAT_LABELS[k], car.stats[k]))),
          owned
            ? h('span.owned-tag', g.garage.selected === car.id ? 'Au volant' : 'Possédée')
            : h(
                `button.buy${affordable ? '' : '.poor'}`,
                { type: 'button', 'data-key': `car-${car.id}`, onclick: () => this._buyCar(car) },
                affordable ? 'Acheter ' : 'Il manque ',
                coins(affordable ? car.price : car.price - g.wallet.balance),
              ),
        );
      }),
    );
  }

  _cosmetics(category) {
    const g = this.game;
    const cat = COSMETIC_CATEGORIES[category];
    return h(
      'ul.shop-list.cosmetics',
      cat.list.map((item) => {
        const owned = g.shop.ownsCosmetic(category, item.id);
        const affordable = g.wallet.canAfford(item.price);
        const finishLabel = { matte: 'Finition mate', chrome: 'Finition chrome', neon: 'Finition néon' }[item.finish];
        const btn = owned
          ? h('span.owned-tag', 'Possédé')
          : h(
              `button.buy${affordable ? '' : '.poor'}`,
              { type: 'button', 'data-key': `cos-${item.id}`, onclick: () => this._buyCosmetic(category, item) },
              affordable ? 'Acheter ' : 'Il manque ',
              coins(affordable ? item.price : item.price - g.wallet.balance),
            );
        const li = h(
          'li.shop-item',
          { tabindex: owned ? '-1' : null },
          item.color ? h(`span.swatch-chip.${item.finish || 'gloss'}`, { style: { background: item.color, '--glow': item.glow || 'transparent' } }) : h('span.swatch-chip.horn'),
          h('div.shop-item-info', h('strong', item.name), finishLabel ? h('span', finishLabel) : null),
          category === 'horns' ? h('button.btn.small.ghost', { type: 'button', onclick: () => g.audio.horn(item.id) }, 'Écouter') : null,
          btn,
        );
        // essayage sur la voiture au survol ou au focus
        const tryOn = () => this._tryOn(category, item);
        li.addEventListener('pointerenter', tryOn);
        li.addEventListener('focusin', tryOn);
        return li;
      }),
    );
  }

  _tryOn(category, item) {
    if (category !== 'paints' && category !== 'rims') return;
    const g = this.game;
    const slot = COSMETIC_CATEGORIES[category].slot;
    if (this.trying && this.trying.id === item.id) return;
    this.trying = item;
    const look = { ...g.garage.look(g.garage.selected), [slot]: item.id };
    g.carView.rebuild(getCar(g.garage.selected), look);
  }

  _stopTrying() {
    if (!this.trying) return;
    this.trying = null;
    const g = this.game;
    g.carView.rebuild(getCar(g.garage.selected), g.garage.look(g.garage.selected));
  }

  _tab(id) {
    this._stopTrying();
    this.tab = id;
    this.ui.refresh(this);
    this.el.querySelector(`[data-key="tab-${id}"]`)?.focus({ preventScroll: true });
  }

  async _buyCar(car) {
    const g = this.game;
    if (!g.wallet.canAfford(car.price)) {
      this.ui.toast(`Il te manque ${car.price - g.wallet.balance} NeoCoins pour la ${car.name}.`, { kind: 'warn' });
      return;
    }
    const ok = await this.ui.confirm({
      title: `Acheter la ${car.name}`,
      text: `${car.style}. Elle coûte ${car.price} NeoCoins. Il te restera ${g.wallet.balance - car.price} NeoCoins.`,
      confirmLabel: `Acheter pour ${car.price}`,
    });
    if (!ok) return;
    const res = g.shop.buyCar(car.id);
    if (!res.ok) return this.ui.toast(res.reason, { kind: 'warn' });
    g.audio.play('ui-buy');
    const drive = await this.ui.confirm({ title: `${car.name} achetée`, text: 'Elle t’attend au garage. Tu la prends maintenant ?', confirmLabel: 'Prendre le volant', cancelLabel: 'Plus tard' });
    if (drive) {
      g.setCar(car.id);
      g.enterShowroom();
    }
    this.ui.refresh(this);
  }

  async _buyCosmetic(category, item) {
    const g = this.game;
    if (!g.wallet.canAfford(item.price)) {
      this.ui.toast(`Il te manque ${item.price - g.wallet.balance} NeoCoins pour ${item.name}.`, { kind: 'warn' });
      return;
    }
    const cat = COSMETIC_CATEGORIES[category];
    const ok = await this.ui.confirm({
      title: `Acheter ${item.name}`,
      text: `${cat.label} : ${item.name}, ${item.price} NeoCoins. Achat valable pour toutes tes voitures.`,
      confirmLabel: `Acheter pour ${item.price}`,
    });
    if (!ok) return;
    const res = g.shop.buyCosmetic(category, item.id);
    if (!res.ok) return this.ui.toast(res.reason, { kind: 'warn' });
    g.audio.play('ui-buy');
    // on l'équipe tout de suite sur la voiture actuelle
    g.garage.equip(g.garage.selected, category, item.id);
    this.trying = null;
    g.applyCar();
    g.enterShowroom();
    this.ui.toast(`${item.name} équipé sur ta ${getCar(g.garage.selected).name}`);
    this.ui.refresh(this);
  }
}
