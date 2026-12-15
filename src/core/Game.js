// Chef d'orchestre du jeu : physique, map, voiture, effets, sons, courses, économie,
// sauvegarde, classement et interfaces.
import * as THREE from 'three';
import { Loop } from './Loop.js';
import { Input } from './Input.js';
import { CameraRig } from './CameraRig.js';
import { detectQuality, QualityWatch } from './quality.js';
import { PHYSICS, QUALITY, WORLD, MENU_CAMERA } from '../config/settings.js';
import { getCar, CARS } from '../config/cars.js';
import { CarPhysics } from '../vehicle/CarPhysics.js';
import { CarView, loadCarModels } from '../vehicle/Car.js';
import { World } from '../world/World.js';
import { LANDMARKS } from '../world/propLayout.js';
import { Effects } from '../vehicle/Effects.js';
import { PostFX } from './PostFX.js';
import { DriftScore } from '../vehicle/DriftScore.js';
import { Audio } from './Audio.js';
import { RaceManager } from '../race/RaceManager.js';
import { SaveManager } from '../save/SaveManager.js';
import { Wallet } from '../economy/Wallet.js';
import { Rewards } from '../economy/Rewards.js';
import { Shop } from '../economy/Shop.js';
import { Garage } from '../economy/Garage.js';
import { Leaderboard } from '../net/leaderboard.js';
import { Multiplayer, ROOM_CODE } from '../net/multiplayer.js';
import { UIManager } from '../ui/UIManager.js';
import { HUD } from '../ui/HUD.js';
import { TouchControls } from '../ui/TouchControls.js';
import { HomeScreen } from '../ui/HomeScreen.js';
import { PseudoScreen } from '../ui/PseudoScreen.js';
import { RaceSelectScreen } from '../ui/RaceSelectScreen.js';
import { GarageScreen } from '../ui/GarageScreen.js';
import { ShopScreen } from '../ui/ShopScreen.js';
import { LeaderboardScreen } from '../ui/LeaderboardScreen.js';
import { OptionsScreen } from '../ui/OptionsScreen.js';
import { PauseMenu } from '../ui/PauseMenu.js';
import { MapScreen } from '../ui/MapScreen.js';
import { installCheats } from './Cheats.js';
import { Stunts } from '../vehicle/Stunts.js';
import { CityLife } from '../ai/CityLife.js';
import { AppShell } from './AppShell.js';
import { ResultsScreen } from '../ui/ResultsScreen.js';
import { MultiScreen } from '../ui/MultiScreen.js';
import { h } from '../ui/dom.js';
import { TRACKS } from '../race/trackUtils.js';
import { RACES } from '../config/races.js';
import { STAGES } from '../stages/stageDefs.js';

// teinte de la poussière soulevée hors route dans chaque monde
const STAGE_DUST = { automne: new THREE.Color('#b48a5c'), reve: new THREE.Color('#f4c8ec'), neige: new THREE.Color('#f4f8fc') };
const RESULTS_DELAY_MS = 1600; // le temps de voir « Arrivée » avant l'écran de résultats

export class Game {
  constructor({ container, uiRoot, onProgress }) {
    this.container = container;
    this.uiRoot = uiRoot;
    this.onProgress = onProgress;
    this.paused = false; // menu pause ouvert
    this.showroomAngle = 0;
    this._onPad = true; // la voiture démarre devant le garage : pas d'ouverture immédiate
  }

