// Aperçu vu du dessus des mondes de course (relief ombré, surfaces, route, ponts, portes).
// Usage : node scripts/stage-preview.mjs [dossier de sortie]   → <id>.png
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { STAGES } from '../src/stages/stageDefs.js';
import { buildStageData } from '../src/stages/stageData.js';
import { TRACKS, buildRoute } from '../src/race/trackUtils.js';
import { pointAt } from '../src/world/roadData.js';

const out = process.argv[2] || 'artifacts/stages';
mkdirSync(out, { recursive: true });
const COL = { grass: [120, 150, 90], sand: [196, 170, 120], rock: [120, 118, 125], snow: [235, 238, 244], ice: [170, 205, 230] };

function png(w, h, rgb) {
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

for (const def of Object.values(STAGES)) {
  const t0 = Date.now();
  const data = buildStageData(def);
  const W = 800;
  const img = Buffer.alloc(W * W * 3);
  const size = def.half * 2;
  const toW = (px) => def.center.x - def.half + (px / W) * size;
  const toWz = (py) => def.center.z - def.half + (py / W) * size;
  for (let py = 0; py < W; py++) for (let px = 0; px < W; px++) {
    const x = toW(px), z = toWz(py);
    const h = data.heightAt(x, z);
    let c = COL[data.surfaceAt(x, z)];
    if (h < data.waterLevel) c = def.id === 'reve' ? [240, 220, 240] : [70, 110, 150];
    const dh = data.heightAt(x + 4, z + 4) - h;
    const shade = Math.max(0.45, Math.min(1.3, 1 - dh * 0.08)) * (0.75 + Math.min(1, Math.max(0, (h + 50) / 260)) * 0.4);
    const k = (py * W + px) * 3;
    img[k] = Math.min(255, c[0] * shade); img[k + 1] = Math.min(255, c[1] * shade); img[k + 2] = Math.min(255, c[2] * shade);
  }
  const road = data.roads[0];
  const dot = (x, z, r, c) => {
    const px = ((x - def.center.x + def.half) / size) * W, py = ((z - def.center.z + def.half) / size) * W;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const X = Math.round(px + dx), Y = Math.round(py + dy);
      if (X < 0 || Y < 0 || X >= W || Y >= W || dx * dx + dy * dy > r * r) continue;
      const k = (Y * W + X) * 3; img[k] = c[0]; img[k + 1] = c[1]; img[k + 2] = c[2];
    }
  };
  for (let i = 0; i < road.xs.length; i++) dot(road.xs[i], road.zs[i], 2, road.bridge[i] ? [230, 120, 40] : [40, 40, 48]);
  const track = Object.values(TRACKS).find((t) => t.stage === def.id);
  if (track) {
    const route = buildRoute(track, data.roads);
    for (const s of track.checkpoints) { const p = pointAt(route, s); dot(p.x, p.z, 5, [40, 200, 255]); }
    const a = pointAt(route, track.start); dot(a.x, a.z, 6, [40, 220, 80]);
    const f = pointAt(route, track.finish); dot(f.x, f.z, 6, [230, 40, 60]);
  }
  writeFileSync(`${out}/${def.id}.png`, png(W, W, img));
  let maxG = 0, minY = Infinity, maxY = -Infinity;
  for (let i = 1; i < road.xs.length; i++) { maxG = Math.max(maxG, Math.abs(road.ys[i] - road.ys[i - 1]) / (road.s[i] - road.s[i - 1])); minY = Math.min(minY, road.ys[i]); maxY = Math.max(maxY, road.ys[i]); }
  // rayon de courbure minimal
  let minR = Infinity;
  for (let i = 3; i < road.xs.length - 3; i++) {
    const a1 = Math.atan2(road.xs[i] - road.xs[i - 3], road.zs[i] - road.zs[i - 3]);
    const a2 = Math.atan2(road.xs[i + 3] - road.xs[i], road.zs[i + 3] - road.zs[i]);
    let da = Math.abs(a2 - a1); if (da > Math.PI) da = 2 * Math.PI - da;
    const ds = road.s[i + 3] - road.s[i - 3];
    if (da > 1e-3) minR = Math.min(minR, ds / da);
  }
  console.log(`${def.id}: ${road.length.toFixed(0)} m, altitude ${minY.toFixed(0)}→${maxY.toFixed(0)} m (départ ${road.ys[0].toFixed(0)}, arrivée ${road.ys[road.ys.length - 1].toFixed(0)}), pente max ${(maxG * 100).toFixed(1)} %, rayon min ${minR.toFixed(0)} m, ponts ${road.bridge.reduce((a, b) => a + b, 0) * 2} m, ${Date.now() - t0} ms`);
}
