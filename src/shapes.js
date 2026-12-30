// I modelli della versione Unreal (Tools/meshes.py) riscritti in JavaScript.
// Centimetri, X avanti, Y a destra, Z in alto; art.js li converte agli assi di three.js.
export const PAINT = 0, METAL = 1, GLASS = 2, WHITE = 3, ACCENT = 4, RUBBER = 5, CONCRETE = 6, SAND = 7, BLUR = 8;
const { sin, cos, PI, sqrt, abs, sign, max, min, hypot } = Math;
const TAU = 2 * PI, rad = d => d * PI / 180;
const range = n => Array.from({ length: n }, (_, i) => i);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const s = hypot(...a); return a.map(x => x / s); };

function place([x, y, z], c, pitch, yaw) {
  const a = rad(pitch), b = rad(yaw);
  [x, z] = [x * cos(a) - z * sin(a), x * sin(a) + z * cos(a)];
  [x, y] = [x * cos(b) - y * sin(b), x * sin(b) + y * cos(b)];
  return [x + c[0], y + c[1], z + c[2]];
}
const oval = (n, rx, ry, power = 2) => range(n).map(j => {
  const a = TAU * j / n, c = cos(a), s = sin(a);
  return [sign(c) * abs(c) ** (2 / power) * rx, sign(s) * abs(s) ** (2 / power) * ry];
});
function airfoil(chord, thickness, n = 9) {
  const xs = range(n + 1).map(i => 0.5 * (1 - cos(PI * i / n)));
  const half = t => 5 * thickness * (0.2969 * sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4);
  return [...xs.map(t => [-t * chord, half(t) * chord]), ...xs.slice(1, -1).map(t => [-t * chord, -half(t) * chord * 0.7]).reverse()];
}

class Model {
  shapes = [];
  add(material, verts, tris) {
    let volume = 0;
    for (const [a, b, c] of tris) {
      const n = cross(verts[b], verts[c]);
      volume += verts[a][0] * n[0] + verts[a][1] * n[1] + verts[a][2] * n[2];
    }
    // Orientati verso l'esterno: il passaggio agli assi di three.js inverte il verso.
    if (volume > 0) tris = tris.map(([a, b, c]) => [a, c, b]);
    this.shapes.push({ material, verts, tris });
  }
  loft(material, rings) {
    const n = rings[0].length, verts = rings.flat(), tris = [];
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + (j + 1) % n;
      tris.push([a, b, a + n], [b, b + n, a + n]);
    }
    for (const i of [0, rings.length - 1]) {
      const center = verts.length;
      verts.push([0, 1, 2].map(k => rings[i].reduce((s, p) => s + p[k], 0) / n));
      for (let j = 0; j < n; j++) {
        const a = i * n + j, b = i * n + (j + 1) % n;
        tris.push(i === 0 ? [a, center, b] : [a, b, center]);
      }
    }
    this.add(material, verts, tris);
  }
  tube(material, start, end, r0, { r1 = r0, sides = 12, profile } = {}) {
    let d = end.map((e, k) => e - start[k]);
    const length = hypot(...d);
    d = d.map(x => x / length);
    const u = norm(cross(abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], d)), v = cross(d, u);
    this.loft(material, (profile || [[0, r0], [1, r1]]).map(([t, r]) => range(sides).map(j => {
      const a = TAU * j / sides;
      return [0, 1, 2].map(k => start[k] + d[k] * length * t + r * (cos(a) * u[k] + sin(a) * v[k]));
    })));
  }
  box(material, center, size, bevel = 0.15, { pitch = 0, yaw = 0 } = {}) {
    const [hx, hy, hz] = size.map(s => s / 2), b = min(bevel, hx * 0.9, hy * 0.9, hz * 0.9);
    const ring = (z, inset) => {
      const x = hx - inset, y = hy - inset;
      return [[x, -y + b, z], [x, y - b, z], [x - b, y, z], [-x + b, y, z], [-x, y - b, z], [-x, -y + b, z], [-x + b, -y, z], [x - b, -y, z]];
    };
    this.loft(material, [ring(-hz, b), ring(-hz + b, 0), ring(hz - b, 0), ring(hz, b)].map(r => r.map(p => place(p, center, pitch, yaw))));
  }
  prism(material, outline, y0, y1) {
    this.loft(material, [y0, y1].map(y => outline.map(([x, z]) => [x, y, z])));
  }
  ball(material, center, radii, sides = 14, yaw = 0) {
    const steps = max(5, sides >> 1);
    this.loft(material, range(steps + 1).map(i => {
      const a = PI * min(max(i / steps, 0.02), 0.98);
      return range(sides).map(j => {
        const t = TAU * j / sides;
        return place([radii[0] * sin(a) * cos(t), radii[1] * sin(a) * sin(t), -radii[2] * cos(a)], center, 0, yaw);
      });
    }));
  }
}

