// Physique de la voiture : un corps rigide Rapier porté par 4 roues à suspension par rayons.
// Chaque roue lance un rayon vers le sol ; la compression donne la force du ressort et de
// l'amortisseur, puis on calcule l'adhérence longitudinale et latérale (avant et arrière séparées).
// Le drift est arcade : le frein à main fait décrocher l'arrière, l'accélérateur et le
// contre-braquage tiennent la glisse, une petite assistance empêche la toupie.

import * as THREE from 'three';
import { PHYSICS, SURFACES } from '../config/settings.js';
import { statsToPhysics } from '../config/cars.js';
import { SUSPENSION_LEVELS } from '../config/upgrades.js';
import { clamp, lerp, smoothstep } from '../utils/math.js';

/** Groupes de collision (bits). */
export const GROUPS = {
  TERRAIN: 1,
  ROAD: 2,
  OBSTACLE: 4,
  CAR: 8,
  CONE: 16,
  VEHICLE: 32, // voitures de l'IA (circulation, police)
};
/** Encode les groupes Rapier : 16 bits d'appartenance, 16 bits de filtre. */
export const groups = (member, filter) => ((member & 0xffff) << 16) | (filter & 0xffff);

const WHEEL_RAY_GROUPS = groups(0xffff, GROUPS.TERRAIN | GROUPS.ROAD | GROUPS.OBSTACLE);

/** Réglages communs à toutes les voitures (le caractère vient des stats). */
const TUNING = {
  suspensionRest: 0.42, // longueur libre de la suspension (m)
  staticCompression: 0.42, // part de la course comprimée à l'arrêt
  dampingRatio: 0.38,
  antiRoll: 9000, // N/m d'écart de compression entre gauche et droite
  brakeDecel: 11.5, // m/s² au freinage maximal
  handbrakeDecel: 5.5,
  reverseSpeed: 12, // m/s
  rollResistance: 0.012,
  aeroDrag: 0.3, // N/(m/s)²
  airControlDelay: 0.12, // s en l'air avant que le pilote puisse orienter la voiture
  airControlAccel: 7.5, // rad/s² d'accélération angulaire en l'air
  airControlMaxSpin: 6.5, // rad/s maximum
  airSpinDamping: 1.6, // amortissement de la rotation en l'air sans commande (1/s)
  nitroAccel: 7, // m/s² de poussée supplémentaire
  nitroTopSpeed: 1.22, // vitesse de pointe multipliée sous nitro…
  nitroMaxSpeed: 68, // …sans dépasser cette vitesse (m/s), sous le plafond vérifié par le serveur
  nitroDuration: 3.5, // s pour vider une jauge pleine
  nitroRefill: 1 / 40, // jauge par seconde en roulant
  nitroDriftRefill: 0.1, // en plus, par seconde de drift
  nitroAirRefill: 0.06, // en plus, par seconde en l'air
  downforce: 1.6, // N/(m/s)²
  lateralStiffness: 0.92, // part de la glisse latérale annulée par pas (1 = rail)
  frontGripBias: 1.06,
  rearGripBias: 1.0,
  handbrakeRearGrip: 0.3,
  steerMaxLow: 0.62, // rad, braquage maximal à basse vitesse
  steerMaxHigh: 0.15, // rad, braquage maximal à pleine vitesse
  steerCounterMax: 0.58, // rad, contre-braquage autorisé en drift
  steerRate: 9, // rapidité du volant
  steerReturnRate: 13,
  driftEnterAngle: 0.24, // rad (≈ 14°)
  driftExitAngle: 0.1, // rad (≈ 6°)
  driftMinSpeed: 8, // m/s
  driftMaxAngle: 0.95, // rad (≈ 54°) au-delà, l'assistance redresse
  // Pneus : l'adhérence latérale monte avec l'angle de glisse jusqu'à un pic, puis redescend
  // doucement (pneu qui glisse) — au lieu d'un « rail » qui décroche d'un coup
  peakSlipFront: 0.13, // rad (≈ 7,5°)
  peakSlipRear: 0.11, // rad : l'arrière atteint son pic un peu avant (comportement sain)
  slideGripFront: 0.86, // adhérence restante de l'avant en glisse franche (sous-virage : sûr)
  slideGripRear: 0.72, // l'arrière, seulement en drift ou au frein à main
  // Aide à la stabilité (hors drift) : la voiture ne tourne pas plus vite que ce que demande le volant
  stabilityGain: 7, // 1/s
  stabilityMargin: 0.18, // rad/s de lacet en plus toléré
  // Drift piloté : le volant règle l'angle de glisse visé
  driftBaseAngle: 0.42, // rad (≈ 24°) volant au centre
  driftSteerAngle: 0.42, // rad en plus en braquant vers l'intérieur (contre-braquer à fond : on se redresse)
  driftKp: 34, // rappel vers l'angle visé (1/s²)
  driftKd: 8, // amortissement (1/s)
  driftCarve: 1.25, // vitesse à laquelle la trajectoire suit le nez en glisse (1/s)
  gearCount: 6,
  shiftTime: 0.12, // coupure de couple au passage de rapport (s)
  idleRpm: 950,
  maxRpm: 7400,
  rollCenterLift: 0.28, // point d'application latéral rehaussé : limite le roulis
};

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _wf = new THREE.Vector3();
const _wr = new THREE.Vector3();
const _n = new THREE.Vector3();
const _p = new THREE.Vector3();
const _vel = new THREE.Vector3();
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const SLOPE_COS = Math.cos((PHYSICS.maxClimbAngleDeg * Math.PI) / 180);

