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
import { StageWorld } from '../stages/StageWorld.js';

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

  /** Le collider est-il un relief (map principale ou monde de course) ? */
  isTerrain(handle) {
    return handle === this.terrain.collider.handle || (this.stages ? [...this.stages.values()].some((s) => s.isTerrain(handle)) : false);
  }

  // --- Mondes des courses hors map ---------------------------------------------------------------

  /**
   * Entre dans le monde d'une course (construit au premier passage) : la map principale est
   * cachée, le ciel prend l'ambiance du monde.
   */
  async enterStage(id, RAPIER, physics, renderer, onProgress) {
    this.stages ||= new Map();
    let stage = this.stages.get(id);
    if (!stage) {
      stage = new StageWorld(id, this.scene, this.quality);
      await stage.build(RAPIER, physics, onProgress);
      for (const h of stage.roadColliders) this.roadColliders.add(h);
      this.stages.set(id, stage);
    }
    if (this.stage === stage) return stage;
    if (this.stage) this.stage.setVisible(false);
    this.stage = stage;
    stage.setVisible(true);
    this._setMainVisible(false);
    this.sky.applyTheme(stage.def.theme, { x: stage.data.cx, z: stage.data.cz });
    this.scene.environment = this.sky.createEnvironment(renderer, id);
    return stage;
  }

  /** Revient sur la map principale. */
  leaveStage(renderer) {
    if (!this.stage) return;
    this.stage.setVisible(false);
    this.stage = null;
    this._setMainVisible(true);
    this.sky.applyTheme(null);
    this.scene.environment = this.sky.createEnvironment(renderer, 'main');
  }

  _setMainVisible(v) {
    for (const g of [this.terrain.group, this.roads.group, this.dressing.group, this.props.group, this.ramps.group, this.collectibles.group]) g.visible = v;
  }

  /** Données du monde où roule la voiture (map principale ou monde de course). */
  get activeData() {
    return this.stage ? this.stage.data : this.data;
  }

  heightAt(x, z) {
    return this.stage ? this.stage.heightAt(x, z) : this.data.heightAt(x, z);
  }

  surfaceAt(x, z) {
    return this.stage ? this.stage.surfaceAt(x, z) : this.data.surfaceAt(x, z);
  }

  /** La voiture est-elle tombée dans le lac (ou la rivière, la mer de nuages) ? */
  isInWater(pos) {
    if (this.stage) return this.stage.isInWater(pos);
    return pos.y < WORLD.waterLevel - 0.15 && lakeFactor(pos.x, pos.z) > 0.02;
  }

  /** La voiture est-elle sortie du monde ? */
  isOutOfWorld(pos) {
    if (this.stage) return this.stage.isOutOfWorld(pos);
    const h = WORLD.size / 2 - 3;
    return pos.y < WORLD.killDepth || Math.abs(pos.x) > h || Math.abs(pos.z) > h;
  }

  /** Point de réapparition sur la route la plus proche. */
  respawnPoint(pos) {
    if (this.stage) return this.stage.respawnPoint(pos);
    return this.roads.safeSpawn(pos.x, pos.z);
  }

  setQuality(quality, cameraPos) {
    this.quality = quality;
    this.sky.setQuality(quality);
    this.props.setQuality(quality, cameraPos);
    if (this.stages) for (const s of this.stages.values()) s.setQuality(quality, cameraPos);
  }

  update(dt, cameraPos, carPos) {
    this.elapsed += dt;
    this.sky.update(cameraPos, carPos);
    if (this.stage) {
      this.stage.update(dt, cameraPos);
      return null;
    }
    this.props.update(dt, cameraPos);
    this.ramps.update(dt);
    this.terrain.update(this.elapsed);
    this.dressing.update(this.elapsed);
    return this.collectibles.update(dt, carPos);
  }
}