function wing(m, material, side, halfSpan, rootChord, x, z, dihedral, steps = 9, thickness = 0.13) {
  m.loft(material, range(steps + 1).map(i => {
    const y = halfSpan * sin(i / steps * PI / 2);
    const chord = rootChord * sqrt(max(1 - (y / (halfSpan * 1.015)) ** 2, 0.02));
    return airfoil(chord, thickness).map(([px, pz]) => [x - rootChord * 0.3 + px + chord * 0.3, side * y, z + y * dihedral + pz]);
  }));
}
const fuselage = (m, sections, sides = 22) =>
  m.loft(PAINT, sections.map(([x, w, h, z]) => oval(sides, w, h, 2.3).map(([py, pz]) => [x, py, z + pz])));
function roundel(m, x, y, z, tilt) {
  [[1.35, METAL], [1.2, WHITE], [0.55, ACCENT]].forEach(([radius, material], i) => {
    const o = oval(20, radius, radius);
    m.loft(material, [-0.05, 0.03 + 0.03 * i].map(dz => o.map(([px, py]) => [x + px, y + py, z + py * tilt + dz])));
  });
}
function planeWing(m, side, [ox, , oz] = [0, 0, 0]) {
  wing(m, PAINT, side, 11, 5.4, 3.9 + ox, -0.75 + oz, 0.075);
  roundel(m, 1.75 + ox, side * 7.4, 0.12 + oz, side * 0.075);
  for (const y of [4.2, 4.9]) m.tube(METAL, [3 + ox, side * y, -0.4 + oz], [5.4 + ox, side * y, -0.4 + oz], 0.14, { sides: 8 });
}