  async init() {
    // Sauvegarde et économie d'abord : la voiture, la qualité et les pièces ramassées en dépendent
    this.saves = new SaveManager();
    const loaded = this.saves.load();
    this.saveRecovered = loaded.recovered;
    this.wallet = new Wallet(this.saves);
    this.rewards = new Rewards(this.saves, this.wallet);
    this.shop = new Shop(this.saves, this.wallet);
    this.garage = new Garage(this.saves, this.wallet);
    this.leaderboard = new Leaderboard(this.saves);
    // chaque temps accepté par le serveur verse les primes de palier (Top 50, 10, 3, 1er) jamais obtenues
    this.leaderboard.onUpdate((e) => {
      if (e.type === 'sent') e.result.tiers = this.rewards.leaderboardRank(e.entry.track, e.result.rank);
    });
    const opts = this.saves.data.options;
    // qualité choisie automatiquement au premier lancement
    if (loaded.isNew && opts.qualityAuto) {
      opts.quality = detectQuality();
      this.saves.save();
    }

    this.onProgress(0.05, 'Démarrage du moteur physique…');
    const RAPIER = (await import('@dimforge/rapier3d-compat')).default;
    await RAPIER.init();
    this.RAPIER = RAPIER;
    this.physics = new RAPIER.World({ x: 0, y: PHYSICS.gravity, z: 0 });
    this.physics.timestep = PHYSICS.fixedStep;
    this.quality = QUALITY[opts.quality] || QUALITY.medium;

    this.renderer = new THREE.WebGLRenderer({ antialias: this.quality.antialias, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.pixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 2400);

    await Promise.all([document.fonts.load('600 64px "Barlow Condensed"'), document.fonts.load('64px "Lilita One"')]).catch(() => {});
    this.world = new World(this.scene, this.quality);
    await this.world.build(RAPIER, this.physics, this.renderer, this.saves.data.hiddenCoins, (p, label) => this.onProgress(0.1 + p * 0.8, label));

    this.onProgress(0.9, 'Préparation des voitures…');
    await loadCarModels(CARS.map((c) => c.id));
    const car = getCar(this.garage.selected);
    this.carId = car.id;
    this.look = this.garage.look(car.id);
    this.carPhysics = new CarPhysics(RAPIER, this.physics, car, this.garage.stats(car.id), this.garage.suspensionLevel(car.id), {
      roadColliders: this.world.roadColliders,
      terrainHandle: this.world.terrainHandle,
      isTerrain: (h) => this.world.isTerrain(h),
      surfaceAt: (x, z) => this.world.surfaceAt(x, z),
    });
    this.carView = new CarView(this.scene, car, this.look);
    this.cameraRig = new CameraRig(this.camera);
    this.cameraRig.setMode(opts.camera);
    this.cameraRig.groundHeight = (x, z) => this.world.heightAt(x, z);
    this._vel = new THREE.Vector3();
    this._lookAt = new THREE.Vector3();
    this.placeAtSpawn();

    this.effects = new Effects(this.scene, this.quality);
    this.effects.setPixelScale(this.renderer, this.camera);
    this.postfx = new PostFX(this.renderer, this.scene, this.camera);
    this.postfx.setQuality(this.quality);
    this.effects.setTrail(this.look.trail);
    this.drift = new DriftScore();
    // chaque combo encaissé rapporte des NeoCoins (plafond horaire géré par Rewards)
    this.drift.on('bank', (points, multiplier) => this.rewards.driftBanked(points, multiplier));
    this.audio = new Audio();
    this.audio.setCar(car.id);
    this.audio.setMusicVolume(opts.musicVolume);
    this.audio.setSfxVolume(opts.sfxVolume);
    this.events = new RAPIER.EventQueue(true);
    // le son ne peut démarrer qu'après un geste du joueur (règle des navigateurs)
    const unlock = () => {
      this.audio.unlock();
      this.audio.setEngineActive(!this.loop.simulationPaused);
      this.audio.startMusic();
      this.audio.setMusicMuffled(this.ui.blocking);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);

    this.race = new RaceManager(this);
    // une entrée de course sur la map lance la course directement
    this.race.on('entry', (trackId) => this.startRace(trackId));
    this.race.on('finish', (result) => this._onRaceFinished(result));
    // course multijoueur quittée avant l'arrivée : abandon signalé au salon
    this.race.on('abort', ({ multi }) => multi && this.multi.abandon(multi));
    this.elapsed = 0;
    this.multi = new Multiplayer(this);
    this._bindMulti();

    this.input = new Input();
    this.app = new AppShell(); // appli sur l'écran d'accueil, plein écran
    this.qualityWatch = new QualityWatch();

    // Interfaces
    this.ui = new UIManager(this, this.uiRoot);
    this.hud = new HUD(this.ui);
    this.touch = new TouchControls(this.ui);
    this.input.haptics = opts.haptics !== false;
    const screens = {
      home: HomeScreen,
      pseudo: PseudoScreen,
      races: RaceSelectScreen,
      garage: GarageScreen,
      shop: ShopScreen,
      leaderboard: LeaderboardScreen,
      options: OptionsScreen,
      pause: PauseMenu,
      map: MapScreen,
      results: ResultsScreen,
      multi: MultiScreen,
    };
    for (const [name, Cls] of Object.entries(screens)) this.ui.register(name, new Cls(this.ui));
    this.ui.onChange(() => this._syncMode());
    installCheats(this);
    this.stunts = new Stunts(this);
    this.city = new CityLife(this, opts.quality); // circulation, piétons, police
    this.rewards.onReward(({ coins, label }) => {
      // les gains de fin de course et de drift sont montrés ailleurs (résultats, HUD)
      if (this._quietRewards || label === 'Drift') return;
      this.ui.toast(label, { amount: coins, kind: 'coin' });
    });

    this.loop = new Loop({
      fixedUpdate: (dt) => this._fixedUpdate(dt),
      frameUpdate: (dt, alpha) => this._frameUpdate(dt, alpha),
    });
    this._bindWindow();
    this._bindShowroomDrag();
    this.onProgress(1, 'Prêt');
    this.loop.start();
  }

  /** Premier écran : choix du pseudo au tout premier lancement, sinon l'accueil. */
  showStart() {
    if (!this.saves.data.pseudo) this.ui.reset('pseudo');
    else this.ui.reset('home');
    if (this.saveRecovered) this.ui.toast('Ta sauvegarde était abîmée : la copie de secours a été chargée.', { kind: 'warn', duration: 5000 });
    this.leaderboard.flush();
    // lien d'invitation : …/?salon=CODE ouvre le multijoueur et rejoint le salon
    const url = new URL(location.href);
    const code = (url.searchParams.get('salon') || '').toUpperCase();
    if (code) {
      url.searchParams.delete('salon');
      history.replaceState(null, '', url);
      if (ROOM_CODE.test(code)) this.pendingRoom = code;
    }
    if (this.pendingRoom && this.saves.data.pseudo) this.openPendingRoom();
  }

  /** Rejoint le salon du lien d'invitation (après le choix du pseudo au premier lancement). */
  openPendingRoom() {
    const code = this.pendingRoom;
    if (!code) return;
    this.pendingRoom = null;
    this.ui.open('multi', { join: code });
  }

  // --- Boucle ---------------------------------------------------------------------------------

  _fixedUpdate(dt) {
    this.carPhysics.step(dt, this.race.filterInput(this.input.state));
    this.world.props.breakables.fixedUpdate(dt, this); // objets arrachés juste avant le choc
    this.city.fixedUpdate(dt);
    if (this.world.ramps.fixedUpdate(this.carPhysics)) {
      // plaque d'accélération
      this.audio.play('checkpoint', { rate: 1.5, volume: 0.7 });
      this.cameraRig.addTrauma(0.15);
      this.input.rumble(220, 0.4, 0.5);
    }
    this.physics.step(this.events);
    this.carPhysics.afterStep();
    this.city.afterStep();
    this._checkCrash();
    this.stunts.update(dt);
    const nitroEv = this.carPhysics.events.nitro;
    if (nitroEv !== this._nitroEv) {
      // allumage du nitro
      if (nitroEv > (this._nitroEv ?? 0)) {
        this.audio.play('go', { rate: 0.7, volume: 0.45 });
        this.cameraRig.punchFov(7);
        this.cameraRig.addTrauma(0.12);
        this.input.rumble(300, 0.5, 0.6);
      }
      this._nitroEv = nitroEv;
    }
    this.drift.update(dt, this.carPhysics);
    this.rewards.tick(dt, this.carPhysics.speed * dt);
    this.race.fixedUpdate(dt);
    const p = this.carPhysics.currPos;
    if (this.world.isInWater(p) || this.world.isOutOfWorld(p)) this.respawn();
  }

  _frameUpdate(dt, alpha) {
    const input = this.input;
    input.update(dt);
    const driving = !this.ui.blocking;
    if (input.consume('pause')) {
      if (driving) this.ui.open('pause');
      else if (this.ui.top === this.ui.screens.pause) this.ui.close();
    }
    // carte complète : M (ou Select) l'ouvre en conduite et la referme
    if (input.consume('map')) {
      if (driving && this.world.stage) this.ui.toast('La carte complète montre la map principale : suis la mini-carte dans ce monde.');
      else if (driving) this.ui.open('map');
      else if (this.ui.top === this.ui.screens.map) this.ui.close();
    }
    if (driving) {
      if (input.consume('camera')) {
        this.cameraRig.toggleMode();
        this.saves.data.options.camera = this.cameraRig.mode;
        this.saves.save();
      }
      if (input.consume('reset')) this.respawn();
      if (input.consume('horn')) this.audio.horn(this.look.horn);
      this._checkGaragePad();
    } else {
      input.clearActions();
    }

    this.carView.update(this.carPhysics, alpha, dt, input.state);
    this.city.render(alpha, dt);
    this.multi.update(dt);
    const m = this.carView.model.root;
    const view = this.ui.view;
    if (view) this._menuCamera(dt, view, m.position);
    else {
      const lv = this.carPhysics.body.linvel();
      this._vel.set(lv.x, lv.y, lv.z);
      this.cameraRig.update(dt, m.position, m.quaternion, this._vel, this.carPhysics.speed / this.carPhysics.p.topSpeed);
    }
    this.elapsed += dt;
    this.race.frameUpdate(dt, this.elapsed, m.position, this.camera);
    const coin = this.world.update(dt, this.camera.position, m.position);
    if (coin) {
      this.audio.play('coin');
      this.rewards.hiddenCoin(coin);
    }
    this.effects.update(dt, this.carPhysics, input.state);
    this.audio.updateCar(this.carPhysics, input.state);
    this.ui.update(dt);
    this.hud.update(dt);
    this.touch.update();
    if (driving) this._dynamicResolution(dt);
    if (driving && this.saves.data.options.qualityAuto) {
      const lower = this.qualityWatch.update(dt, this.saves.data.options.quality);
      if (lower) {
        this._applyQuality(lower);
        this.ui.toast(`Qualité passée en ${QUALITY[lower].label.toLowerCase()} pour garder un jeu fluide`);
      }
    }
    const s01 = view ? 0 : this.carPhysics.speed / this.carPhysics.p.topSpeed;
    this.postfx.render(this.quality.speedBlur ? Math.max(0, (s01 - 0.55) / 0.45) : 0);
  }

  /** Caméra des menus : survol de la voiture (accueil) ou showroom tournant (garage, boutique). */
  _menuCamera(dt, view, carPos) {
    const c = MENU_CAMERA[view];
    this._lookAt.set(carPos.x, carPos.y + c.lookUp, carPos.z);
    if (view === 'showroom') {
      if (!this._dragging) this.showroomAngle += dt * c.speed;
      const a = this.showroomAngle;
      // écran large : la voiture est cadrée dans la partie gauche, à côté du panneau
      const shift = this.camera.aspect > 1.2 ? c.shift : 0;
      const radius = this.camera.aspect > 1.2 ? c.radius : c.radius * 1.15;
      this.camera.position.set(carPos.x + Math.sin(a) * radius, carPos.y + c.height, carPos.z + Math.cos(a) * radius);
      this._lookAt.x += Math.cos(a) * shift;
      this._lookAt.z -= Math.sin(a) * shift;
      this.camera.lookAt(this._lookAt);
      this.camera.fov = 50;
      this.camera.updateProjectionMatrix();
      this.cameraRig.initialized = false;
    } else {
      this.cameraRig.orbit(dt, this._lookAt, c.radius, c.height, c.speed);
    }
  }

  /** Mode de jeu selon les écrans ouverts : conduite, menus (simulation figée), pause. */
  _syncMode() {
    const blocking = this.ui.blocking;
    const view = this.ui.view;
    this.input.enabled = !blocking;
    if (blocking) this.input.releaseAll();
    this.hud.setVisible(!blocking);
    this.touch.setVisible(!blocking);
    // téléphone : plein écran et paysage dès qu'on prend le volant
    if (!blocking && this.input.isTouchDevice && this.saves.data.options.fullscreen !== false) this.app.enterGameMode();
    // la simulation s'arrête en pause et dans les menus avec vue caméra (accueil, garage…)
    const frozen = this.paused || view === 'home' || view === 'showroom';
    this.loop.simulationPaused = frozen;
    this.audio.setEngineActive(!frozen);
    this.audio.setMusicMuffled(blocking);
    if (!blocking) {
      this.cameraRig.snap();
      this.qualityWatch.reset();
    }
  }

  // --- Navigation entre les modes -------------------------------------------------------------

  setPaused(on) {
    this.paused = on;
    this._syncMode();
  }

  /** Balade libre. `here` : sans replacer la voiture (après une course). */
  startFreeRoam({ here = false } = {}) {
    clearTimeout(this._resultsTimer);
    if (this.race.active) this.race.abort();
    // la balade libre se fait sur la map principale
    if (this.world.stage) {
      this.leaveStage();
      this.placeAtSpawn();
    } else if (!here && this.ui.view === 'showroom') this.placeAtSpawn();
    this.ui.reset();
  }

  /** Départ d'une course depuis le menu Courses. */
  beginRace(trackId) {
    this.ui.reset();
    this.startRace(trackId);
  }

  /** Lance une course avec le record et le fantôme enregistrés. */
  async startRace(trackId) {
    clearTimeout(this._resultsTimer);
    const stage = TRACKS[trackId]?.stage;
    if (stage) {
      if (!(await this.enterStage(stage))) return;
    } else this.leaveStage();
    const record = this.saves.data.records[trackId];
    this.race.start(trackId, {
      best: record ? { timeMs: record.timeMs, splits: record.splits } : null,
      ghost: this.saves.loadGhost(trackId),
      showGhost: this.saves.data.options.ghost,
    });
  }

  // --- Mondes des courses hors map ---------------------------------------------------------------

  /**
   * Passe dans le monde d'une course hors map (neige, automne, rêve). La première fois, le monde
   * est construit derrière un écran de transition aux couleurs du monde.
   */
  async enterStage(id) {
    if (this.world.stage?.id === id) return true;
    if (this._enteringStage) return false;
    this._enteringStage = true;
    const def = STAGES[id];
    const fresh = !this.world.stages?.has(id);
    const screen = h('div.stage-loading', { style: { '--sky-a': def.theme.sky.zenith, '--sky-b': def.theme.sky.horizon } },
      h('div.stage-loading-world', RACES[id]?.world || ''),
      h('div.stage-loading-name', def.name),
      h('div.stage-loading-bar', h('div.stage-loading-fill')),
      h('div.stage-loading-step', 'Voyage vers le monde…'),
    );
    const fill = screen.querySelector('.stage-loading-fill');
    const step = screen.querySelector('.stage-loading-step');
    this.uiRoot.appendChild(screen);
    requestAnimationFrame(() => screen.classList.add('on'));
    const paused = this.loop.simulationPaused;
    this.loop.simulationPaused = true;
    try {
      await new Promise((r) => setTimeout(r, fresh ? 60 : 280));
      await this.world.enterStage(id, this.RAPIER, this.physics, this.renderer, (p, label) => {
        fill.style.width = `${Math.round(p * 100)}%`;
        if (label) step.textContent = label;
      });
      fill.style.width = '100%';
      this.minimapData();
      this.effects.dustTint = STAGE_DUST[id] || null;
      return true;
    } catch (err) {
      console.error(err);
      this.ui.toast('Ce monde n’a pas pu se charger. Réessaie dans un instant.', { kind: 'warn', duration: 4000 });
      return false;
    } finally {
      this.loop.simulationPaused = paused;
      this._enteringStage = false;
      screen.classList.remove('on');
      setTimeout(() => screen.remove(), 450);
    }
  }

  /** Retour sur la map principale. */
  leaveStage() {
    if (!this.world.stage) return;
    this.world.leaveStage(this.renderer);
    this.effects.dustTint = null;
    this.minimapData();
  }

  /** La mini-carte du HUD suit le monde où roule la voiture. */
  minimapData() {
    const mm = this.hud?.minimap;
    if (!mm) return;
    if (this.world.stage) mm.setData(this.world.stage.data);
    else mm.setData(this.world.data, this.world.props.layout.structures);
    mm.markers = this.world.stage ? [] : this.race.entries.markers;
  }

  /** Départ commun d'une course multijoueur (lancée par l'hôte du salon). */
  startMultiRace(race, inMs) {
    const slot = race.players.indexOf(this.multi.id);
    if (slot < 0) return; // arrivé dans le salon après le lancement
    clearTimeout(this._resultsTimer);
    this.leaveStage();
    if (this.race.active) this.race.abort();
    this.ui.reset();
    const record = this.saves.data.records[race.track];
    this.race.start(race.track, {
      best: record ? { timeMs: record.timeMs, splits: record.splits } : null,
      ghost: null,
      showGhost: false,
      multi: race.id,
      slot,
      countdown: Math.max(3, inMs / 1000),
    });
  }

  _bindMulti() {
    const m = this.multi;
    m.on('race', ({ race, inMs }) => this.startMultiRace(race, inMs));
    m.on('lobby', () => {
      // l'hôte a terminé la course : ceux qui roulent encore reviennent en balade
      if (this.race.multi && this.race.state !== 'finished') {
        this.race.abort();
        this.ui.toast('L’hôte a terminé la course.');
      }
    });
    m.on('closed', ({ lost }) => {
      if (lost) this.ui.toast('Connexion au salon perdue.', { kind: 'warn', duration: 4000 });
    });
  }

  /** « Recommencer » : nouveau départ immédiat en course, retour devant le garage sinon. */
  restart() {
    if (this.race.multi) return; // départ commun : pas de nouveau départ en solo
    clearTimeout(this._resultsTimer);
    const trackId = this.race.trackId;
    this.ui.reset();
    if (trackId) this.startRace(trackId);
    else {
      this.placeAtSpawn();
      this.drift.reset();
    }
  }

  /** Retour à l'accueil (abandon de course éventuel). */
  goHome() {
    clearTimeout(this._resultsTimer);
    if (this.race.active) this.race.abort();
    this.leaveStage();
    this.placeAtSpawn();
    this.drift.reset();
    this.ui.reset('home');
  }

  placeAtSpawn() {
    const s = WORLD.spawn;
    const sp = this.world.respawnPoint({ x: s.x, z: s.z });
    this.carPhysics.place(sp.x, sp.y + this.carPhysics.rideHeight + 0.3, sp.z, s.dx, s.dz);
    this._onPad = true;
    this.cameraRig?.snap();
  }

  // --- Garage -------------------------------------------------------------------------------

  /** Voiture posée sur le parvis du garage, face à la rue, pour le showroom. */
  enterShowroom() {
    if (this.world.stage) this.leaveStage();
    const pad = LANDMARKS.garagePad;
    const y = this.world.heightAt(pad.x, pad.z);
    this.carPhysics.place(pad.x, y + this.carPhysics.rideHeight + 0.05, pad.z, 0, 1);
    // laisse la suspension se poser (≈ 0,7 s de physique) avant de figer la voiture dans le showroom
    const idle = { throttle: 0, brake: 1, steer: 0, handbrake: true };
    for (let i = 0; i < 42; i++) {
      this.carPhysics.step(PHYSICS.fixedStep, idle);
      this.physics.step(this.events);
      this.carPhysics.afterStep();
    }
    this.carView.update(this.carPhysics, 1, 0, idle);
    this._onPad = true;
  }

  leaveShowroom() {
    this._dragging = false;
  }

  /** Entrer lentement sur l'anneau orange devant le garage ouvre le garage. */
  _checkGaragePad() {
    if (this.race.active) return;
    const pad = LANDMARKS.garagePad;
    const p = this.carPhysics.currPos;
    const inside = (p.x - pad.x) ** 2 + (p.z - pad.z) ** 2 < pad.r * pad.r;
    if (inside && !this._onPad && this.carPhysics.speed < 5) this.ui.open('garage');
    if (inside && this.carPhysics.speed < 5) this._onPad = true;
    if (!inside) this._onPad = false;
  }

  /** Glisser (souris ou doigt) fait tourner la voiture du showroom. */
  _bindShowroomDrag() {
    const canvas = this.renderer.domElement;
    let lastX = 0;
    canvas.addEventListener('pointerdown', (e) => {
      if (this.ui.view !== 'showroom') return;
      this._dragging = true;
      lastX = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this._dragging) return;
      this.showroomAngle -= (e.clientX - lastX) * 0.008;
      lastX = e.clientX;
    });
    const end = () => {
      this._dragging = false;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  /** Change de voiture (garage) : physique, modèle, son et traînée suivent. */
  setCar(carId) {
    if (!this.garage.select(carId)) return false;
    this.applyCar();
    return true;
  }

  /** Réapplique la voiture choisie, ses améliorations et ses cosmétiques. */
  applyCar() {
    const car = getCar(this.garage.selected);
    const p = { ...this.carPhysics.currPos };
    const hd = this.carPhysics.heading();
    const groundY = p.y - this.carPhysics.rideHeight; // le sol sous la voiture actuelle
    this.carId = car.id;
    this.look = this.garage.look(car.id);
    this.carPhysics.configure(car, this.garage.stats(car.id), this.garage.suspensionLevel(car.id));
    this.carPhysics.place(p.x, groundY + this.carPhysics.rideHeight + 0.2, p.z, hd.x, hd.z);
    this.carView.rebuild(car, this.look);
    this.effects.setTrail(this.look.trail);
    this.audio.setCar(car.id);
    this.multi?.sendCar();
  }

  // --- Options ------------------------------------------------------------------------------

  /** 'auto' | 'low' | 'medium' | 'high' */
  setQuality(choice) {
    const opts = this.saves.data.options;
    opts.qualityAuto = choice === 'auto';
    this._applyQuality(choice === 'auto' ? detectQuality() : choice);
  }

  /**
   * Résolution dynamique (téléphones et petites cartes graphiques) : si les images ralentissent,
   * le rendu se fait en résolution un peu plus basse (jusqu'à 60 %), puis remonte quand ça va mieux.
   */
  _dynamicResolution(dt) {
    const d = this._dynRes || (this._dynRes = { scale: 1, time: 0, frames: 0, wait: 4 });
    if (document.hidden) return;
    if (d.wait > 0) {
      d.wait -= dt;
      return;
    }
    d.time += dt;
    d.frames++;
    if (d.time < 1.5) return;
    const fps = d.frames / d.time;
    d.time = 0;
    d.frames = 0;
    let next = d.scale;
    if (fps < 48) next = Math.max(0.6, d.scale - (fps < 35 ? 0.15 : 0.08));
    else if (fps > 58 && d.scale < 1) next = Math.min(1, d.scale + 0.05);
    if (Math.abs(next - d.scale) < 0.01) return;
    d.scale = next;
    d.wait = 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.pixelRatio) * d.scale);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.postfx.setSize();
    this.effects.setPixelScale(this.renderer, this.camera);
  }

