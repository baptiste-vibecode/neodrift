// Choix de la course, puis de la voiture, puis départ arrêté avec compte à rebours.

import { Screen } from './UIManager.js';
import { h, statBar } from './dom.js';
import { RACES, MEDAL_LABELS } from '../config/races.js';
import { CARS } from '../config/cars.js';
import { STAT_LABELS } from '../economy/Garage.js';
import { formatTime } from '../utils/math.js';

export class RaceSelectScreen extends Screen {
  constructor(ui) {
    super(ui);
    this.view = 'home';
    this.step = 'race';
    this.trackId = null;
  }

  onShow() {
    this.step = 'race';
    this.trackId = null;
  }

  build() {
    return this.step === 'race' ? this._buildRaces() : this._buildCars();
  }

  _buildRaces() {
    const g = this.game;
    const cards = Object.values(RACES).map((race) => {
      const rec = g.saves.data.records[race.id];
      const medal = rec?.medal;
      return h(
        'button.race-card',
        { type: 'button', 'data-key': race.id, 'data-world': race.world ? race.id : null, onclick: () => this._pickRace(race.id) },
        race.world ? h('span.race-card-world', `Monde ${race.world.toLowerCase()}`) : null,
        h('span.race-card-name', race.name),
        h('span.race-card-kind', race.kind),
        h(
          'span.race-card-times',
          h('span', h('small', 'Ton record'), h('strong', rec ? formatTime(rec.timeMs) : 'Aucun')),
          h('span', h('small', 'Or'), h('strong.gold', formatTime(race.medals.gold))),
          h('span', h('small', 'Argent'), h('strong', formatTime(race.medals.silver))),
          h('span', h('small', 'Bronze'), h('strong', formatTime(race.medals.bronze))),
        ),
        medal ? h(`span.medal-badge.${medal}`, `Médaille ${MEDAL_LABELS[medal].toLowerCase()}`) : null,
      );
    });
    return h(
      'section.races',
      h('header.screen-head', h('button.btn.back', { type: 'button', onclick: () => this.ui.close(), 'aria-label': 'Retour' }, 'Retour'), h('h1.screen-title', 'Courses')),
      h('p.lead', 'Départ arrêté, compte à rebours, points de passage dans l’ordre. Le Col et le Lac ont aussi leur anneau orange sur la map ; les trois mondes se courent d’un seul trait, hors de la map.'),
      h('div.race-cards', cards),
    );
  }

  _buildCars() {
    const g = this.game;
    const race = RACES[this.trackId];
    const owned = CARS.filter((c) => g.saves.data.ownedCars.includes(c.id));
    const cards = owned.map((car) => {
      const stats = g.garage.stats(car.id);
      const selected = g.garage.selected === car.id;
      return h(
        `button.car-card${selected ? '.selected' : ''}`,
        { type: 'button', 'data-key': car.id, 'aria-pressed': String(selected), onclick: () => this._start(car.id) },
        h('span.car-card-name', car.name),
        h('span.car-card-style', car.style),
        h('span.car-card-stats', Object.keys(STAT_LABELS).map((k) => statBar(STAT_LABELS[k], stats[k]))),
      );
    });
    return h(
      'section.races',
      h('header.screen-head', h('button.btn.back', { type: 'button', onclick: () => this.back(), 'aria-label': 'Retour' }, 'Retour'), h('h1.screen-title', race.name)),
      h('p.lead', 'Choisis ta voiture. Améliorations et cosmétiques du garage sont appliqués.'),
      h('div.car-cards', { 'data-scroll': true }, cards),
    );
  }

  _pickRace(id) {
    this.trackId = id;
    this.step = 'car';
    this.lastFocus = null;
    this.ui.refresh(this);
    this.ui._focusFirst(this.el, this.el.querySelector('.car-card.selected'));
  }

  _start(carId) {
    const g = this.game;
    if (g.carId !== carId) g.setCar(carId);
    g.beginRace(this.trackId);
  }

  back() {
    if (this.step === 'car') {
      this.step = 'race';
      const id = this.trackId;
      this.ui.refresh(this);
      this.ui._focusFirst(this.el, this.el.querySelector(`[data-key="${id}"]`));
      return true;
    }
    return false;
  }
}