export class CarPhysics {
  /**
   * @param {object} RAPIER  module Rapier initialisé
   * @param {object} world  RAPIER.World
   * @param {object} car  définition de la voiture (config/cars.js)
   * @param {object} stats  stats effectives (améliorations comprises)
   * @param {number} suspensionLevel  niveau d'amélioration de la suspension (0 à 3)
   * @param {object} env  { surfaceAt(x, z), roadColliders:Set<number> }
   */
  constructor(RAPIER, world, car, stats, suspensionLevel, env, opts = {}) {
    this.RAPIER = RAPIER;
    // groupes de collision de la caisse : joueur par défaut, ou voiture de l'IA
    this.member = opts.member ?? GROUPS.CAR;
    this.filter = opts.filter ?? GROUPS.TERRAIN | GROUPS.ROAD | GROUPS.OBSTACLE | GROUPS.CONE | GROUPS.VEHICLE;
    this.world = world;
    this.env = env;
    this.car = car;
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.body = null;
    this.collider = null;
    this.configure(car, stats, suspensionLevel);
    this.reset();
  }

  /** (Re)calcule les grandeurs physiques à partir de la voiture et de ses améliorations. */
  configure(car, stats, suspensionLevel = 0) {
    this.car = car;
    this.stats = stats;
    this.p = statsToPhysics(stats);
    const susp = SUSPENSION_LEVELS[clamp(suspensionLevel, 0, 3)];
    this.susp = susp;
    const b = car.body;
    this.mass = car.mass;
    this.wheelRadius = b.wheelRadius;
    this.rest = TUNING.suspensionRest;
    const perWheel = (this.mass * 9.81) / 4;
    this.springK = (perWheel / (this.rest * TUNING.staticCompression)) * susp.stiffness;
    this.damperC = 2 * TUNING.dampingRatio * Math.sqrt(this.springK * (this.mass / 4)) * susp.damping;
    this.antiRollK = TUNING.antiRoll * susp.antiRoll;
    const hw = b.track / 2;
    const hl = b.wheelBase / 2;
    // Roues : avant vers -Z (repère de la voiture), droite vers +X
    this.wheels = [
      { id: 'fl', front: true, left: true, mount: new THREE.Vector3(-hw, 0, -hl) },
      { id: 'fr', front: true, left: false, mount: new THREE.Vector3(hw, 0, -hl) },
      { id: 'rl', front: false, left: true, mount: new THREE.Vector3(-hw, 0, hl) },
      { id: 'rr', front: false, left: false, mount: new THREE.Vector3(hw, 0, hl) },
    ].map((w) => ({
      ...w,
      driven: car.drive === 'awd' ? true : car.drive === 'fwd' ? w.front : !w.front,
      grounded: false,
      compression: 0,
      prevCompression: 0,
      load: 0,
      contact: new THREE.Vector3(),
      normal: new THREE.Vector3(0, 1, 0),
      surface: 'road',
      slip: 0, // vitesse de glisse latérale (m/s)
      spin: 0, // rotation visuelle de la roue (rad)
      steer: 0,
      suspensionLength: this.rest,
    }));
    if (this.body) this._createCollider();
  }