  _applyQuality(name) {
    const q = QUALITY[name];
    if (!q) return;
    this.saves.data.options.quality = name;
    this.saves.save();
    this.quality = q;
    if (this._dynRes) this._dynRes.scale = 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.world.setQuality(q, this.camera.position);
    this.postfx.setQuality(q);
    this.effects.setPixelScale(this.renderer, this.camera);
    this.qualityWatch.reset();
  }

  /** Remplace la progression par celle d'un code de sauvegarde, puis relance le jeu. */
  importSave(data) {
    this.saves.applyImported(data);
    window.location.reload();
  }

  // --- Événements -----------------------------------------------------------------------------

  /** Fin de course : gains, record et fantôme, puis écran de résultats. */
  _onRaceFinished(result) {
    this._quietRewards = true;
    const gains = this.rewards.raceFinished(result);
    this._quietRewards = false;
    if (result.isBest && result.ghost) this.saves.saveGhost(result.trackId, result.ghost);
    if (result.multi) this.multi.finish(result.multi, result.timeMs);
    this.lastResult = { ...result, gains };
    clearTimeout(this._resultsTimer);
    this._resultsTimer = setTimeout(() => {
      if (this.race.state === 'finished' && this.race.trackId === result.trackId) this.ui.reset('results', { result: this.lastResult });
    }, RESULTS_DELAY_MS);
  }

