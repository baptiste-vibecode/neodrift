// Rampes de saut et plaques d'accélération.
// - Quelques tremplins posés hors des routes (plaine de sable, ferme, zone industrielle) et une
//   rampe géante sur la rive sud du lac, précédée d'une plaque d'accélération, pour sauter le lac.
// - Le tablier est un profil courbe (l'angle passe de 3° à l'entrée à l'angle final au bord).
// - Collision : maillage triangulé fixe, groupe ROAD (les roues y ont la même adhérence que sur l'asphalte).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GROUPS, groups } from '../vehicle/CarPhysics.js';
import { RAMPS, rampProfile } from './rampData.js';

const SEGMENTS = 24;

function norm([x, z]) {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
}


const DECK = new THREE.Color('#3E3C44');
const SIDE = new THREE.Color('#D9D2C4');
const TRIM = new THREE.Color('#F26B3A');
const WHITE = new THREE.Color('#F1ECE2');
const STEEL = new THREE.Color('#5A5F6B');

export class Ramps {
  constructor(data) {
    this.data = data;
    this.group = new THREE.Group();
    this.group.name = 'ramps';
    this.colliderData = [];
    this.pads = [];
    this.lips = [];
    this.time = 0;
    for (const r of RAMPS) this._build(r);
    this._buildPads();
  }

