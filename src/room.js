// La stanza vera, in centimetri: superfici piane, mobili come scatole e collisioni.
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export class Surface {
  /** matrix porta il piano locale XZ (normale +Y) nella stanza; outline è una lista di [x, z]. */
  constructor(matrix, outline, label = '') {
    this.u = V(); this.n = V(); this.v = V();
    matrix.extractBasis(this.u, this.n, this.v);
    this.u.normalize(); this.n.normalize(); this.v.normalize();
    this.o = V().setFromMatrixPosition(matrix);
    this.outline = outline;
    this.label = label;
    this.horizontal = Math.abs(this.n.y) > 0.8;
    if (this.horizontal && this.n.y < 0 && label !== 'ceiling') { this.n.negate(); }
    const xs = outline.map(p => p[0]), ys = outline.map(p => p[1]);
    this.min = [Math.min(...xs), Math.min(...ys)];
    this.max = [Math.max(...xs), Math.max(...ys)];
  }
  /** Se il punto, proiettato sul piano, è nel contorno e lontano almeno clearance dal bordo. */
  contains(p, clearance = 0) {
    const dx = p.x - this.o.x, dy = p.y - this.o.y, dz = p.z - this.o.z;
    const x = dx * this.u.x + dy * this.u.y + dz * this.u.z, y = dx * this.v.x + dy * this.v.y + dz * this.v.z;
    let inside = false;
    const o = this.outline;
    for (let i = 0; i < o.length; i++) {
      const a = o[i], b = o[(i + 1) % o.length];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
      if (clearance > 0) {
        const ex = b[0] - a[0], ey = b[1] - a[1], t = Math.min(Math.max(((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1), 0), 1);
        if (Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t) < clearance) return false;
      }
    }
    return inside;
  }
  at(x, y) { return this.o.clone().addScaledVector(this.u, x).addScaledVector(this.v, y); }
  random() { return this.at(...[0, 1].map(k => this.min[k] + Math.random() * (this.max[k] - this.min[k]))); }
  geometry() {
    const g = new THREE.ShapeGeometry(new THREE.Shape(this.outline.map(p => new THREE.Vector2(...p)))), a = g.attributes.position;
    for (let i = 0; i < a.count; i++) { const p = this.at(a.getX(i), a.getY(i)); a.setXYZ(i, p.x, p.y, p.z); g.attributes.normal.setXYZ(i, this.n.x, this.n.y, this.n.z); }
    return g;
  }
}

export class Box {
  /** min e max nello spazio locale di matrix, che è rigida. */
  constructor(matrix, min, max, label = '') {
    this.matrix = matrix; this.inverse = matrix.clone().invert();
    this.min = min; this.max = max; this.label = label;
  }
  distance(p) {
    const q = p.clone().applyMatrix4(this.inverse);
    return Math.hypot(...['x', 'y', 'z'].map(k => Math.max(this.min[k] - q[k], 0, q[k] - this.max[k])));
  }
  sweep(from, to, r, hit) {
    const a = from.clone().applyMatrix4(this.inverse), b = to.clone().applyMatrix4(this.inverse);
    let enter = -Infinity, leave = Infinity, axis = null, side = 1, inside = true, near = Infinity, nearAxis = 'y', nearSide = 1;
    for (const k of ['x', 'y', 'z']) {
      const lo = this.min[k] - r, hi = this.max[k] + r, d = b[k] - a[k];
      if (a[k] < lo || a[k] > hi) inside = false;
      if (a[k] - lo < near) { near = a[k] - lo; nearAxis = k; nearSide = -1; }
      if (hi - a[k] < near) { near = hi - a[k]; nearAxis = k; nearSide = 1; }
      if (Math.abs(d) < 1e-9) { if (a[k] < lo || a[k] > hi) return; continue; }
      const t0 = ((d > 0 ? lo : hi) - a[k]) / d, t1 = ((d > 0 ? hi : lo) - a[k]) / d;
      if (t0 > enter) { enter = t0; axis = k; side = d > 0 ? -1 : 1; }
      leave = Math.min(leave, t1);
    }
    if (inside) { enter = 0; axis = nearAxis; side = nearSide; }
    if (enter > leave || enter < 0 || enter > 1 || enter >= hit.t) return;
    hit.t = enter; hit.inside = inside; hit.what = this.label;
    hit.normal.set(0, 0, 0); hit.normal[axis] = side; hit.normal.transformDirection(this.matrix);
  }
}

export class Room {
  planes = []; boxes = []; tables = []; clutter = new Set(); floor = null;
  /** Punti della scansione, per non mettere nemici in mezzo a sedie e oggetti senza nome. */
  addClutter(p) {
    const h = p.y - this.floor.o.y;
    if (h > 7 && h < 60) this.clutter.add(Math.round(p.x / 10) + ',' + Math.round(p.z / 10));
  }
  cluttered(p) {
    const x = Math.round(p.x / 10), z = Math.round(p.z / 10);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (this.clutter.has((x + i) + ',' + (z + j))) return true;
    return false;
  }
  isClear(p, clearance) { return this.floor.contains(p, clearance) && this.boxes.every(b => b.distance(p) >= clearance); }
  /** Prima superficie toccata da una sfera che va da from a to. */
  sweep(from, to, r = 0) {
    const hit = { t: Infinity, normal: V(), inside: false, what: '' }, d = V();
    for (const s of this.planes) {
      const a = d.subVectors(from, s.o).dot(s.n), b = d.subVectors(to, s.o).dot(s.n), side = a >= 0 ? 1 : -1, h = a * side, e = b * side;
      if (e >= h || e > r) continue;
      const t = h <= r ? 0 : (h - r) / (h - e);
      if (t >= hit.t || !s.contains(d.lerpVectors(from, to, t))) continue;
      hit.t = t; hit.inside = h < r * 0.5; hit.normal.copy(s.n).multiplyScalar(side); hit.what = s.label;
    }
    for (const b of this.boxes) b.sweep(from, to, r, hit);
    if (hit.t > 1) return null;
    hit.point = V().lerpVectors(from, to, hit.t);
    return hit;
  }
}

