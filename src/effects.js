// Fumo, fuoco, scintille, rottami, bruciature e ombre morbide. Stessi numeri di BattleEffects.cpp.
import * as THREE from 'three';
import { puffTexture } from './art.js';
const MAX_PUFFS = 420, MAX_GROUND = 60, MAX_BURNS = 20, MAX_DEBRIS = 24, MAX_SHOTS = 80;
const BURN_LIFE = 14, DEBRIS_LIFE = 4;
const rnd = (a, b) => a + Math.random() * (b - a);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const ball = () => V().randomDirection();
const lerp = THREE.MathUtils.lerp;

const COLOR_OUT = `vec3 rgb = linearToOutputTexel(vec4(min(vC.rgb, 1.0), 1.0)).rgb; float a = texture2D(map, vU).r * vC.a;
  gl_FragColor = vec4(rgb * a, a * (1.0 - vG));`;

export class Effects {
  puffs = []; burns = []; debris = []; damageSmoke = 0; flash = 0;
  constructor(arena, art, sound) {
    this.art = art; this.sound = sound; this.arena = arena;
    const map = puffTexture(), quad = new THREE.PlaneGeometry(1, 1);
    // Fumo e fuoco: quadrati sempre rivolti al giocatore.
    const g = this.puffGeometry = new THREE.InstancedBufferGeometry();
    g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv);
    for (const [name, size] of [['center', 4], ['tint', 4], ['extra', 2]]) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * size), size);
      a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a);
    }
    g.instanceCount = 0;
    const blending = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
    this.view = { value: V() };
    this.sprites = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...blending, uniforms: { map: { value: map }, view: this.view },
      vertexShader: `attribute vec4 center, tint; attribute vec2 extra; uniform vec3 view; varying vec4 vC; varying vec2 vU; varying float vG;
        void main() { vC = tint; vU = uv; vG = extra.y;
          vec3 n = normalize(view - center.xyz + vec3(0.0, 0.0, 1e-3)), r = normalize(cross(vec3(0.0, 1.0, 1e-3), n)), u = cross(n, r);
          float c = cos(extra.x), s = sin(extra.x); vec2 p = mat2(c, s, -s, c) * position.xy * center.w;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(center.xyz + r * p.x + u * p.y, 1.0); }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vC; varying vec2 vU; varying float vG; void main() { ${COLOR_OUT} }`,
    }));
    this.sprites.renderOrder = 10;
    // Bruciature e ombre: quadrati stesi sulle superfici.
    const gg = quad.clone();
    gg.setAttribute('tint', new THREE.InstancedBufferAttribute(new Float32Array(MAX_GROUND * 4), 4).setUsage(THREE.DynamicDrawUsage));
    this.ground = new THREE.InstancedMesh(gg, new THREE.ShaderMaterial({
      ...blending, uniforms: { map: { value: map } },
      vertexShader: `attribute vec4 tint; varying vec4 vC; varying vec2 vU; varying float vG;
        void main() { vC = tint; vU = uv; vG = 0.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vC; varying vec2 vU; varying float vG; void main() { ${COLOR_OUT} }`,
    }), MAX_GROUND);
    this.ground.renderOrder = -4;
    // Proiettili.
    this.shots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ toneMapped: false }), MAX_SHOTS);
    this.shots.setColorAt(0, new THREE.Color());
    for (const m of [this.sprites, this.ground, this.shots]) { m.frustumCulled = false; arena.add(m); }
    this.light = new THREE.PointLight(0xffa040, 0, 1.6, 2);
    arena.add(this.light);
  }

  add(p) {
    if (this.puffs.length >= MAX_PUFFS) this.puffs.shift();
    this.puffs.push({ age: 0, drag: 0, gravity: 0, glow: 0, roll: rnd(0, 6.28), ...p });
  }
  smoke(at, velocity, size, life, dark, opacity) {
    const g = 1 - dark;
    this.add({ p: at.clone(), v: velocity.clone().addScaledVector(ball(), size), a: [g, g, g, opacity], b: [g * 1.2, g * 1.2, g * 1.2, 0], s0: size, s1: size * 3, life, drag: 1.5, gravity: -8 });
  }
  halo(at, size, color) { this.add({ p: at.clone(), v: V(), a: [...color, 0.7], b: [...color, 0], s0: size, s1: size * 0.6, life: 0.05, glow: 1 }); }
  explode(at, normal, size) {
    this.add({ p: at.clone().addScaledVector(normal, 2), v: V(), a: [1, 0.95, 0.75, 1], b: [1, 0.7, 0.2, 0], s0: 26 * size, s1: 40 * size, life: 0.14, glow: 1 });
    this.add({ p: at.clone().addScaledVector(normal, 2), v: V(), a: [1, 0.45, 0.1, 0.55], b: [1, 0.25, 0.03, 0], s0: 45 * size, s1: 70 * size, life: 0.4, glow: 1 });
    for (let i = 0; i < 12 * size; i++) {
      const d = ball().addScaledVector(normal, 0.9).normalize();
      this.smoke(at.clone().addScaledVector(d, 3 * size), d.clone().multiplyScalar(rnd(12, 45) * size).add(V(0, 9, 0)), rnd(6, 10) * size, rnd(1.2, 2.4), rnd(0.8, 0.95), 0.75);
    }
    for (let i = 0; i < 16 * size; i++) {
      const d = ball().addScaledVector(normal, 0.7).normalize(), s = rnd(5, 9) * size;
      this.add({ p: at.clone().addScaledVector(d, 2 * size), v: d.multiplyScalar(rnd(20, 85) * size), a: [1, rnd(0.55, 0.85), 0.18, 1], b: [0.45, 0.06, 0.01, 0], s0: s, s1: s * 2.2, life: rnd(0.3, 0.65), drag: 3.5, glow: 0.5 });
    }
    for (let i = 0; i < 22 * size; i++) this.spark(at, normal, rnd(90, 260) * Math.sqrt(size), rnd(0.35, 0.9), 1.5);
    this.burn(at, normal, 26 * size);
    this.light.position.copy(at).addScaledVector(normal, 5);
    this.flash = Math.max(this.flash, size);
    this.sound.play('explosion', at, Math.min(0.45 + 0.55 * size, 1));
  }
  spark(at, normal, speed, life, size) {
    this.add({ p: at.clone(), v: ball().addScaledVector(normal, 0.8).normalize().multiplyScalar(speed), a: [1, 0.85, 0.4, 1], b: [1, 0.25, 0.02, 0], s0: size, s1: 0.4, life, drag: 1.2, gravity: 300, glow: 1 });
  }
  impact(at, normal) {
    for (let i = 0; i < 6; i++) this.spark(at, normal, rnd(40, 130), rnd(0.15, 0.4), 1.4);
    this.smoke(at, normal.clone().multiplyScalar(14), 2.5, 0.6, 0.45, 0.5);
  }
  muzzle(at, dir, cannon) {
    const s = cannon ? 7 : 3.4;
    this.add({ p: at.clone().addScaledVector(dir, cannon ? 2.5 : 1.2), v: dir.clone().multiplyScalar(40), a: [1, 0.85, 0.45, 1], b: [1, 0.4, 0.05, 0], s0: s, s1: s * 1.5, life: 0.08, glow: 1 });
    if (cannon) for (let i = 0; i < 4; i++) this.smoke(at, dir.clone().multiplyScalar(rnd(10, 50)), 2.5, 0.9, 0.4, 0.45);
    this.sound.play(cannon ? 'cannon' : 'shot', at, cannon ? 0.7 : 0.35);
  }
  burn(at, normal, size) {
    const hit = this.room?.sweep(at.clone().addScaledVector(normal, 3), at.clone().addScaledVector(normal, -9));
    if (!hit) return;
    if (this.burns.length >= MAX_BURNS) this.burns.shift();
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), hit.normal).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), rnd(0, 6.28)));
    this.burns.push({ age: 0, m: new THREE.Matrix4().compose(hit.point.addScaledVector(hit.normal, 0.3), q, V(size, size, 1)) });
  }
  throwPiece(name, model, offset, normal, burning, turn = 0) {
    if (this.debris.length >= MAX_DEBRIS) this.arena.remove(this.debris.shift().mesh);
    const mesh = this.art.part(name, model.team);
    mesh.position.copy(offset).applyQuaternion(model.root.quaternion).add(model.pos).addScaledVector(normal, 3);
    mesh.quaternion.copy(model.root.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), turn));
    this.arena.add(mesh);
    const spin = ball();
    this.debris.push({ mesh, burning, age: 0, smoke: 0, axis: spin, spin: rnd(5, 16), v: ball().multiplyScalar(0.8).add(normal).add(V(0, 0.5, 0)).normalize().multiplyScalar(rnd(70, 170)) });
  }
  wreck(model, normal) {
    if (model.isPlane) {
      this.throwPiece('wingWreck', model, V(5.5, 0, -1), normal, true);
      this.throwPiece('wingWreck', model, V(-5.5, 0, -1), normal, false, Math.PI);
      this.throwPiece('tailWreck', model, V(0, 0, 6), normal, true);
      this.throwPiece('propeller', model, V(0, 0, -9), normal, false);
    } else if (model.isTank) this.throwPiece('tankTurret', model, V(0, 2, 0), normal, true);
    for (let i = 0; i < 4; i++) this.throwPiece('chunk', model, ball().multiplyScalar(3), normal, i === 0);
  }
  clear() { for (const d of this.debris) this.arena.remove(d.mesh); this.debris = []; this.burns = []; this.puffs = []; }

  tick(dt, view, models, shots) {
    this.view.value.copy(view);
    this.flash = Math.max(this.flash - dt * 4, 0);
    this.light.intensity = this.flash * 2.2;
    this.damageSmoke -= dt;
    if (this.damageSmoke <= 0) {
      this.damageSmoke = 0.09;
      for (const m of models) if (m.alive && m.health / m.maxHealth < 0.55) this.smoke(m.pos.clone().add(V(0, 2, 0)), m.vel.clone().multiplyScalar(0.15).add(V(0, 12, 0)), 2.5, 1, 0.85, 0.5);
    }
    this.tickDebris(dt); this.tickPuffs(dt); this.tickGround(dt, models); this.tickShots(shots);
  }
  tickDebris(dt) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i], from = d.mesh.position;
      d.age += dt;
      const left = DEBRIS_LIFE - d.age;
      if (left <= 0) { this.arena.remove(d.mesh); this.debris.splice(i, 1); continue; }
      d.v.y -= 420 * dt;
      const to = from.clone().addScaledVector(d.v, dt), hit = this.room.sweep(from, to, 0.8);
      if (hit) {
        to.copy(hit.point).addScaledVector(hit.normal, hit.inside ? 0.5 : 0.05);
        d.v.reflect(hit.normal).multiplyScalar(0.42); d.spin *= 0.5;
        if (d.v.length() < 18) { d.v.set(0, 0, 0); d.spin = 0; }
      }
      from.copy(to);
      d.mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(d.axis, d.spin * dt));
      if (left < 0.5) d.mesh.scale.setScalar(Math.max(left * 2, 0.01));
      d.smoke -= dt;
      if (d.burning && d.smoke <= 0 && left > 1) { d.smoke = 0.07; this.smoke(to, V(0, 10, 0), 2.2, 0.9, 0.85, 0.5); }
    }
  }
  tickPuffs(dt) {
    const { center, tint, extra } = this.puffGeometry.attributes;
    this.puffs = this.puffs.filter(p => (p.age += dt) < p.life);
    this.puffs.forEach((p, i) => {
      p.v.multiplyScalar(Math.max(1 - p.drag * dt, 0)); p.v.y -= p.gravity * dt; p.p.addScaledVector(p.v, dt);
      const k = p.age / p.life;
      center.setXYZW(i, p.p.x, p.p.y, p.p.z, lerp(p.s0, p.s1, Math.sqrt(k)));
      tint.setXYZW(i, lerp(p.a[0], p.b[0], k), lerp(p.a[1], p.b[1], k), lerp(p.a[2], p.b[2], k), lerp(p.a[3], p.b[3], k));
      extra.setXY(i, p.roll, p.glow);
    });
    this.puffGeometry.instanceCount = this.puffs.length;
    center.needsUpdate = tint.needsUpdate = extra.needsUpdate = true;
  }
  tickGround(dt, models) {
    const tint = this.ground.geometry.attributes.tint, flat = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -Math.PI / 2), turn = new THREE.Quaternion();
    let n = 0;
    this.burns = this.burns.filter(b => (b.age += dt) < BURN_LIFE);
    for (const b of this.burns) { this.ground.setMatrixAt(n, b.m); tint.setXYZW(n++, 0.012, 0.01, 0.008, 0.85 * Math.min((BURN_LIFE - b.age) / 4, 1)); }
    for (const m of models) {
      if (!m.alive || n >= MAX_GROUND) continue;
      const hit = this.room.sweep(m.pos, m.pos.clone().add(V(0, -300, 0)));
      if (!hit) continue;
      const h = m.pos.y - hit.point.y, size = m.shadow * (1 + h / 160);
      turn.setFromAxisAngle(UP, -m.yaw).multiply(flat);
      this.ground.setMatrixAt(n, new THREE.Matrix4().compose(hit.point.add(V(0, 0.35, 0)), turn, V(size * 0.85, size, 1)));
      tint.setXYZW(n++, 0, 0, 0, 0.55 / (1 + h / 60));
    }
    this.ground.count = n; this.ground.instanceMatrix.needsUpdate = tint.needsUpdate = true;
  }
  tickShots(shots) {
    const q = new THREE.Quaternion(), m = new THREE.Matrix4();
    const n = Math.min(shots.length, MAX_SHOTS);
    for (let i = 0; i < n; i++) {
      const s = shots[i];
      q.setFromUnitVectors(V(0, 0, 1), s.v.clone().normalize());
      this.shots.setMatrixAt(i, m.compose(s.p, q, V(s.size, s.size, s.size * s.stretch)));
      this.shots.setColorAt(i, s.color);
    }
    this.shots.count = n; this.shots.instanceMatrix.needsUpdate = this.shots.instanceColor.needsUpdate = true;
  }
}
