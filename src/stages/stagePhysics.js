// Collisions d'un monde de course : relief (heightfield Rapier, mêmes hauteurs que l'affichage),
// murs invisibles en bordure, et obstacles du décor (troncs, rochers, bâtiments).
// Utilisé par le jeu et par le bot de course (sans affichage).

import { GROUPS, groups } from '../vehicle/CarPhysics.js';

/** Crée les colliders du relief et de la bordure. Renvoie { terrain, handles }. */
export function createStageTerrainCollider(RAPIER, world, data) {
  const { S, N, heights, half, cx, cz } = data;
  // Rapier attend les hauteurs en colonnes : index = iz + ix * S
  const hf = new Float32Array(S * S);
  for (let iz = 0; iz < S; iz++) for (let ix = 0; ix < S; ix++) hf[iz + ix * S] = heights[iz * S + ix];
  const desc = RAPIER.ColliderDesc.heightfield(N, N, hf, { x: half * 2, y: 1, z: half * 2 })
    .setTranslation(cx, 0, cz)
    .setFriction(0.6)
    .setCollisionGroups(groups(GROUPS.TERRAIN, 0xffff));
  const terrain = world.createCollider(desc);
  const handles = [terrain];
  for (const [x, z, sx, sz] of [[0, -half, half, 2], [0, half, half, 2], [-half, 0, 2, half], [half, 0, 2, half]]) {
    handles.push(
      world.createCollider(RAPIER.ColliderDesc.cuboid(sx, 400, sz).setTranslation(cx + x, 200, cz + z).setCollisionGroups(groups(GROUPS.OBSTACLE, 0xffff))),
    );
  }
  return { terrain, colliders: handles };
}

/**
 * Obstacles du décor : `shapes` = [{ type: 'cyl' | 'box', x, y, z, r | hx,hy,hz, h, rot }]
 * Renvoie la liste des colliders créés.
 */
export function createStageObstacles(RAPIER, world, shapes) {
  const out = [];
  for (const s of shapes) {
    let desc;
    if (s.type === 'cyl') desc = RAPIER.ColliderDesc.cylinder(s.h / 2, s.r);
    else {
      desc = RAPIER.ColliderDesc.cuboid(s.hx, s.hy, s.hz);
      const a = (s.rot || 0) / 2;
      desc.setRotation({ x: 0, y: Math.sin(a), z: 0, w: Math.cos(a) });
    }
    desc.setTranslation(s.x, s.y, s.z).setFriction(0.5).setCollisionGroups(groups(GROUPS.OBSTACLE, 0xffff));
    out.push(world.createCollider(desc));
  }
  return out;
}