/** Trasforma ciò che il visore ha rilevato in una Room. entries: {matrix, outline|vertices+indices, label}. */
export function buildRoom(planes, meshes, view) {
  const room = new Room();
  const surfaces = planes.map(p => new Surface(p.matrix, p.outline, p.label));
  const floors = surfaces.filter(s => s.label === 'floor');
  if (!floors.length) {
    const low = surfaces.filter(s => s.horizontal && !s.label).sort((a, b) => a.o.y - b.o.y)[0];
    if (low) floors.push(low);
  }
  room.floor = floors.find(f => f.contains(view)) || floors.sort((a, b) => a.o.distanceTo(view) - b.o.distanceTo(view))[0] || null;
  if (!room.floor) return null;
  room.planes = surfaces;
  const flat = new Set(['floor', 'ceiling', 'wall', 'door', 'window', 'wall art', 'global mesh']);
  for (const m of meshes) {
    if (m.label === 'global mesh') {
      const p = V();
      for (let i = 0; i < m.vertices.length; i += 3) room.addClutter(p.fromArray(m.vertices, i).applyMatrix4(m.matrix));
    } else if (!flat.has(m.label)) {
      const b = new THREE.Box3().setFromArray(m.vertices);
      room.boxes.push(new Box(m.matrix, b.min, b.max, m.label));
    }
  }
  // Un piano di mobile senza volume diventa una scatola fino a terra.
  for (const s of surfaces) {
    if (!s.horizontal || flat.has(s.label) || s === room.floor) continue;
    const height = s.o.y - room.floor.o.y;
    if (height < 5) continue;
    const center = s.at((s.min[0] + s.max[0]) / 2, (s.min[1] + s.max[1]) / 2);
    if (!room.boxes.some(b => b.distance(center) < 5)) {
      const up = V(0, 1, 0), m = new THREE.Matrix4().makeBasis(s.u, up, V().crossVectors(s.u, up)).setPosition(s.o);
      const flip = V().crossVectors(s.u, up).dot(s.v) < 0;
      room.boxes.push(new Box(m, V(s.min[0], -height, flip ? -s.max[1] : s.min[1]), V(s.max[0], 0, flip ? -s.min[1] : s.max[1]), s.label));
    }
    if (/table|desk|shelf|storage/.test(s.label) && height < 150) room.tables.push(s);
  }
  return room;
}

/** Sagome invisibili: scrivono solo la profondità, così i mobili veri coprono ciò che passa dietro. */
function occluderMaterial(push, floorY) {
  const m = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  m.onBeforeCompile = s => {
    s.uniforms.push = { value: push }; s.uniforms.floorY = { value: floorY };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float push; varying float vH;')
      // Un po' più lontane del vero: la scansione è imprecisa e non deve mangiare i modelli appoggiati.
      .replace('#include <project_vertex>', '#include <project_vertex>\nvH = position.y; mvPosition.xyz *= 1.0 + push / max(length(mvPosition.xyz), 0.1); gl_Position = projectionMatrix * mvPosition;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float floorY; varying float vH;')
      .replace('#include <clipping_planes_fragment>', 'if (vH < floorY) discard;');
  };
  m.customProgramCacheKey = () => 'occluder';
  return m;
}
const COLORS = { floor: 0x00d030, ceiling: 0xcccccc, wall: 0x0060ff, door: 0xffd000, window: 0xffd000 };

export function roomMeshes(room, meshes) {
  const group = new THREE.Group(), overlay = new THREE.Group();
  const solid = occluderMaterial(0.01, -1e6), scan = occluderMaterial(0.07, room.floor.o.y + 9);
  const hide = (g, m) => { const mesh = new THREE.Mesh(g, m); mesh.renderOrder = -10; mesh.frustumCulled = false; group.add(mesh); };
  const show = (g, color) => { const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })); overlay.add(mesh); };
  const shadow = new THREE.ShadowMaterial({ opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const receive = s => { const mesh = new THREE.Mesh(s.geometry(), shadow); mesh.receiveShadow = true; mesh.renderOrder = -5; group.add(mesh); };
  for (const s of room.planes) {
    const g = s.geometry();
    hide(g, solid); show(g, COLORS[s.label] || 0xff5000);
  }
  for (const b of room.boxes) {
    const g = new THREE.BoxGeometry(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z)
      .translate((b.max.x + b.min.x) / 2, (b.max.y + b.min.y) / 2, (b.max.z + b.min.z) / 2).applyMatrix4(b.matrix);
    // Il volume pieno copre anche il vuoto sotto un tavolo: se c'è la scansione fine, basta quella.
    if (!meshes.some(m => m.label === 'global mesh')) hide(g, solid);
    show(g, 0xff5000);
  }
  for (const m of meshes) if (m.label === 'global mesh') {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.vertices), 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(m.indices), 1));
    g.applyMatrix4(m.matrix);
    hide(g, scan);
  }
  receive(room.floor);
  for (const t of room.tables) receive(t);
  overlay.visible = false;
  group.add(overlay);
  return { group, overlay };
}