  _createCollider() {
    const R = this.RAPIER;
    if (this.collider) this.world.removeCollider(this.collider, false);
    const b = this.car.body;
    const hx = b.width * 0.46;
    const hy = Math.max(0.3, b.height * 0.26);
    const hz = b.length * 0.47;
    // Inerties : roulis renforcé pour une voiture arcade difficile à retourner
    const m = this.mass;
    const ix = (m * ((2 * hy) ** 2 + (2 * hz) ** 2)) / 12;
    const iy = (m * ((2 * hx) ** 2 + (2 * hz) ** 2)) / 12;
    const iz = ((m * ((2 * hx) ** 2 + (2 * hy) ** 2)) / 12) * 2.6;
    const desc = R.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(0, hy * 0.55, 0)
      .setMassProperties(m, { x: 0, y: -0.22, z: 0 }, { x: ix, y: iy, z: iz }, { x: 0, y: 0, z: 0, w: 1 })
      .setFriction(0.12)
      .setRestitution(0.08)
      .setCollisionGroups(groups(this.member, this.filter))
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    this.collider = this.world.createCollider(desc, this.body);
    this.halfExtents = { x: hx, y: hy, z: hz };
  }

  /** Remet la voiture dans son état initial (sans la déplacer). */
  reset() {
    const R = this.RAPIER;
    if (!this.body) {
      const desc = R.RigidBodyDesc.dynamic()
        .setLinearDamping(0)
        .setAngularDamping(0.35)
        .setCcdEnabled(true)
        .setCanSleep(false);
      this.body = this.world.createRigidBody(desc);
      this._createCollider();
    }
    this.steer = 0;
    this.gear = 1;
    this.shiftTimer = 0;
    this.rpm = TUNING.idleRpm;
    this.drifting = false;
    this.driftAngle = 0;
    this.driftExitTimer = 0;
    this.flipTimer = 0;
    this.airTime = 0;
    this.nitro = 1; // jauge de nitro (0 à 1), pleine au départ
    this.nitroOn = false;
    this.groundedCount = 0;
    this.speed = 0;
    this.forwardSpeed = 0;
    this.offroad = 0;
    this.slopeSliding = false;
    this.prevPos = new THREE.Vector3();
    this.prevQuat = new THREE.Quaternion();
    this.currPos = new THREE.Vector3();
    this.currQuat = new THREE.Quaternion();
    this.lastSpeedBeforeStep = 0;
    this.events = { flipped: false, landed: 0, shifted: 0, nitro: 0 };
    for (const w of this.wheels) {
      w.grounded = false;
      w.compression = 0;
      w.prevCompression = 0;
      w.slip = 0;
    }
  }

  /**
   * Place la voiture : position (x, y, z) et direction (dx, dz) vers laquelle pointe le capot.
   * La vitesse est remise à zéro.
   */
  place(x, y, z, dx, dz) {
    const yaw = Math.atan2(-dx, -dz); // le capot pointe vers -Z dans le repère de la voiture
    _q.setFromAxisAngle(WORLD_UP, yaw);
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.currPos.set(x, y, z);
    this.prevPos.copy(this.currPos);
    this.currQuat.copy(_q);
    this.prevQuat.copy(_q);
    this.steer = 0;
    this.drifting = false;
    this.flipTimer = 0;
    for (const w of this.wheels) {
      w.compression = 0;
      w.prevCompression = 0;
    }
  }

  /** Hauteur de la caisse au repos au-dessus du sol (pour placer la voiture). */
  get rideHeight() {
    return this.rest * (1 - TUNING.staticCompression) + this.wheelRadius;
  }

  /** Direction du capot (vecteur unitaire horizontal). */
  heading(out = new THREE.Vector3()) {
    out.set(0, 0, -1).applyQuaternion(this.currQuat);
    out.y = 0;
    return out.normalize();
  }