  _bindWindow() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.postfx.setSize();
      this.effects.setPixelScale(this.renderer, this.camera);
    });
    // enregistrement régulier (temps de jeu, distance) et à la fermeture de l'onglet
    this._autosave = setInterval(() => this.saves.save(), 15000);
    const flush = () => this.saves.saveNow();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'hidden') return;
      flush();
      // onglet quitté en pleine conduite : pause automatique
      if (this.ui && !this.ui.blocking) this.ui.open('pause');
    });
  }

  /** Choc contre un obstacle : vitesse perdue au contact d'un arbre, rocher, bâtiment ou glissière. */
  _checkCrash() {
    const car = this.carPhysics;
    let hitObstacle = false;
    let hitVehicle = -1;
    this.events.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      const other = h1 === car.collider.handle ? h2 : h2 === car.collider.handle ? h1 : -1;
      if (other < 0) return;
      if (this.world.roadColliders.has(other) || this.world.isTerrain(other)) return;
      if (this.city.isVehicle(other)) {
        hitVehicle = other;
        return;
      }
      const c = this.physics.getCollider(other);
      if (c && c.parent() && c.parent().isDynamic()) return; // cônes : pas un choc
      hitObstacle = true;
    });
    const lost = car.lastSpeedBeforeStep - car.speed;
    if (hitVehicle >= 0) {
      // choc avec une voiture de la circulation ou de la police
      const rel = this.city.playerHit(hitVehicle, lost) || 0;
      if (rel > 4) {
        const intensity = Math.min(1, rel / 30);
        this.drift.crash();
        this.effects.sparks(car.currPos, intensity);
        this.audio.play('crash', { volume: 0.35 + intensity * 0.6, rate: 0.9 });
        this.cameraRig.addTrauma(0.2 + intensity * 0.45);
        this.input.rumble(180, 0.6 * intensity, 0.3 * intensity);
      }
    }
    if (hitObstacle && lost > PHYSICS.crashSpeedThreshold) {
      const intensity = Math.min(1, lost / 25);
      this.drift.crash();
      this.effects.sparks(car.currPos, intensity);
      this.audio.play('crash', { volume: 0.4 + intensity * 0.6 });
      this.cameraRig.addTrauma(0.25 + intensity * 0.5);
      this.input.rumble(180, 0.6 * intensity, 0.3 * intensity);
    }
  }

  /**
   * Fait avancer le jeu de `seconds` secondes avec une commande donnée, image par image
   * (tests automatiques et bots de QA, Game Forge · threejs-qa-release).
   * `input` peut être une fonction (temps) → commande.
   */
  simulate(seconds, input) {
    const dt = PHYSICS.fixedStep;
    const saved = { ...this.input.state };
    for (let t = 0; t < seconds; t += dt) {
      // la commande est posée juste avant le pas de physique qui la lit
      this.input.state = { ...saved, ...(typeof input === 'function' ? input(t, this) : input) };
      this.loop.fixedUpdate(dt);
      this.loop.frameUpdate(dt, 1);
    }
    Object.assign(this.input.state, saved);
  }

  respawn() {
    const p = this.race.active ? this.race.respawnPoint() : this.world.respawnPoint(this.carPhysics.currPos);
    this.carPhysics.place(p.x, p.y + this.carPhysics.rideHeight + 0.3, p.z, p.dx, p.dz);
    this.cameraRig.snap();
    this.drift.crash();
    this.effects.lastPoints = [null, null, null, null];
    this.stunts.reset();
  }
}
