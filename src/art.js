// Geometrie, materiali e texture: tutto generato qui, niente da scaricare.
import * as THREE from 'three';
import { buildShapes } from './shapes.js';

function random(seed) {
  return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function noise(seed, cells) {
  const r = random(seed), grid = Float32Array.from({ length: cells * cells }, r);
  return (u, v) => {
    const x = u * cells, y = v * cells, i = Math.floor(x), j = Math.floor(y);
    let fx = x - i, fy = y - j;
    fx *= fx * (3 - 2 * fx); fy *= fy * (3 - 2 * fy);
    const at = (a, b) => grid[(b % cells) * cells + a % cells];
    return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
  };
}
const clamp01 = x => Math.min(Math.max(x, 0), 1);

function texture(size, pixel) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = pixel(x, y), i = (y * size + x) * 4;
    for (let k = 0; k < 3; k++) data[i + k] = clamp01(c[k]) * 255 + 0.5;
    data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
/** Rosso: macchie mimetiche. Verde: pannelli, rivetti, sporco. Blu: graffi e usura. Copre 16 cm. */
function detailTexture() {
  const size = 512, big = noise(1, 4), mid = noise(2, 9), fine = noise(3, 64), dirt = noise(4, 24);
  return texture(size, (x, y) => {
    const u = x / size, v = y / size, f = fine(u, v), d0 = dirt(u, v);
    let g = 0.86 + 0.14 * f - 0.22 * Math.max(0, d0 - 0.62);
    for (const [a, b, lines] of [[u, v, 5], [v, u, 7]]) {
      const d = Math.abs((a * lines) % 1 - 0.5) / lines * size;
      if (d < 1) g *= 0.62; else if (d > 4.5 && d < 6.3 && (b * 60) % 1 < 0.28) g *= 0.75;
    }
    return [(big(u, v) * 0.72 + mid(u, v) * 0.28 - 0.5) * 22 + 0.5, g, f * 0.5 + d0 * 0.5];
  });
}
export function puffTexture() {
  const size = 128, a = noise(5, 5), b = noise(6, 11), c = noise(7, 25);
  return texture(size, (x, y) => {
    const u = (x + 0.5) / size, v = (y + 0.5) / size, r = Math.hypot(u - 0.5, v - 0.5) * 2;
    const n = a(u, v) * 0.55 + b(u, v) * 0.3 + c(u, v) * 0.15;
    let k = clamp01((1 - r) * 1.7 - (n - 0.35) * 0.9) * clamp01((1 - r) * 6);
    k = k * k * (3 - 2 * k);
    return [k, k, k];
  });
}

// Colore, secondo colore, metallo, ruvidezza, luce propria: gli stessi valori dei materiali Unreal.
const PAINTS = {
  ally: [[0.055, 0.085, 0.035], [0.13, 0.15, 0.085], 0.1, 0.42, 0.12],
  enemy: [[0.42, 0.24, 0.08], [0.2, 0.065, 0.025], 0.1, 0.45, 0.12],
};
const SLOTS = [null,
  [[0.17, 0.17, 0.18], null, 0.9, 0.28, 0.08], [[0.02, 0.05, 0.08], null, 0.6, 0.02, 0.05], [[0.7, 0.7, 0.66], null, 0, 0.45, 0.12],
  [[0.55, 0.02, 0.015], null, 0, 0.35, 0.3], [[0.03, 0.028, 0.026], null, 0.1, 0.65, 0.12], [[0.3, 0.29, 0.26], [0.22, 0.22, 0.2], 0, 0.7, 0.12],
  [[0.32, 0.24, 0.13], [0.25, 0.19, 0.1], 0, 0.75, 0.12], [[0.12, 0.12, 0.12], null, 0, 1, 1]];

const SMOOTH = Math.cos(38 * Math.PI / 180);

/** Un'unica geometria per pezzo: il materiale sta nei vertici, quindi un pezzo costa una sola chiamata di disegno. */
function makeGeometry(name, team) {
  const out = { position: [], normal: [], uv: [], colorA: [], colorB: [], surface: [] }, index = [];
  for (const { material, verts, tris } of buildShapes(name)) {
    const [a, b, metal, rough, glow] = material === 0 ? PAINTS[team] : SLOTS[material];
    const points = verts.map(([x, y, z]) => [y, z, -x]);
    const key = p => p.map(c => Math.round(c * 1000)).join();
    const keys = points.map(key), faces = [], around = new Map();
    for (const t of tris) {
      const [p, q, r] = t.map(i => points[i]);
      const e = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], f = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], area = Math.hypot(...n);
      if (area < 1e-6) continue;
      const face = { t, n: n.map(c => c / area), area };
      faces.push(face);
      for (const i of t) { if (!around.has(keys[i])) around.set(keys[i], new Set()); around.get(keys[i]).add(face); }
    }
    const made = new Map();
    for (const { t, n } of faces) {
      const axis = [0, 1, 2].reduce((m, k) => Math.abs(n[k]) > Math.abs(n[m]) ? k : m, 0);
      for (const i of t) {
        const s = [0, 0, 0];
        for (const g of around.get(keys[i])) if (g.n[0] * n[0] + g.n[1] * n[1] + g.n[2] * n[2] > SMOOTH) for (let k = 0; k < 3; k++) s[k] += g.n[k] * g.area;
        const l = Math.hypot(...s), nn = s.map(c => c / l), id = keys[i] + '|' + axis + '|' + nn.map(c => c.toFixed(2)).join();
        if (!made.has(id)) {
          made.set(id, out.position.length / 3);
          const p = points[i];
          out.position.push(...p); out.normal.push(...nn);
          out.uv.push(...p.filter((_, k) => k !== axis).map(c => c / 16));
          out.colorA.push(...a); out.colorB.push(...(b || a)); out.surface.push(metal, rough, glow);
        }
        index.push(made.get(id));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [k, v] of Object.entries(out)) g.setAttribute(k, new THREE.Float32BufferAttribute(v, k === 'uv' ? 2 : 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

export class Art {
  cache = new Map();
  constructor() {
    const detail = detailTexture();
    this.model = new THREE.MeshStandardMaterial();
    this.model.onBeforeCompile = s => {
      s.uniforms.detail = { value: detail };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 colorA, colorB, surface; varying vec3 vA, vB, vS; varying vec2 vD;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvA = colorA; vB = colorB; vS = surface; vD = uv;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D detail; varying vec3 vA, vB, vS; varying vec2 vD;')
        .replace('#include <color_fragment>', 'vec3 det = texture2D(detail, vD).rgb; diffuseColor.rgb = mix(vA, vB, det.r) * det.g;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vS.y + det.b * 0.35, 0.05, 1.0);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vS.x;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vS.z;');
    };
    this.blur = new THREE.MeshBasicMaterial({ color: 0x606060, transparent: true, opacity: 0.16, depthWrite: false });
  }
  part(name, team = 'enemy') {
    const id = name + team;
    if (!this.cache.has(id)) this.cache.set(id, makeGeometry(name, team));
    const mesh = new THREE.Mesh(this.cache.get(id), name === 'propellerBlur' ? this.blur : this.model);
    mesh.castShadow = mesh.receiveShadow = name !== 'propellerBlur';
    return mesh;
  }
  /** Prepara tutto prima di cominciare, così la partita non scatta. */
  preload() {
    for (const n of ['tankHull', 'tankTurret', 'tankGun']) { this.part(n, 'ally'); this.part(n, 'enemy'); }
    for (const n of ['plane', 'propeller', 'propellerBlur', 'wingWreck', 'tailWreck']) this.part(n, 'ally');
    for (const n of ['bunker', 'radarBase', 'radarDish', 'flakBase', 'flakHead', 'chunk']) this.part(n);
  }
}