function plane(m) {
  fuselage(m, [[8.7, 1.1, 1.1, 0], [8.3, 1.3, 1.35, 0], [6.5, 1.42, 1.62, 0], [4, 1.5, 1.78, 0], [1.5, 1.48, 1.85, 0], [-1, 1.35, 1.75, 0.05],
    [-3.5, 1.08, 1.45, 0.15], [-6, 0.75, 1.08, 0.28], [-8.5, 0.42, 0.68, 0.42], [-10.4, 0.16, 0.3, 0.52]]);
  for (const side of [-1, 1]) {
    planeWing(m, side);
    wing(m, PAINT, side, 4.1, 2.7, -7.6, 0.55, 0, 6, 0.11);
    for (const x of [3.6, 4.5, 5.4, 6.3]) m.tube(METAL, [x, side * 1.3, 0.75], [x - 0.55, side * 1.75, 0.7], 0.2, { sides: 8 });
  }
  m.loft(PAINT, range(6).map(i => {
    const t = i / 5, chord = 3 * sqrt(max(1 - (t * 0.93) ** 2, 0.02));
    return airfoil(chord, 0.1).map(([px, pz]) => [-7.9 - t + px + (chord - 3) * 0.35, pz, 0.7 + 3.3 * t]);
  }));
  m.box(ACCENT, [-9.9, 0, 2.2], [0.9, 0.3, 1.5], 0.05);
  m.ball(GLASS, [-0.3, 0, 1.55], [2.7, 0.9, 1.3], 18);
  for (const x of [-1.6, -0.3, 1]) {
    const k = sqrt(1 - ((x + 0.3) / 2.7) ** 2) * 1.035;
    m.loft(PAINT, [x - 0.09, x + 0.09].map(px => oval(18, 0.9 * k, 1.3 * k).map(([py, pz]) => [px, py, 1.55 + pz])));
  }
  m.box(METAL, [-0.5, 0, -1.85], [3.6, 1.2, 0.8], 0.3);
  m.tube(METAL, [-3.4, 0, 1.3], [-3.6, 0, 3], 0.06, { r1: 0.03, sides: 6 });
}
function propeller(m) {
  m.tube(ACCENT, [-0.1, 0, 0], [2.1, 0, 0], 0, { profile: [[0, 1.12], [0.25, 1.08], [0.5, 0.88], [0.75, 0.55], [0.93, 0.22], [1, 0.05]], sides: 18 });
  for (let blade = 0; blade < 3; blade++) {
    const a = TAU * blade / 3;
    m.loft(RUBBER, range(7).map(i => {
      const t = i / 6, r = 0.7 + 3.5 * t, half = 0.42 * sin(PI * min(0.18 + t * 0.8, 0.97)) + 0.05, twist = rad(62 - 40 * t);
      return oval(8, half, 0.09).map(([px, py]) => {
        const w = px * cos(twist) - py * sin(twist), x = px * sin(twist) + py * cos(twist);
        return [0.7 + x, r * cos(a) - w * sin(a), r * sin(a) + w * cos(a)];
      });
    }));
    m.ball(WHITE, [0.7, 4 * cos(a), 4 * sin(a)], [0.13, 0.26, 0.26], 8);
  }
}
const propellerBlur = m => m.tube(BLUR, [0.66, 0, 0], [0.74, 0, 0], 4.3, { sides: 28 });
function wingWreck(m) {
  planeWing(m, 1, [-1.2, 0, 0.3]);
  for (const s of m.shapes) s.verts = s.verts.map(([x, y, z]) => [x, y - 5.5, z]);
}
function tailWreck(m) {
  fuselage(m, [[4, 1.05, 1.4, 0], [1.5, 0.75, 1.08, 0.1], [-1, 0.42, 0.68, 0.25], [-2.9, 0.16, 0.3, 0.35]], 14);
  for (const side of [-1, 1]) wing(m, PAINT, side, 4.1, 2.7, 0, 0.4, 0, 5, 0.11);
  m.loft(PAINT, [0, 0.5, 1].map(t => airfoil(3, 0.1).map(([px, pz]) => [-0.4 - t + px * (1 - 0.4 * t), pz, 0.4 + 3.3 * t])));
}
function chunk(m) {
  m.loft(METAL, [[[-1.1, -0.7, -0.2], [0.2, -1.1, 0.1], [1.2, -0.2, -0.2], [0.6, 0.9, 0.1], [-0.8, 0.8, -0.1]],
    [[-0.9, -0.5, 0.3], [0.1, -0.9, 0.5], [0.9, -0.1, 0.2], [0.4, 0.7, 0.6], [-0.6, 0.6, 0.3]]]);
}
function trackOutline() {
  const path = [];
  for (let i = 0; i < 9; i++) { const a = rad(-60 + 150 * i / 8); path.push([6.3 + 1.55 * cos(a), -3.4 + 1.55 * sin(a)]); }
  for (const x of [4.5, 2.2, 0, -2.2, -4.5]) path.push([x, -1.85]);
  for (let i = 0; i < 9; i++) { const a = rad(90 + 150 * i / 8); path.push([-6.3 + 1.55 * cos(a), -3.4 + 1.55 * sin(a)]); }
  path.push([-4.8, -5.75], [4.8, -5.75]);
  const next = i => path[(i + 1) % path.length], dist = i => hypot(next(i)[0] - path[i][0], next(i)[1] - path[i][1]);
  const total = path.reduce((s, _, i) => s + dist(i), 0), points = [];
  let segment = 0, along = 0;
  for (let i = 0; i < 150; i++) {
    const want = total * i / 150;
    while (along + dist(segment) < want) along += dist(segment++);
    const p = path[segment], q = next(segment), d = dist(segment), t = (want - along) / d, out = i % 3 ? 0.24 : 0;
    points.push([p[0] + (q[0] - p[0]) * t + (q[1] - p[1]) / d * out, p[1] + (q[1] - p[1]) * t - (q[0] - p[0]) / d * out]);
  }
  return points;
}
function tankHull(m) {
  m.prism(PAINT, [[-7.4, -4.4], [5.4, -4.9], [7.4, -3.4], [3.9, -0.75], [-6.6, -0.6], [-7.8, -1.9]], -3.1, 3.1);
  const outline = trackOutline();
  for (const s of [-1, 1]) {
    m.prism(RUBBER, outline, s * 3.2, s * 5.4);
    for (let i = 0; i < 6; i++) {
      const x = -4.5 + 1.8 * i;
      m.tube(PAINT, [x, s * 5.35, -4.55], [x, s * 5.75, -4.55], 0, { profile: [[0, 1.05], [0.7, 1.05], [1, 0.85]], sides: 16 });
      m.tube(METAL, [x, s * 5.7, -4.55], [x, s * 5.95, -4.55], 0.35, { sides: 10 });
    }
    for (const x of [6.3, -6.3]) m.tube(METAL, [x, s * 5.35, -3.4], [x, s * 5.7, -3.4], 1.05, { r1: 0.8 });
    m.box(PAINT, [-0.4, s * 4.4, -1.25], [14.6, 2.7, 0.22], 0.08);
    m.box(PAINT, [7.2, s * 4.4, -1.65], [1.2, 2.7, 0.2], 0.08, { pitch: -38 });
    m.box(PAINT, [-3.6, s * 4.6, -0.7], [4.2, 1.7, 1], 0.12);
    m.box(METAL, [1.6, s * 4.7, -1], [4.4, 0.3, 0.25], 0.05);
    m.tube(METAL, [5, s * 4.4, -0.75], [5.5, s * 4.4, -0.75], 0.42);
    m.tube(WHITE, [5.5, s * 4.4, -0.75], [5.56, s * 4.4, -0.75], 0.34);
    m.tube(METAL, [-7.4, s * 1.6, -1.3], [-8.5, s * 1.6, -1], 0.38, { r1: 0.42, sides: 10 });
  }
  for (let i = 0; i < 6; i++) m.box(METAL, [-6 + i * 0.5, 0, -0.55], [0.22, 4.2, 0.25], 0.04);
  m.box(METAL, [4.5, -1.5, -1.1], [0.9, 0.9, 0.5], 0.1, { pitch: -37 });
  m.tube(METAL, [5.2, 1.4, -1.9], [6.9, 1.4, -1.75], 0.16, { sides: 8 });
  m.box(RUBBER, [6.4, 0, -2.9], [0.5, 4.8, 0.9], 0.1, { pitch: -37 });
}
function tankTurret(m) {
  m.loft(PAINT, [[-0.3, 3, 2.7, 0], [0.1, 3.9, 3.2, 0], [1.2, 4, 3.3, 0], [2.2, 3.4, 2.8, -0.2], [2.7, 2.7, 2.2, -0.3], [2.8, 1.8, 1.5, -0.3]]
    .map(([z, rx, ry, x]) => oval(24, rx, ry, 2.6).map(([px, py]) => [x + px, py, z])));
  m.box(PAINT, [-4.2, 0, 1.3], [2.4, 4.4, 1.7], 0.25);
  m.tube(PAINT, [-1.2, -1.1, 2.6], [-1.2, -1.1, 3.5], 1.05, { r1: 0.95, sides: 16 });
  m.tube(METAL, [-1.2, -1.1, 3.5], [-1.2, -1.1, 3.62], 0.75, { sides: 16 });
  m.tube(METAL, [-0.9, 1.2, 2.7], [-0.9, 1.2, 2.95], 0.75, { sides: 14 });
  m.tube(METAL, [-0.5, -1.1, 3.95], [1.9, -1.1, 4.1], 0.12, { sides: 6 });
  m.box(METAL, [-0.8, -1.1, 3.9], [1, 0.35, 0.4], 0.05);
  m.tube(METAL, [-4.6, 1.7, 2], [-5, 1.7, 7], 0.06, { r1: 0.03, sides: 6 });
  for (const s of [-1, 1]) {
    m.tube(METAL, [1.4, s * 2.9, 1.3], [2.1, s * 3.3, 1.7], 0.22, { sides: 8 });
    m.box(s > 0 ? ACCENT : WHITE, [-4.2, s * 2.23, 1.4], [1.1, 0.08, 1], 0.02);
  }
}
function tankGun(m) {
  m.tube(PAINT, [0, -1.5, 0], [0, 1.5, 0], 1, { sides: 16 });
  m.tube(PAINT, [0.4, 0, 0], [2.2, 0, 0], 0.85, { r1: 0.6, sides: 14 });
  m.tube(METAL, [1, 0, 0], [9.4, 0, 0], 0, { sides: 14, profile: [[0, 0.48], [0.45, 0.42], [0.46, 0.5], [0.52, 0.5], [0.53, 0.38], [0.87, 0.34], [0.88, 0.6], [0.92, 0.6], [0.925, 0.42], [0.95, 0.42], [0.955, 0.6], [1, 0.6]] });
  m.tube(RUBBER, [9.38, 0, 0], [9.43, 0, 0], 0.33);
}
function sandbags(m, radius, z, rows, start, end) {
  for (let row = 0; row < rows; row++) {
    const count = max(3, Math.floor(TAU * radius * (end - start) / 360 / 2.3));
    for (let i = 0; i < count; i++) {
      const a = start + (end - start) * (i + (row % 2 ? 0.5 : 0)) / count, r = rad(a);
      m.ball(SAND, [radius * cos(r), radius * sin(r), z + row * 0.85], [0.62, 1.25, 0.52], 10, a);
    }
  }
}
function bunker(m) {
  const block = list => m.loft(CONCRETE, list.map(([z, r]) => oval(28, r, r, 5).map(([px, py]) => [px, py, z])));
  block([[-6, 6.6], [-3.2, 6], [-1.6, 5.7], [-1.3, 5.4]]);
  block([[-1.35, 6.1], [-1.1, 6.4], [-0.3, 6.3], [0.5, 5], [0.8, 3.6]]);
  m.box(RUBBER, [5.75, 0, -2.5], [0.9, 7.2, 1], 0.05);
  m.tube(METAL, [5.4, 0, -2.5], [9, 0, -2.4], 0, { profile: [[0, 0.42], [0.8, 0.36], [0.81, 0.55], [1, 0.55]] });
  m.box(METAL, [-5.95, 0, -4.1], [0.4, 2.6, 3.6], 0.08);
  m.tube(PAINT, [-1, 0, 0.6], [-1, 0, 1.9], 1.7, { r1: 1.5, sides: 18 });
  m.tube(METAL, [-1, 0, 1.9], [-1, 0, 2.1], 1.1, { sides: 18 });
  m.tube(METAL, [-3.2, 2.4, 0.5], [-3.2, 2.4, 6.5], 0.08, { r1: 0.04, sides: 6 });
  m.box(ACCENT, [-3.2, 1.4, 5.6], [0.06, 1.9, 1.2], 0.02);
  sandbags(m, 7.6, -5.55, 2, -65, -18);
  sandbags(m, 7.6, -5.55, 2, 18, 65);
}
function radarBase(m) {
  m.box(PAINT, [0, 0, -3.9], [11, 6.6, 0.7]);
  m.box(PAINT, [-3, 0, -2], [4.2, 5.6, 3.2], 0.3);
  m.box(GLASS, [-0.85, 0, -1.5], [0.15, 3.4, 1.1], 0.05);
  m.box(METAL, [-5.15, 0, -2.2], [0.15, 2, 2.4], 0.05);
  for (const x of [-3.4, 3.4]) for (const s of [-1, 1]) {
    m.tube(RUBBER, [x, s * 2.7, -4.75], [x, s * 3.7, -4.75], 0, { profile: [[0, 1.1], [0.2, 1.25], [0.8, 1.25], [1, 1.1]], sides: 18 });
    m.tube(PAINT, [x, s * 3.7, -4.75], [x, s * 3.8, -4.75], 0.6);
  }
  m.tube(METAL, [2.4, 0, -3.6], [2.4, 0, 2.2], 0.9, { r1: 0.6, sides: 14 });
  m.tube(METAL, [2.4, 0, 2.2], [2.4, 0, 2.8], 1, { sides: 16 });
  for (const y of [-2.4, 2.4]) m.tube(METAL, [4.8, y, -3.6], [2.6, y * 0.12, 1.2], 0.16, { sides: 6 });
}
function radarDish(m) {
  const rings = range(7).map(i => {
    const r = 5.4 * i / 6 + 0.02;
    return range(28).map(j => { const t = TAU * j / 28; return [0.9 + 0.075 * r * r, 1.15 * r * cos(t), 2.6 + 0.72 * r * sin(t)]; });
  });
  m.loft(WHITE, [...rings, ...[...rings].reverse().map(ring => ring.map(([x, y, z]) => [x - 0.25, y, z]))]);
  m.tube(METAL, [0, 0, 0], [0, 0, 1.6], 0.7, { r1: 0.5 });
  m.box(METAL, [0.2, 0, 2.3], [1.6, 1.6, 2.2], 0.2);
  for (const [y, z] of [[3.6, 2.6], [-3.6, 2.6], [0, 5.2], [0, 0]]) m.tube(METAL, [2, y, z], [4.6, 0, 2.6], 0.09, { sides: 5 });
  m.tube(ACCENT, [4.1, 0, 2.6], [5, 0, 2.6], 0.45, { r1: 0.6 });
  m.box(METAL, [-1.6, 0, 1.6], [1.6, 2.2, 1]);
}
function flakBase(m) {
  for (const yaw of [45, 135]) m.box(PAINT, [0, 0, -5.5], [14, 1.3, 0.6], 0.12, { yaw });
  for (const yaw of [45, 135, 225, 315]) {
    const x = 6.6 * cos(rad(yaw)), y = 6.6 * sin(rad(yaw));
    m.tube(METAL, [x, y, -6], [x, y, -4.7], 0.75, { r1: 0.4, sides: 10 });
  }
  m.tube(PAINT, [0, 0, -5.6], [0, 0, -1.6], 0, { profile: [[0, 2.8], [0.25, 2.6], [0.4, 1.6], [1, 1.4]], sides: 18 });
  sandbags(m, 8.2, -5.5, 2, 100, 260);
  m.box(PAINT, [-3.6, 3.4, -5.2], [2.4, 1.4, 1.2], 0.12, { yaw: 25 });
}
function flakHead(m) {
  m.box(PAINT, [0, 0, -0.4], [3.2, 2.6, 2], 0.25);
  for (const y of [2.7, -2.7]) m.box(PAINT, [2.2, y, 0.5], [0.25, 3, 4], 0.08, { pitch: 12 });
  m.box(ACCENT, [2.42, 2.7, 0.7], [0.1, 1, 1], 0.02, { pitch: 12 });
  for (const y of [-0.95, 0.95]) {
    for (const z of [-0.35, 0.75]) m.tube(METAL, [-1.2, y, z], [9.5, y, z], 0, { sides: 10, profile: [[0, 0.5], [0.3, 0.5], [0.31, 0.27], [0.86, 0.22], [0.87, 0.36], [1, 0.5]] });
    m.box(METAL, [-0.4, y * 1.9, 0.4], [1.4, 0.7, 1.7], 0.12);
  }
  m.box(RUBBER, [-2.6, 0, -0.9], [1.3, 1.6, 0.35], 0.1);
  m.box(RUBBER, [-3.2, 0, -0.1], [0.3, 1.6, 1.5], 0.1);
}

const builders = { plane, propeller, propellerBlur, wingWreck, tailWreck, chunk, tankHull, tankTurret, tankGun, bunker, radarBase, radarDish, flakBase, flakHead };
export function buildShapes(name) { const m = new Model(); builders[name](m); return m.shapes; }
