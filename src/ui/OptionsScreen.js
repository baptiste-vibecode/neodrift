// Options : qualité graphique, volumes, caméra, fantôme, pseudo et sauvegarde
// (code à copier vers un autre appareil, ou à coller pour reprendre une partie).

import { Screen } from './UIManager.js';
import { h } from './dom.js';
import { QUALITY } from '../config/settings.js';
import { getCar } from '../config/cars.js';

export class OptionsScreen extends Screen {
  constructor(ui) {
    super(ui);
    this.view = 'home';
    this.code = '';
  }

  onShow(params) {
    // ouvertes depuis la pause : la course reste figée à l'arrière-plan
    this.view = params.fromPause ? null : 'home';
    this.code = '';
  }

  get opts() {
    return this.game.saves.data.options;
  }

  build() {
    const g = this.game;
    const o = this.opts;
    const choice = (name, label, value, options, onchange) =>
      h(
        'fieldset.choice',
        h('legend', label),
        h(
          'div.choice-row',
          options.map(([val, text]) =>
            h(
              `button.choice-btn${val === value ? '.active' : ''}`,
              { type: 'button', 'aria-pressed': String(val === value), 'data-key': `${name}-${val}`, onclick: () => onchange(val) },
              text,
            ),
          ),
        ),
      );
    const slider = (name, label, value, onchange) => {
      const out = h('output', `${Math.round(value * 100)} %`);
      const input = h('input.range', {
        type: 'range',
        id: `opt-${name}`,
        min: 0,
        max: 100,
        step: 5,
        value: Math.round(value * 100),
        oninput: (e) => {
          const v = Number(e.target.value) / 100;
          out.textContent = `${Math.round(v * 100)} %`;
          onchange(v);
        },
        onchange: () => g.saves.save(),
      });
      return h('div.slider', h('label', { for: `opt-${name}` }, label), input, out);
    };
    const qualityValue = o.qualityAuto ? 'auto' : o.quality;
    return h(
      'section.options',
      h('header.screen-head', h('button.btn.back', { type: 'button', onclick: () => this.ui.close() }, 'Retour'), h('h1.screen-title', 'Options')),
      h(
        'div.panel.options-panel',
        h(
          'div.panel-body',
          { 'data-scroll': true },
          g.input.isTouchDevice ? this._touchBlock(choice) : null,
          h('h2.group-title', 'Image'),
          choice(
            'quality',
            'Qualité',
            qualityValue,
            [['auto', `Automatique${o.qualityAuto ? ` (${QUALITY[o.quality].label.toLowerCase()})` : ''}`], ['low', 'Basse'], ['medium', 'Moyenne'], ['high', 'Haute']],
            (v) => {
              g.setQuality(v);
              this.ui.refresh(this);
            },
          ),
          h('p.panel-note', 'Basse : idéale sur téléphone. Le lissage des bords change au prochain lancement.'),
          choice('camera', 'Caméra', o.camera, [['chase', 'Poursuite'], ['hood', 'Capot']], (v) => {
            o.camera = v;
            g.cameraRig.setMode(v);
            g.saves.save();
            this.ui.refresh(this);
          }),
          choice('ghost', 'Fantôme du record', o.ghost ? 'on' : 'off', [['on', 'Affiché'], ['off', 'Masqué']], (v) => {
            o.ghost = v === 'on';
            g.race.setGhostVisible(o.ghost);
            g.saves.save();
            this.ui.refresh(this);
          }),
          h('h2.group-title', 'Son'),
          slider('music', 'Musique', o.musicVolume, (v) => {
            o.musicVolume = v;
            g.audio.setMusicVolume(v);
          }),
          slider('sfx', 'Effets', o.sfxVolume, (v) => {
            o.sfxVolume = v;
            g.audio.setSfxVolume(v);
          }),
          h('h2.group-title', 'Pilote'),
          h('div.option-line', h('span', 'Pseudo : ', h('strong', g.saves.data.pseudo || 'aucun')), h('button.btn.ghost', { type: 'button', onclick: () => this.ui.open('pseudo', { edit: true }) }, 'Modifier')),
          h('h2.group-title', 'Sauvegarde'),
          h('p.panel-note', 'Ta progression est enregistrée dans ce navigateur. Pour la reprendre ailleurs, copie ton code de sauvegarde puis colle-le sur l’autre appareil.'),
          this._saveBlock(),
          import.meta.env.DEV ? h('p.panel-note', 'Version de développement : compteur d’images affiché en jeu.') : null,
        ),
      ),
    );
  }