  /**
   * Un pas de simulation (appelé avant world.step()).
   * @param {number} dt
   * @param {{throttle:number, brake:number, steer:number, handbrake:boolean}} input
   */
  step(dt, input) {
    const body = this.body;
    const t = body.translation();
    const r = body.rotation();
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    _q.set(r.x, r.y, r.z, r.w);
    _right.set(1, 0, 0).applyQuaternion(_q);
    _up.set(0, 1, 0).applyQuaternion(_q);
    _fwd.set(0, 0, -1).applyQuaternion(_q);
    const lv = body.linvel();
    _vel.set(lv.x, lv.y, lv.z);
    this.lastSpeedBeforeStep = Math.hypot(lv.x, lv.z);
    const forwardSpeed = _vel.dot(_fwd);
    const lateralSpeed = _vel.dot(_right);
    const speed = Math.hypot(lv.x, lv.z);
    this.speed = speed;
    this.forwardSpeed = forwardSpeed;

    // --- Volant : braquage maximal réduit avec la vitesse, contre-braquage permis en drift
    const speed01 = clamp(speed / (this.p.topSpeed * 0.85), 0, 1);
    let maxSteer = lerp(TUNING.steerMaxLow, TUNING.steerMaxHigh, Math.pow(speed01, 0.8));
    if (this.drifting) maxSteer = Math.max(maxSteer, TUNING.steerCounterMax);
    else if (Math.abs(this.steer) > maxSteer) this.steer = lerp(this.steer, Math.sign(this.steer) * maxSteer, 1 - Math.exp(-10 * dt));
    const target = input.steer * maxSteer;
    const rate = Math.abs(target) < Math.abs(this.steer) ? TUNING.steerReturnRate : TUNING.steerRate;
    this.steer = lerp(this.steer, target, 1 - Math.exp(-rate * dt));

    // --- Moteur et boîte de vitesses
    const top = this.p.topSpeed;
    const ratio = clamp(Math.abs(forwardSpeed) / top, 0, 1.1);
    const gearEdges = [0, 0.16, 0.3, 0.45, 0.61, 0.79, 1.2];
    // Boîte avec hystérésis : on monte au seuil, on ne redescend que nettement en dessous
    let gear = Math.max(1, this.gear);
    while (gear < TUNING.gearCount && ratio > gearEdges[gear]) gear++;
    while (gear > 1 && ratio < gearEdges[gear - 1] - 0.06) gear--;
    if (forwardSpeed < -0.5) gear = -1;
    if (gear > this.gear && this.gear > 0) {
      this.shiftTimer = TUNING.shiftTime;
      this.events.shifted++;
    }
    this.gear = gear;
    const g = Math.max(1, gear);
    const inGear = clamp((ratio - gearEdges[g - 1]) / (gearEdges[g] - gearEdges[g - 1]), 0, 1);
    const targetRpm =
      gear === -1
        ? TUNING.idleRpm + (Math.abs(forwardSpeed) / TUNING.reverseSpeed) * 4000
        : TUNING.idleRpm + (0.18 + 0.82 * inGear) * (TUNING.maxRpm - TUNING.idleRpm) * (this.groundedCount ? 1 : 0.9);
    const freeRev = input.throttle * (this.groundedCount ? 0 : 1) * 2500;
    this.rpm = lerp(this.rpm, Math.min(TUNING.maxRpm, Math.max(targetRpm, TUNING.idleRpm + freeRev * 0.6) + (this.drifting ? 600 * input.throttle : 0)), 1 - Math.exp(-12 * dt));
    if (this.shiftTimer > 0) this.shiftTimer -= dt;

    let driveForce = 0;
    let brakeForce = 0;
    const accelForce = this.mass * this.p.accel;
    if (input.throttle > 0.01) {
      if (forwardSpeed > -1 || input.brake < 0.01) {
        const curve = Math.max(0, 1 - Math.pow(clamp(forwardSpeed / top, 0, 1), 3.2));
        driveForce = accelForce * input.throttle * curve * (this.shiftTimer > 0 ? 0.35 : 1);
        if (forwardSpeed < -1) brakeForce += this.mass * TUNING.brakeDecel * input.throttle; // freine la marche arrière
      }
    }
    if (input.brake > 0.01) {
      if (forwardSpeed > 1) {
        brakeForce += this.mass * TUNING.brakeDecel * input.brake;
      } else if (input.throttle < 0.01) {
        // marche arrière
        const curve = Math.max(0, 1 - Math.pow(clamp(-forwardSpeed / TUNING.reverseSpeed, 0, 1), 2));
        driveForce = -accelForce * 0.55 * input.brake * curve;
      }
    }

    // --- Suspension par rayons
    const R = this.RAPIER;
    let grounded = 0;
    let offroad = 0;
    let slopeSliding = false;
    const comps = {};
    for (const w of this.wheels) {
      _p.copy(w.mount).applyQuaternion(_q).add(_v.set(t.x, t.y, t.z));
      this.ray.origin = { x: _p.x, y: _p.y, z: _p.z };
      this.ray.dir = { x: -_up.x, y: -_up.y, z: -_up.z };
      const maxLen = this.rest + this.wheelRadius;
      const hit = this.world.castRayAndGetNormal(this.ray, maxLen, true, undefined, WHEEL_RAY_GROUPS, undefined, body);
      w.prevCompression = w.compression;
      if (hit) {
        const toi = hit.timeOfImpact;
        w.grounded = true;
        w.compression = clamp(maxLen - toi, 0, this.rest);
        w.contact.set(_p.x - _up.x * toi, _p.y - _up.y * toi, _p.z - _up.z * toi);
        w.normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
        w.suspensionLength = toi - this.wheelRadius;
        const handle = hit.collider.handle;
        if (this.env.roadColliders.has(handle)) w.surface = 'road';
        else if (this.env.isTerrain ? this.env.isTerrain(handle) : this.env.terrainHandle === handle) w.surface = this.env.surfaceAt(w.contact.x, w.contact.z);
        else w.surface = 'road'; // toits, rochers plats, ponts : surface dure
        if (w.surface !== 'road') offroad++;
        grounded++;
      } else {
        w.grounded = false;
        w.compression = 0;
        w.suspensionLength = this.rest;
      }
      comps[w.id] = w.compression;
    }
    this.groundedCount = grounded;
    this.offroad = grounded ? offroad / grounded : 0;

    // Forces de suspension + anti-roulis
    const antiFront = (comps.fl - comps.fr) * this.antiRollK;
    const antiRear = (comps.rl - comps.rr) * this.antiRollK;
    for (const w of this.wheels) {
      if (!w.grounded) {
        w.load = 0;
        continue;
      }
      const compVel = (w.compression - w.prevCompression) / dt;
      let f = this.springK * w.compression + this.damperC * compVel;
      const anti = w.front ? antiFront : antiRear;
      f += w.left ? anti : -anti;
      f = Math.max(0, f);
      w.load = f;
      _v.copy(_up).multiplyScalar(f * dt);
      body.applyImpulseAtPoint({ x: _v.x, y: _v.y, z: _v.z }, { x: w.contact.x, y: w.contact.y, z: w.contact.z }, true);
    }

    // --- Détection du drift (angle de glisse du véhicule)
    const slipAngle = Math.atan2(lateralSpeed, Math.max(Math.abs(forwardSpeed), 0.5));
    this.driftAngle = slipAngle;
    const wantsDrift =
      grounded >= 2 &&
      speed > TUNING.driftMinSpeed &&
      forwardSpeed > 0 &&
      // on entre en drift volontairement (frein à main + volant), ou si la voiture est déjà
      // franchement en travers (choc, herbe) : l'aide reprend alors la main pour la rattraper
      (Math.abs(slipAngle) > 0.5 || (input.handbrake && Math.abs(input.steer) > 0.25 && speed > 11));
    if (!this.drifting && wantsDrift) {
      this.drifting = true;
      this.driftExitTimer = 0;
      this.driftTime = 0;
      // côté du drift, fixé à l'entrée (sinon un contre-braquage ferait repartir de l'autre côté)
      this.driftSide = Math.abs(slipAngle) > 0.08 ? Math.sign(slipAngle) : -Math.sign(input.steer) || 1;
    } else if (this.drifting) {
      this.driftTime += dt;
      const settled = this.driftTime > 0.7 && !input.handbrake; // laisse le temps au coup de frein à main
      const straight = settled && slipAngle * this.driftSide < TUNING.driftExitAngle;
      const exiting = straight || speed < TUNING.driftMinSpeed * 0.7 || forwardSpeed < 0 || grounded < 2;
      this.driftExitTimer = exiting ? this.driftExitTimer + dt : 0;
      if (this.driftExitTimer > (straight ? 0.08 : 0.3)) this.drifting = false;
    }

    // --- Adhérence des pneus
    // arrière « libre » en drift, qui se raffermit en ~0,45 s une fois le drift fini
    const looseTarget = this.drifting || input.handbrake ? 1 : 0;
    this.looseRear = looseTarget > (this.looseRear || 0) ? 1 : Math.max(0, (this.looseRear || 0) - dt / 0.45);
    const massShare = this.mass / Math.max(grounded, 1);
    const driveWheels = this.wheels.filter((w) => w.driven && w.grounded);
    const driveShareCount = driveWheels.length;
    for (const w of this.wheels) {
      w.steer = w.front ? this.steer : 0;
      if (!w.grounded) {
        w.slip = 0;
        w.spin += (forwardSpeed / this.wheelRadius) * dt;
        continue;
      }
      const surf = SURFACES[w.surface] || SURFACES.road;
      _n.copy(w.normal);
      // direction de la roue (braquée pour l'avant), projetée sur le sol
      _wf.copy(_fwd);
      if (w.front && Math.abs(this.steer) > 1e-4) _wf.applyAxisAngle(_up, -this.steer);
      _wf.addScaledVector(_n, -_wf.dot(_n)).normalize();
      _wr.crossVectors(_wf, _n).normalize();
      const pv = body.velocityAtPoint({ x: w.contact.x, y: w.contact.y, z: w.contact.z });
      _v2.set(pv.x, pv.y, pv.z);
      const vLong = _v2.dot(_wf);
      const vLat = _v2.dot(_wr);
      w.spin += (vLong / this.wheelRadius) * dt;

      // Coefficient d'adhérence de la roue
      let mu = this.p.grip * surf.grip * (w.front ? TUNING.frontGripBias : TUNING.rearGripBias);
      if (!w.front) {
        if (input.handbrake) mu *= TUNING.handbrakeRearGrip;
        else if (this.looseRear > 0) {
          // l'arrière ne reste glissant que tant que la voiture est vraiment en travers ; en
          // sortie de drift l'adhérence revient progressivement (pas de coup de raquette)
          const slide = Math.max(smoothstep(TUNING.driftExitAngle, 0.38, Math.abs(slipAngle)), this.drifting ? 0 : 0.6);
          mu *= lerp(1, this.p.driftRearGrip * (1 - 0.22 * input.throttle), slide * this.looseRear);
        }
      }
      // Pente trop raide : la roue ne tient plus, la voiture glisse
      const steep = _n.dot(WORLD_UP) < SLOPE_COS;
      if (steep) {
        mu *= 0.07 / this.susp.slopeGrip;
        slopeSliding = true;
      }
      const maxImpulse = mu * w.load * dt;

      // Longitudinal : moteur, freins, frein à main, résistances
      let fLong = 0;
      if (w.driven && driveShareCount > 0 && !steep) {
        const share = this.car.drive === 'awd' ? (w.front ? 0.4 : 0.6) * (4 / Math.max(driveShareCount, 1)) * 0.5 : 1 / driveShareCount;
        fLong += driveForce * share;
      }
      const sgn = Math.sign(vLong) || 0;
      fLong -= sgn * (brakeForce / 4) * (w.front ? 1.2 : 0.8);
      if (input.handbrake && !w.front) fLong -= sgn * this.mass * TUNING.handbrakeDecel * 0.5;
      fLong -= vLong * this.mass * 0.25 * (TUNING.rollResistance + surf.drag * 0.05);
      if (input.throttle < 0.01 && input.brake < 0.01) fLong -= sgn * this.mass * 0.35 * 0.25; // frein moteur léger
      let jLong = fLong * dt;
      // évite d'inverser le sens par le freinage
      if (brakeForce > 0 && Math.abs(jLong) > Math.abs(vLong) * massShare && Math.sign(jLong) !== Math.sign(vLong)) {
        jLong = -vLong * massShare;
      }

      // Latéral : courbe de pneu selon l'angle de glisse (linéaire jusqu'au pic, puis légère baisse),
      // sans jamais dépasser ce qui annulerait la glisse en un pas (stable à basse vitesse)
      const alpha = Math.atan2(Math.abs(vLat), Math.max(Math.abs(vLong), 2.5));
      const peak = w.front ? TUNING.peakSlipFront : TUNING.peakSlipRear;
      // hors drift, l'arrière ne décroche pas au-delà du pic : la voiture sous-vire plutôt que de partir
      const fall = w.front ? TUNING.slideGripFront : input.handbrake ? TUNING.slideGripRear : lerp(1, TUNING.slideGripRear, this.looseRear);
      const curve = alpha < peak ? alpha / peak : lerp(1, fall, smoothstep(peak, peak * 4, alpha));
      const cancel = Math.abs(vLat) * massShare * TUNING.lateralStiffness;
      let jLat = -Math.sign(vLat) * Math.min(cancel, maxImpulse * curve);

      // Cercle de friction : longitudinal + latéral ne dépassent pas l'adhérence
      const total = Math.hypot(jLong, jLat);
      if (total > maxImpulse && total > 0) {
        const k = maxImpulse / total;
        // l'accélération des roues motrices arrière « mange » l'adhérence latérale (survirage de puissance)
        jLat *= k;
        jLong *= Math.max(k, w.driven && !w.front && this.drifting ? 0.75 : k);
      }
      w.slip = Math.abs(vLat) + (input.handbrake && !w.front ? Math.abs(vLong) * 0.4 : 0);

      _v.copy(_wf).multiplyScalar(jLong).addScaledVector(_wr, jLat);
      // point d'application rehaussé vers le centre de gravité pour limiter le roulis
      _p.copy(w.contact).addScaledVector(_up, TUNING.rollCenterLift + w.compression);
      body.applyImpulseAtPoint({ x: _v.x, y: _v.y, z: _v.z }, { x: _p.x, y: _p.y, z: _p.z }, true);
    }
    this.slopeSliding = slopeSliding;

    // --- Assistance de drift (arcade) : contrôle de l'angle au volant et à l'accélérateur
    const av = body.angvel();
    const yawRate = av.x * _up.x + av.y * _up.y + av.z * _up.z;
    const iy = (this.mass * ((this.halfExtents.x * 2) ** 2 + (this.halfExtents.z * 2) ** 2)) / 12;
    const slipRate = (slipAngle - (this._prevSlip ?? slipAngle)) / dt;
    this._prevSlip = slipAngle;
    let yawAcc = 0; // accélération de lacet ajoutée par les aides (rad/s²)
    if (this.drifting && grounded >= 2) {
      // Drift piloté par l'angle : le volant règle l'angle de glisse visé (braquer vers l'intérieur
      // = plus de travers, contre-braquer = on se redresse, lâcher les gaz = on se redresse aussi),
      // l'aide amène la voiture à cet angle sans à-coups.
      // β > 0 : la voiture glisse vers sa droite (le nez est tourné vers la gauche).
      const side = this.driftSide;
      const into = -input.steer * side; // +1 vers l'intérieur du virage, -1 contre-braquage
      let want = TUNING.driftBaseAngle + into * TUNING.driftSteerAngle;
      want *= lerp(0.25, 1, clamp(input.throttle * 1.4, 0, 1));
      if (input.handbrake) want = Math.max(want, 0.35);
      want = clamp(want, 0, TUNING.driftMaxAngle);
      const assist = 0.75 + 0.25 * this.p.driftAssist;
      yawAcc = (TUNING.driftKp * (side * want - slipAngle) - TUNING.driftKd * slipRate) * assist;
      // la trajectoire suit le nez : la voiture tourne vraiment en glissant (sinon elle part tout droit)
      // (vitesse relue : elle inclut déjà les forces des pneus et de la suspension de ce pas)
      const cv = body.linvel();
      if (Math.hypot(cv.x, cv.z) > 1) {
        const turn = clamp(slipAngle * TUNING.driftCarve * dt, -0.05, 0.05);
        const c = Math.cos(turn);
        const sn = Math.sin(turn);
        body.setLinvel({ x: cv.x * c + cv.z * sn, y: cv.y, z: -cv.x * sn + cv.z * c }, true);
      }
      // garde de la vitesse en glisse (drift plus long avec le kit drift)
      const keep = this.mass * 3.2 * this.p.driftSpeedKeep * input.throttle * dt;
      _v.set(lv.x, 0, lv.z).normalize().multiplyScalar(keep);
      body.applyImpulse({ x: _v.x, y: 0, z: _v.z }, true);
    } else if (grounded >= 2 && !input.handbrake && forwardSpeed > 4) {
      // Aide à la stabilité : hors drift, la voiture ne pivote pas plus vite que ne le demande le
      // volant, et l'angle de glisse reste modéré (pas de tête-à-queue surprise)
      const wb = this.car.body.wheelBase;
      // lacet demandé par le volant, plafonné par ce que les pneus peuvent tenir (≈ μ·g / v)
      const gripYaw = (this.p.grip * 9.81 * 1.15) / Math.max(speed, 1);
      const asked = clamp((-forwardSpeed * Math.tan(this.steer)) / wb, -gripYaw, gripYaw);
      const limit = Math.abs(asked) + TUNING.stabilityMargin;
      const excess = Math.abs(yawRate) > limit ? yawRate - Math.sign(yawRate) * limit : 0;
      const slipExcess = Math.max(0, Math.abs(slipAngle) - 0.12) * Math.sign(slipAngle);
      // β > 0 se corrige en tournant le nez vers la droite (lacet négatif)
      yawAcc = -excess * TUNING.stabilityGain - slipExcess * 14 - slipRate * (Math.abs(slipAngle) > 0.08 ? 2.5 : 0);
    }
    if (yawAcc) {
      const dw = clamp(yawAcc, -30, 30) * dt;
      const w = body.angvel();
      body.setAngvel({ x: w.x + _up.x * dw, y: w.y + _up.y * dw, z: w.z + _up.z * dw }, true);
    }

    // --- Nitro : poussée dans l'axe tant que la touche est tenue et qu'il reste de la jauge
    const wantNitro = Boolean(input.nitro) && this.nitro > 0.01 && forwardSpeed > -1;
    if (wantNitro && !this.nitroOn) this.events.nitro++;
    this.nitroOn = wantNitro;
    if (wantNitro) {
      this.nitro = Math.max(0, this.nitro - dt / TUNING.nitroDuration);
      if (grounded > 0) {
        const topN = Math.min(this.p.topSpeed * TUNING.nitroTopSpeed, TUNING.nitroMaxSpeed);
        const curveN = Math.max(0, 1 - Math.pow(clamp(forwardSpeed / topN, 0, 1), 4));
        const push = this.mass * TUNING.nitroAccel * curveN * dt;
        body.applyImpulse({ x: _fwd.x * push, y: 0, z: _fwd.z * push }, true);
      }
    } else {
      const refill = TUNING.nitroRefill * (speed > 3 ? 1 : 0.4) + (this.drifting ? TUNING.nitroDriftRefill : 0) + (grounded === 0 ? TUNING.nitroAirRefill : 0);
      this.nitro = Math.min(1, this.nitro + refill * dt);
    }

    // --- Appui aérodynamique et traînée
    if (grounded > 0) {
      const down = TUNING.downforce * speed * speed * dt;
      body.applyImpulse({ x: -_up.x * down, y: -_up.y * down, z: -_up.z * down }, true);
    }
    const drag = TUNING.aeroDrag * speed * dt;
    body.applyImpulse({ x: -lv.x * drag, y: 0, z: -lv.z * drag }, true);

    // --- En l'air : contrôle de l'orientation (cascades), sinon stabilisation douce
    //   Z / gâchette droite : piqué (salto avant) ; S / gâchette gauche : cabré (salto arrière)
    //   Q / D : rotation à plat ; frein à main + Q / D : tonneau
    //   Une commande déjà tenue au décollage (accélérateur sur la rampe) ne compte qu'une fois relâchée.
    if (grounded === 0) {
      if (this.airTime === 0) this._airLatch = { pitch: Math.abs(input.throttle - input.brake) > 0.1, steer: Math.abs(input.steer) > 0.1 };
      this.airTime += dt;
      const latch = this._airLatch;
      if (latch.pitch && Math.abs(input.throttle - input.brake) < 0.1) latch.pitch = false;
      if (latch.steer && Math.abs(input.steer) < 0.1) latch.steer = false;
      const ctrl = this.airTime > TUNING.airControlDelay;
      const pitchIn = ctrl && !latch.pitch ? input.throttle - input.brake : 0;
      const steerIn = ctrl && !latch.steer ? input.steer : 0;
      if (pitchIn || steerIn) {
        const w = body.angvel();
        const a = TUNING.airControlAccel * dt;
        const roll = input.handbrake;
        // nez vers le bas = rotation négative autour de l'axe droit de la voiture
        let wx = w.x - _right.x * pitchIn * a;
        let wy = w.y - _right.y * pitchIn * a;
        let wz = w.z - _right.z * pitchIn * a;
        if (roll) {
          wx += _fwd.x * steerIn * a;
          wy += _fwd.y * steerIn * a;
          wz += _fwd.z * steerIn * a;
        } else {
          wx -= _up.x * steerIn * a;
          wy -= _up.y * steerIn * a;
          wz -= _up.z * steerIn * a;
        }
        const len = Math.hypot(wx, wy, wz);
        const k = len > TUNING.airControlMaxSpin ? TUNING.airControlMaxSpin / len : 1;
        body.setAngvel({ x: wx * k, y: wy * k, z: wz * k }, true);
      } else {
        if (ctrl) {
          // commandes relâchées : la rotation s'amortit (la voiture finit la figure sans tourner sans fin)
          const w = body.angvel();
          const k = Math.exp(-TUNING.airSpinDamping * dt);
          body.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true);
        }
        _v.crossVectors(_up, WORLD_UP).multiplyScalar(this.mass * 1.6 * dt);
        body.applyTorqueImpulse({ x: _v.x, y: _v.y, z: _v.z }, true);
      }
    } else {
      if (this.airTime > 0.35) this.events.landed = this.airTime;
      this.airTime = 0;
    }