  _build(r) {
    const data = this.data;
    const [dx, dz] = norm(r.dir);
    const px = -dz; // vers la droite
    const pz = dx;
    const base = data.heightAt(r.x, r.z) - 0.06;
    const prof = rampProfile(r);
    const hw = r.width / 2;
    const P = (s, lat, y) => new THREE.Vector3(r.x + dx * s + px * lat, y, r.z + dz * s + pz * lat);
    const ground = (s, lat) => {
      const p = P(s, lat, 0);
      return Math.min(data.heightAt(p.x, p.z), base) - 0.4;
    };

    // --- Collider : tablier + flancs + dos (maillage fermé sur les côtés)
    const verts = [];
    const idx = [];
    const add = (v) => {
      verts.push(v.x, v.y, v.z);
      return verts.length / 3 - 1;
    };
    const top = prof.map((p) => [add(P(p.s, -hw, base + p.y)), add(P(p.s, hw, base + p.y))]);
    const bot = prof.map((p) => [add(P(p.s, -hw, ground(p.s, -hw))), add(P(p.s, hw, ground(p.s, hw)))]);
    for (let i = 0; i < SEGMENTS; i++) {
      const [a, b] = top[i];
      const [c, d] = top[i + 1];
      idx.push(a, c, b, b, c, d); // tablier
      idx.push(bot[i][0], top[i + 1][0], top[i][0], bot[i][0], bot[i + 1][0], top[i + 1][0]); // flanc gauche
      idx.push(bot[i][1], top[i][1], top[i + 1][1], bot[i][1], top[i + 1][1], bot[i + 1][1]); // flanc droit
    }
    const L = SEGMENTS;
    idx.push(top[L][0], bot[L][0], top[L][1], top[L][1], bot[L][0], bot[L][1]); // dos
    // triangles écrits dans le sens horaire : on les retourne pour que les normales sortent du volume
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    this.colliderData.push({ vertices: new Float32Array(verts), indices: new Uint32Array(idx) });

    // --- Rendu
    const geos = [];
    const quad = (a, b, c, d, color) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d].flatMap((v) => [v.x, v.y, v.z]), 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(Array(6).fill(0).flatMap(() => [color.r, color.g, color.b]), 3));
      geos.push(g);
    };
    const lift = 0.02;
    for (let i = 0; i < SEGMENTS; i++) {
      const p0 = prof[i];
      const p1 = prof[i + 1];
      const y0 = base + p0.y;
      const y1 = base + p1.y;
      // tablier (asphalte) avec bandes latérales orange et blanches alternées
      quad(P(p0.s, -hw + 0.5, y0), P(p1.s, -hw + 0.5, y1), P(p1.s, hw - 0.5, y1), P(p0.s, hw - 0.5, y0), DECK);
      const stripe = i % 2 === 0 ? TRIM : WHITE;
      quad(P(p0.s, -hw, y0), P(p1.s, -hw, y1), P(p1.s, -hw + 0.5, y1), P(p0.s, -hw + 0.5, y0), stripe);
      quad(P(p0.s, hw - 0.5, y0), P(p1.s, hw - 0.5, y1), P(p1.s, hw, y1), P(p0.s, hw, y0), stripe);
      // flancs
      for (const side of [-1, 1]) {
        const lat = side * hw;
        const g0 = ground(p0.s, lat);
        const g1 = ground(p1.s, lat);
        const col = r.mega ? STEEL : SIDE;
        quad(P(p0.s, lat, g0), P(p1.s, lat, g1), P(p1.s, lat, y1 - 0.35), P(p0.s, lat, y0 - 0.35), col);
        quad(P(p0.s, lat, y0 - 0.35), P(p1.s, lat, y1 - 0.35), P(p1.s, lat, y1), P(p0.s, lat, y0), TRIM);
      }
      // flèches blanches au début du tablier
      if (i % 4 === 1 && i < SEGMENTS - 4) {
        const ym = (y0 + y1) / 2 + lift;
        const sm = (p0.s + p1.s) / 2;
        const g = new THREE.BufferGeometry();
        const a = P(sm + 1.2, 0, ym + Math.tan(p1.a) * 1.2);
        const b = P(sm - 0.6, -hw * 0.45, ym - Math.tan(p0.a) * 0.6);
        const c = P(sm - 0.6, hw * 0.45, ym - Math.tan(p0.a) * 0.6);
        g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c].flatMap((v) => [v.x, v.y, v.z]), 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute([WHITE, WHITE, WHITE].flatMap((k) => [k.r, k.g, k.b]), 3));
        geos.push(g);
      }
    }
    // dos de la rampe
    const pl = prof[SEGMENTS];
    quad(P(pl.s, hw, base + pl.y), P(pl.s, hw, ground(pl.s, hw)), P(pl.s, -hw, ground(pl.s, -hw)), P(pl.s, -hw, base + pl.y), r.mega ? STEEL : SIDE);
    // rampe géante : piliers et contreventements sous le tablier
    if (r.mega) {
      for (let i = 6; i <= SEGMENTS; i += 3) {
        const p = prof[i];
        for (const side of [-1, 1]) {
          const lat = side * (hw - 0.6);
          const c = P(p.s, lat, 0);
          const g = ground(p.s, lat);
          const h = base + p.y - g;
          const leg = new THREE.BoxGeometry(0.5, h, 0.5);
          leg.translate(c.x, g + h / 2, c.z);
          geos.push(paint(leg, STEEL));
        }
      }
      // panneau
      const sign = new THREE.BoxGeometry(r.width + 2, 1.4, 0.2);
      sign.rotateY(Math.atan2(dx, dz));
      const sp = P(-3, 0, base + 4.2);
      sign.translate(sp.x, sp.y, sp.z);
      geos.push(paint(sign, TRIM));
      for (const side of [-1, 1]) {
        const post = new THREE.BoxGeometry(0.25, 4.6, 0.25);
        const pp = P(-3, side * (r.width / 2 + 0.6), 0);
        post.translate(pp.x, base + 2.3, pp.z);
        geos.push(paint(post, STEEL));
      }
    }
    const merged = mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)));
    merged.computeVertexNormals();
    const mesh = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `ramp-${r.id}`;
    this.group.add(mesh);

    this.lips.push({ r, dx, dz, px, pz, hw });
    if (r.boost) {
      const b = r.boost;
      const s0 = -b.from - b.length;
      this.pads.push({ ramp: r, dx, dz, px, pz, x: r.x + dx * s0, z: r.z + dz * s0, length: b.length, width: r.width, speed: b.speed });
    }
  }

  _buildPads() {
    if (!this.pads.length) return;
    // texture de chevrons, défilante
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1D1F24';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#F26B3A';
    ctx.beginPath();
    ctx.moveTo(8, 50);
    ctx.lineTo(32, 18);
    ctx.lineTo(56, 50);
    ctx.lineTo(44, 50);
    ctx.lineTo(32, 34);
    ctx.lineTo(20, 50);
    ctx.closePath();
    ctx.fill();
    this.padTex = new THREE.CanvasTexture(c);
    this.padTex.colorSpace = THREE.SRGBColorSpace;
    this.padTex.wrapS = THREE.RepeatWrapping;
    this.padTex.wrapT = THREE.RepeatWrapping;
    const mat = new THREE.MeshBasicMaterial({ map: this.padTex, color: new THREE.Color(1.6, 1.6, 1.6), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3 });
    for (const pad of this.pads) {
      const pos = [];
      const uv = [];
      const n = 8;
      const hw = pad.width / 2;
      for (let i = 0; i <= n; i++) {
        const s = (i / n) * pad.length;
        for (const lat of [-hw, hw]) {
          const x = pad.x + pad.dx * s + pad.px * lat;
          const z = pad.z + pad.dz * s + pad.pz * lat;
          pos.push(x, this.data.heightAt(x, z) + 0.09, z);
          uv.push(lat < 0 ? 0 : pad.width / 4, s / 4); // pointe des chevrons vers la rampe
        }
      }
      const idx = [];
      for (let i = 0; i < n; i++) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      const mesh = new THREE.Mesh(g, mat);
      mesh.name = 'boost-pad';
      this.group.add(mesh);
    }
  }

  /**
   * Couloir d'élan : là où il passe sur une chaussée (plus haute que le terrain de quelques
   * dizaines de cm), une dalle en pente douce gomme la marche qui ferait décoller la voiture.
   */
  _aprons(RAPIER, world, roadHandles) {
    const out = [];
    // le monde physique n'a pas encore fait de pas : on interroge directement les colliders de route
    const roads = [...roadHandles].map((h) => world.getCollider(h)).filter(Boolean);
    const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    const SLOPE = 0.05;
    for (const r of RAMPS) {
      const [dx, dz] = norm(r.dir);
      const px = -dz;
      const pz = dx;
      const hw = r.width / 2 + 0.5;
      const n = Math.floor(r.runway) + 1;
      const S = (i) => -r.runway + i;
      const hs = [];
      const ts = [];
      for (let i = 0; i < n; i++) {
        let top = -Infinity;
        let terr = -Infinity;
        for (const lat of [-hw, 0, hw]) {
          const x = r.x + dx * S(i) + px * lat;
          const z = r.z + dz * S(i) + pz * lat;
          ray.origin = { x, y: 200, z };
          let hy = this.data.heightAt(x, z);
          for (const c of roads) {
            const toi = c.castRay(ray, 400, true);
            if (toi != null && toi >= 0) hy = Math.max(hy, 200 - toi);
          }
          top = Math.max(top, hy);
          terr = Math.max(terr, this.data.heightAt(x, z));
        }
        hs.push(top);
        ts.push(terr);
      }
      // surépaisseur de la chaussée sur le terrain, étalée en pente douce de part et d'autre
      const ex = hs.map((h, i) => Math.max(0, h - ts[i]));
      const lift = ex.map((_, i) => {
        let m = 0;
        for (let j = 0; j < n; j++) m = Math.max(m, ex[j] - Math.abs(i - j) * SLOPE);
        return m;
      });
      const env = lift.map((l, i) => ts[i] + l);
      const raised = lift.map((l) => l > 0.05);
      for (let i = 0; i < n; ) {
        if (!raised[i]) {
          i++;
          continue;
        }
        const i0 = Math.max(0, i - 1);
        while (i < n && raised[i]) i++;
        const i1 = Math.min(n - 1, i);
        out.push({ r, dx, dz, px, pz, hw, pts: env.slice(i0, i1 + 1).map((y, k) => ({ s: S(i0 + k), y: y + 0.01, road: ex[i0 + k] > 0.05 && lift[i0 + k] - ex[i0 + k] < 0.03 })) });
      }
    }
    return out;
  }

  /** Colliders fixes des rampes (groupe ROAD). Renvoie leurs identifiants. */
  createColliders(RAPIER, world, roadHandles = []) {
    const handles = [];
    const deck = new THREE.MeshLambertMaterial({ color: DECK, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const a of this._aprons(RAPIER, world, roadHandles)) {
      const verts = [];
      const idx = [];
      const geoPos = [];
      a.pts.forEach((p, k) => {
        for (const lat of [-a.hw, a.hw]) verts.push(a.r.x + a.dx * p.s + a.px * lat, p.y, a.r.z + a.dz * p.s + a.pz * lat);
        if (k) {
          const b = (k - 1) * 2;
          idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
          // rendu seulement hors de la chaussée (sinon le marquage de la route resterait caché)
          if (!(p.road && a.pts[k - 1].road)) for (const v of [b, b + 1, b + 2, b + 1, b + 3, b + 2]) geoPos.push(verts[v * 3], verts[v * 3 + 1], verts[v * 3 + 2]);
        }
      });
      const desc = RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(idx)).setCollisionGroups(groups(GROUPS.ROAD, 0xffff)).setFriction(1.0);
      handles.push(world.createCollider(desc).handle);
      if (geoPos.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(geoPos, 3));
        g.computeVertexNormals();
        const mesh = new THREE.Mesh(g, deck);
        mesh.receiveShadow = true;
        mesh.name = `apron-${a.r.id}`;
        this.group.add(mesh);
      }
    }
    for (const d of this.colliderData) {
      const desc = RAPIER.ColliderDesc.trimesh(d.vertices, d.indices, RAPIER.TriMeshFlags?.FIX_INTERNAL_EDGES).setCollisionGroups(groups(GROUPS.ROAD, 0xffff))
        // l'adhérence des roues vient des rayons de suspension : la caisse, elle, glisse sur le tablier
        // au lieu de freiner net quand les amortisseurs talonnent dans la courbe
        .setFriction(0)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
      handles.push(world.createCollider(desc).handle);
    }
    return handles;
  }

  /**
   * Plaques d'accélération : la voiture qui les franchit dans le bon sens est lancée à leur vitesse.
   * Renvoie true au moment où une plaque se déclenche.
   */
  fixedUpdate(car) {
    if (!car.body) return false;
    const t = car.body.translation();
    this._lipAssist(car, t);
    let fired = false;
    for (const pad of this.pads) {
      const rx = t.x - pad.x;
      const rz = t.z - pad.z;
      const along = rx * pad.dx + rz * pad.dz;
      const across = rx * pad.px + rz * pad.pz;
      const inside = along > -1 && along < pad.length + 1 && Math.abs(across) < pad.width / 2 + 0.5;
      // posée ou à peine au-dessus (la plaque marche aussi après une petite bosse)
      const low = t.y - this.data.heightAt(t.x, t.z) < 1.8;
      if (!inside || !low) {
        if (!inside) pad.active = false;
        continue;
      }
      const v = car.body.linvel();
      const fwd = v.x * pad.dx + v.z * pad.dz;
      if (fwd < 4) continue; // seulement dans le sens de la rampe
      // vitesse visée dans l'axe de la rampe, l'écart latéral est réduit pour viser le tablier
      const lat = v.x * pad.px + v.z * pad.pz;
      const sp = Math.max(fwd, pad.speed);
      const keepLat = lat * 0.5 - across * 0.8;
      car.body.setLinvel({ x: pad.dx * sp + pad.px * keepLat, y: v.y, z: pad.dz * sp + pad.pz * keepLat }, true);
      if (!pad.active) fired = true;
      pad.active = true;
    }
    return fired;
  }

  /**
   * Aide au décollage : quand l'avant quitte le bord, la suspension arrière encore comprimée fait
   * piquer la voiture du nez. Juste après le bord, on efface ce coup de tangage (les commandes
   * en l'air restent libres ensuite).
   */
  _lipAssist(car, t) {
    if (car.groundedCount === 4 || car.airTime > 0.15) return; // ensuite, les commandes en l'air prennent le relais
    for (const l of this.lips) {
      const rx = t.x - l.r.x;
      const rz = t.z - l.r.z;
      const s = rx * l.dx + rz * l.dz;
      const lat = Math.abs(rx * l.px + rz * l.pz);
      if (s < l.r.length * 0.7 || s > l.r.length + 14 || lat > l.hw + 2) continue;
      const q = car.body.rotation();
      // axe latéral de la voiture (x local) dans le monde
      const rxx = 1 - 2 * (q.y * q.y + q.z * q.z);
      const rxy = 2 * (q.x * q.y + q.w * q.z);
      const rxz = 2 * (q.x * q.z - q.w * q.y);
      const w = car.body.angvel();
      const k = (w.x * rxx + w.y * rxy + w.z * rxz) * 0.6;
      car.body.setAngvel({ x: w.x - rxx * k, y: w.y - rxy * k, z: w.z - rxz * k }, true);
      return;
    }
  }

  update(dt) {
    if (this.padTex) this.padTex.offset.y = (this.padTex.offset.y - dt * 2.2) % 1; // défile vers la rampe
  }
}

function paint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = color.r;
    arr[i * 3 + 1] = color.g;
    arr[i * 3 + 2] = color.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