  /** Réglages du téléphone : direction, accélération auto, taille des boutons, vibrations. */
  _touchBlock(choice) {
    const g = this.game;
    const o = this.opts;
    const set = (key, value) => {
      o[key] = value;
      g.saves.save();
      g.touch.applyOptions();
      g.input.haptics = o.haptics !== false;
      this.ui.refresh(this);
    };
    return h(
      'div.touch-options',
      h('h2.group-title', 'Commandes tactiles'),
      choice('steering', 'Direction', o.steering, [['stick', 'Joystick'], ['buttons', 'Flèches'], ['tilt', 'Inclinaison']], async (v) => {
        if (v === 'tilt' && !(await g.touch.constructor.askTiltPermission())) {
          this.ui.toast('Inclinaison indisponible : autorise les capteurs de mouvement', { kind: 'warn' });
          return;
        }
        set('steering', v);
      }),
      h(
        'p.panel-note',
        o.steering === 'tilt'
          ? 'Penche le téléphone comme un volant. La position où tu le tiens au départ sert de centre.'
          : o.steering === 'buttons'
            ? 'Deux grosses flèches en bas à gauche : glisse le pouce de l’une à l’autre.'
            : 'Pose le pouce n’importe où sur la moitié gauche de l’écran : le joystick apparaît dessous.',
      ),
      choice('autoThrottle', 'Accélération', o.autoThrottle ? 'auto' : 'manual', [['manual', 'Pédale de gaz'], ['auto', 'Automatique']], (v) => set('autoThrottle', v === 'auto')),
      choice('touchSize', 'Taille des boutons', o.touchSize, [['s', 'Petits'], ['m', 'Normaux'], ['l', 'Grands']], (v) => set('touchSize', v)),
      choice('haptics', 'Vibrations', o.haptics !== false ? 'on' : 'off', [['on', 'Oui'], ['off', 'Non']], (v) => set('haptics', v === 'on')),
      choice('fullscreen', 'Plein écran en jeu', o.fullscreen !== false ? 'on' : 'off', [['on', 'Oui'], ['off', 'Non']], (v) => set('fullscreen', v === 'on')),
    );
  }

  _saveBlock() {
    const g = this.game;
    const exportArea = h('textarea.code-box', { readOnly: true, rows: 3, 'aria-label': 'Code de sauvegarde', value: this.code, placeholder: 'Ton code apparaîtra ici.' });
    const importArea = h('textarea.code-box', { rows: 3, id: 'import-code', 'aria-label': 'Code de sauvegarde à importer', placeholder: 'Colle ici un code de sauvegarde NeoDrift.' });
    const error = h('p.form-error', { role: 'alert' });
    return h(
      'div.save-block',
      h(
        'div.save-actions',
        h(
          'button.btn.ghost',
          {
            type: 'button',
            onclick: async () => {
              this.code = await g.saves.exportCode();
              exportArea.value = this.code;
              exportArea.select();
              try {
                await navigator.clipboard.writeText(this.code);
                this.ui.toast('Code de sauvegarde copié');
              } catch {
                this.ui.toast('Code créé : sélectionne-le et copie-le');
              }
            },
          },
          'Copier mon code',
        ),
      ),
      exportArea,
      importArea,
      error,
      h(
        'div.save-actions',
        h(
          'button.btn.ghost',
          {
            type: 'button',
            onclick: async () => {
              error.textContent = '';
              let data;
              try {
                data = await g.saves.parseCode(importArea.value);
              } catch (err) {
                error.textContent = err.message;
                return;
              }
              const cars = data.ownedCars.map((id) => getCar(id).name).join(', ');
              const ok = await this.ui.confirm({
                title: 'Remplacer ta progression ?',
                text: `Ce code contient ${data.coins} NeoCoins, ${data.ownedCars.length} voiture${data.ownedCars.length > 1 ? 's' : ''} (${cars})${data.pseudo ? ` et le pseudo ${data.pseudo}` : ''}. Ta progression actuelle sur ce navigateur sera remplacée.`,
                confirmLabel: 'Remplacer',
                danger: true,
              });
              if (!ok) return;
              g.importSave(data);
            },
          },
          'Importer ce code',
        ),
      ),
    );
  }
}