    // --- Remise sur roues automatique après 2 s retournée
    const upDot = _up.dot(WORLD_UP);
    if (upDot < 0.35 && speed < 7) {
      this.flipTimer += dt;
      if (this.flipTimer >= PHYSICS.flipRecoverDelay) {
        this.flipTimer = 0;
        this.events.flipped = true;
        _fwd.y = 0;
        if (_fwd.lengthSq() < 1e-4) _fwd.set(0, 0, -1);
        _fwd.normalize();
        this.place(t.x, t.y + 1.6, t.z, _fwd.x, _fwd.z);
      }
    } else {
      this.flipTimer = 0;
    }
  }

  /** À appeler après world.step() : mémorise l'état pour l'interpolation du rendu. */
  afterStep() {
    const t = this.body.translation();
    const r = this.body.rotation();
    this.currPos.set(t.x, t.y, t.z);
    this.currQuat.set(r.x, r.y, r.z, r.w);
  }

  /** Position et orientation interpolées entre deux pas physiques. */
  interpolate(alpha, outPos, outQuat) {
    outPos.lerpVectors(this.prevPos, this.currPos, alpha);
    outQuat.slerpQuaternions(this.prevQuat, this.currQuat, alpha);
  }

  get speedKmh() {
    return this.speed * 3.6;
  }

  dispose() {
    if (this.body) this.world.removeRigidBody(this.body);
    this.body = null;
    this.collider = null;
  }
}
