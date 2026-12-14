// Assemble la map : relief, routes, décor, ciel, pièces cachées, et leur physique.
// Fournit aussi les requêtes utiles au jeu (altitude, surface, eau, point de réapparition).

import { buildWorldData, lakeFactor } from './heightmap.js';
import { Terrain } from './Terrain.js';
import { Roads } from './Roads.js';
import { RoadDressing } from './RoadDressing.js';
import { Props } from './Props.js';
import { loadWorldKit } from './kit.js';
import { Ramps } from './Ramps.js';
import { Sky } from './Sky.js';
import { Collectibles } from './Collectibles.js';
import { WORLD } from '../config/settings.js';

// Rend la main au navigateur (affichage de la barre de chargement) sans dépendre de
// requestAnimationFrame, qui est suspendu quand l'onglet est en arrière-plan.
const nextFrame = () => new Promise((r) => setTimeout(r, 0));

export class World {
  constructor(scene, quality) {
    this.scene = scene;
    this.quality = quality;
  }

  /**
   * Construit la map par étapes (la barre de chargement avance entre chaque étape).
   * @param {(p:number, label:string)=>void} onProgress
   */
  async build(RAPIER, physics, renderer, collectedIds, onProgress) {
    onProgress(0, 'Modelage du relief…');
    const kitLoading = loadWorldKit(); // téléchargé pendant la construction du relief
    await nextFrame();
    this.data = buildWorldData();
    onProgress(0.3, 'Pose du relief…');
    await nextFrame();
    this.terrain = new Terrain(this.data, this.quality);
    this.scene.add(this.terrain.group);
    this.terrain.createCollider(RAPIER, physics);
    onProgress(0.5, 'Tracé des routes…');
    await nextFrame();
    this.roads = new Roads(this.data);
    this.scene.add(this.roads.group);
    this.roadColliders = this.roads.createColliders(RAPIER, physics);
    this.dressing = new RoadDressing(this.roads, this.data, this.quality);
    this.scene.add(this.dressing.group);
    onProgress(0.6, 'Construction du village…');
    await kitLoading;
    onProgress(0.68, 'Plantation des arbres…');
    await nextFrame();
    this.props = new Props(this.data, this.quality);
    this.scene.add(this.props.group);
    this.props.createColliders(RAPIER, physics);
    // rampes de saut (comptent comme de la route : pas de « choc » en roulant dessus)
    this.ramps = new Ramps(this.data);
    this.scene.add(this.ramps.group);
    for (const h of this.ramps.createColliders(RAPIER, physics, [...this.roadColliders])) this.roadColliders.add(h);
    onProgress(0.85, 'Coucher de soleil…');
    await nextFrame();
    this.sky = new Sky(this.scene, this.quality);
    this.envMap = this.sky.createEnvironment(renderer);
    this.scene.environment = this.envMap;
    this.collectibles = new Collectibles(this.data, collectedIds);
    this.scene.add(this.collectibles.group);
    onProgress(1, 'Map prête');
    this.elapsed = 0;
  }

  get terrainHandle() {
    return this.terrain.collider.handle;
  }

  heightAt(x, z) {
    return this.data.heightAt(x, z);
  }

  surfaceAt(x, z) {
    return this.data.surfaceAt(x, z);
  }

  /** La voiture est-elle tombée dans le lac ? */
  isInWater(pos) {
    return pos.y < WORLD.waterLevel - 0.15 && lakeFactor(pos.x, pos.z) > 0.02;
  }

  /** La voiture est-elle sortie du monde ? */
  isOutOfWorld(pos) {
    const h = WORLD.size / 2 - 3;
    return pos.y < WORLD.killDepth || Math.abs(pos.x) > h || Math.abs(pos.z) > h;
  }

  /** Point de réapparition sur la route la plus proche. */
  respawnPoint(pos) {
    return this.roads.safeSpawn(pos.x, pos.z);
  }

  setQuality(quality, cameraPos) {
    this.quality = quality;
    this.sky.setQuality(quality);
    this.props.setQuality(quality, cameraPos);
  }

  update(dt, cameraPos, carPos) {
    this.elapsed += dt;
    this.sky.update(cameraPos, carPos);
    this.props.update(dt, cameraPos);
    this.ramps.update(dt);
    this.terrain.update(this.elapsed);
    this.dressing.update(this.elapsed);
    return this.collectibles.update(dt, carPos);
  }
}
