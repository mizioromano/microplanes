// Le regole: porting di Battle.cpp. Lunghezze in centimetri, angoli in radianti, imbardata positiva a destra.
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const { clamp, lerp, degToRad: rad } = THREE.MathUtils;
const rnd = (a, b) => a + Math.random() * (b - a);
const UP = V(0, 1, 0);
const turnTo = (from, to) => { const d = (to - from) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };
const yawOf = d => Math.atan2(d.x, -d.z);
const pitchOf = d => Math.atan2(d.y, Math.hypot(d.x, d.z));
const heading = yaw => V(Math.sin(yaw), 0, -Math.cos(yaw));
const approach = (a, b, dt, speed) => a + (b - a) * clamp(dt * speed, 0, 1);
const color = (r, g, b) => new THREE.Color().setRGB(r, g, b);

export const WAVES = 5, LIVES = 5;
const STAND = 6, CLEAR = 10, RESPAWN = 2;
export const enemyCount = wave => ({ targets: 4 + 2 * wave, tanks: 1 + wave });

class Model {
  alive = false; health = 1; maxHealth = 1; score = 0; shadow = 27; yaw = 0; radius = 6.5; engineName = null; engineVolume = 0;
  root = new THREE.Group(); vel = V();
  constructor(game, team) { this.game = game; this.team = team; this.root.visible = false; game.arena.add(this.root); }
  get pos() { return this.root.position; }
  part(name, parent = this.root) { const m = this.game.art.part(name, this.team); parent.add(m); return m; }
  pivot(x, y, z, parent = this.root) { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.order = 'YXZ'; parent.add(g); return g; }
  place(p, yaw) {
    this.health = this.maxHealth; this.alive = this.root.visible = true; this.vel.set(0, 0, 0);
    this.pos.copy(p); this.yaw = yaw; this.root.rotation.set(0, -yaw, 0, 'YXZ');
    if (this.engineName && !this.engine) this.engine = this.game.sound.play(this.engineName, p, this.engineVolume, true);
  }
  hit(damage) { this.health -= damage; if (this.alive && this.health <= 0) this.die(UP); }
  silence() { this.engine?.stop(); this.engine = null; }
  die(normal) {
    if (!this.alive) return;
    this.alive = this.root.visible = false; this.vel.set(0, 0, 0); this.silence();
    this.game.onDestroyed(this, normal);
  }
  remove() { this.alive = false; this.silence(); this.game.arena.remove(this.root); }
  world(x, y, z, from = this.root) { this.root.updateMatrix(); this.root.updateWorldMatrix(true, true); return this.game.arena.worldToLocal(from.localToWorld(V(x, y, z))); }
  tick() { this.engine?.move(this.pos); }
}

class Plane extends Model {
  isPlane = true; radius = 4; maxHealth = 3; shadow = 24; engineName = 'plane'; engineVolume = 0.35;
  speed = 80; pitch = 0; roll = 0; flying = 0; trail = 0; input = { turn: 0, climb: 0, throttle: 0 };
  constructor(game) {
    super(game, 'ally');
    this.part('plane');
    this.prop = this.pivot(0, 0, -8.6); this.part('propeller', this.prop); this.part('propellerBlur', this.prop);
  }
  get forward() { const c = Math.cos(this.pitch); return V(Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c); }
  launch(p, yaw) { this.speed = 80; this.pitch = this.roll = this.flying = 0; this.place(p, yaw); }
  tick(dt) {
    if (!this.alive) return;
    this.flying += dt;
    const turn = clamp(this.input.turn, -1, 1), climb = clamp(this.input.climb, -1, 1), throttle = clamp(this.input.throttle, -1, 1);
    this.speed = approach(this.speed, throttle >= 0 ? lerp(80, 180, throttle) : lerp(80, 35, -throttle), dt, 2);
    this.yaw += turn * rad(130) * dt;
    this.pitch = approach(this.pitch, climb * rad(50), dt, 4);
    this.roll = approach(this.roll, turn * rad(60), dt, 6);
    this.vel.copy(this.forward).multiplyScalar(this.speed);
    this.root.rotation.set(this.pitch, -this.yaw, -this.roll, 'YXZ');
    this.prop.rotation.z -= rad(1900) * dt;
    this.engine?.rate(lerp(0.75, 1.5, clamp((this.speed - 35) / 145, 0, 1)));
    this.trail -= dt;
    if (this.trail <= 0) {
      this.trail = 0.03;
      const strain = Math.max(Math.abs(this.roll) / rad(60), (this.speed - 120) / 60);
      if (strain > 0.5) for (const s of [-11, 11]) this.game.effects.smoke(this.world(s, 0, -1), V(), 0.7, 0.7, 0, 0.3 * strain);
    }
    const from = this.pos.clone(), to = from.clone().addScaledVector(this.vel, dt), hit = this.game.sweep(from, to, this.radius, m => m !== this);
    if (hit) {
      this.pos.copy(hit.point);
      hit.model?.hit(3);
      this.die(hit.normal);
    } else { this.pos.copy(to); super.tick(); }
  }
}

class Tank extends Model {
  isTank = true; score = 250; engineName = 'tank';
  goal = V(); newGoal = 0; fire = rnd(2, 5); dust = 0; turretYaw = 0; gunPitch = 0;
  constructor(game, team) {
    super(game, team);
    this.maxHealth = team === 'enemy' ? 4 : 6; this.engineVolume = team === 'enemy' ? 0.08 : 0.25;
    this.part('tankHull');
    this.turret = this.pivot(0, -0.3, 0.6); this.part('tankTurret', this.turret);
    this.gun = this.pivot(0, 1.2, -3.6, this.turret); this.part('tankGun', this.gun);
  }
  muzzle() { const p = this.world(0, 0, -9.5, this.gun); return { p, dir: p.clone().sub(this.world(0, 0, 0, this.gun)).normalize() }; }
  drive(forward, turn, dt) {
    this.yaw += clamp(turn, -1, 1) * rad(110) * dt;
    this.root.rotation.y = -this.yaw;
    this.vel.copy(heading(this.yaw)).multiplyScalar(clamp(forward, -1, 1) * 35);
    const next = this.pos.clone().addScaledVector(this.vel, dt);
    if (!this.game.canDrive(this, next)) { this.vel.set(0, 0, 0); return false; }
    this.pos.copy(next);
    return true;
  }
  aim(yaw, pitch, dt) {
    this.turretYaw += clamp(yaw, -1, 1) * rad(100) * dt;
    this.gunPitch = clamp(this.gunPitch + clamp(pitch, -1, 1) * rad(50) * dt, rad(-5), rad(60));
    this.turret.rotation.y = -this.turretYaw; this.gun.rotation.x = this.gunPitch;
  }
  tick(dt) {
    if (!this.alive) return;
    super.tick();
    this.dust -= dt;
    if (this.dust <= 0 && this.vel.length() > 5) {
      this.dust = 0.16;
      this.game.effects.smoke(this.world(Math.random() < 0.5 ? 4.4 : -4.4, -5, this.vel.dot(heading(this.yaw)) > 0 ? 8 : -8), V(0, 5, 0), 1.8, 0.8, 0.4, 0.25);
    }
    if (this.team === 'enemy') this.think(dt);
  }
  think(dt) {
    this.newGoal -= dt;
    const to = this.goal.clone().sub(this.pos);
    if (this.newGoal <= 0 || Math.hypot(to.x, to.z) < 10) {
      this.goal = this.game.findSpot(this.game.room.floor, CLEAR, 20, 40) || this.pos.clone(); this.newGoal = 9; this.vel.set(0, 0, 0);
    } else {
      const off = turnTo(this.yaw, yawOf(to)), aligned = Math.abs(off) < rad(20);
      if (!this.drive(aligned ? 0.7 : 0, off / rad(15), dt) && aligned) this.newGoal = 0;
    }
    const target = this.game.enemyTarget;
    if (!target) return;
    const d = target.pos.clone().sub(this.pos).add(V(0, -1, 0));
    const yawOff = turnTo(this.yaw + this.turretYaw, yawOf(d)), pitchOff = pitchOf(d) - this.gunPitch;
    this.aim(yawOff / rad(10), pitchOff / rad(10), dt);
    this.fire -= dt;
    if (this.fire <= 0 && Math.abs(yawOff) < rad(15)) this.fire = this.game.enemyShoot(this.muzzle().p) ? this.game.reload * 1.3 : 0.5;
  }
}

class Target extends Model {
  constructor(game, kind) {
    super(game, 'enemy');
    this.kind = kind;
    if (kind === 0) { this.maxHealth = 5; this.score = 100; this.part('bunker'); }
    if (kind === 1) { this.maxHealth = 3; this.score = 150; this.part('radarBase'); this.head = this.pivot(0, 2.8, -2.4); this.part('radarDish', this.head); }
    if (kind === 2) { this.maxHealth = 4; this.score = 200; this.fire = rnd(2, 4); this.part('flakBase'); this.head = this.pivot(0, -0.6, 0); this.part('flakHead', this.head); this.aimYaw = this.aimPitch = 0; }
  }
  tick(dt) {
    if (this.kind === 1) this.head.rotation.y -= Math.PI / 2 * dt;
    const target = this.game.enemyTarget;
    if (this.kind !== 2 || !target) return;
    const d = target.pos.clone().sub(this.pos), step = rad(120) * dt;
    this.aimYaw += clamp(turnTo(this.yaw + this.aimYaw, yawOf(d)), -step, step);
    this.aimPitch += clamp(pitchOf(d) - this.aimPitch, -step, step);
    this.head.rotation.set(this.aimPitch, -this.aimYaw, 0, 'YXZ');
    this.fire -= dt;
    if (this.fire <= 0) this.fire = this.game.enemyShoot(this.world(0, 0.5, -10, this.head)) ? this.game.reload : 0.5;
  }
}

export class Game {
  phase = 'noroom'; wave = 0; lives = LIVES; score = 0; inTank = false; launches = 0; switches = 0;
  models = []; shots = []; view = V(0, 160, 0); viewYaw = 0; rumble = 0; notice = '';
  controls = { lx: 0, ly: 0, rx: 0, ry: 0, fire: false };
  toWave = 0; toPlane = 0; toTank = 0; gunWait = 0; bombWait = 0; enemyWait = 0; circle = V(); circleRadius = 60;
  constructor(arena, art, effects, sound) {
    Object.assign(this, { arena, art, effects, sound });
    this.plane = new Plane(this); this.tank = new Tank(this, 'ally');
    this.models.push(this.plane, this.tank);
  }
  get reload() { return Math.max(3.6 - 0.4 * this.wave, 1.6); }
  get enemies() { return this.models.filter(m => m.team === 'enemy' && m.alive).length; }
  get vehicle() { return this.inTank ? this.tank : this.plane; }
  get enemyTarget() { return this.phase === 'playing' && this.vehicle.alive ? this.vehicle : null; }
  get over() { return this.phase === 'won' || this.phase === 'lost'; }

  enter(room) { this.room = this.effects.room = room; this.chooseCircle(); this.start(); }
  /** La stanza è stata aggiornata a partita in corso. */
  update(room) { this.room = this.effects.room = room; this.chooseCircle(); }
  start() {
    for (const m of this.models) if (m.team === 'enemy') m.remove();
    this.models = [this.plane, this.tank]; this.shots = []; this.effects.clear();
    this.wave = this.score = 0; this.lives = LIVES; this.inTank = false;
    this.placeTank(); this.startWave();
    this.toPlane = this.plane.alive ? 0 : RESPAWN;
  }
  startWave() {
    this.wave++; this.phase = 'playing';
    const { targets, tanks } = enemyCount(this.wave);
    let placed = 0;
    for (let i = 0; i < targets; i++) placed += this.spawnTarget(i % 3, i % 2 === 1);
    for (let i = 0; i < tanks; i++) {
      const p = this.findSpot(this.room.floor, CLEAR + 3, 24);
      if (p) { const t = new Tank(this, 'enemy'); t.place(p, rnd(0, 6.28)); this.models.push(t); placed++; }
    }
    if (!placed) { this.phase = 'noroom'; this.notice = 'Non trovo spazio libero\nper gli obiettivi.'; }
  }
  spawnTarget(kind, onTable) {
    const tables = this.room.tables;
    const p = (onTable && tables.length && this.findSpot(tables[Math.floor(Math.random() * tables.length)], 8, 18)) || this.findSpot(this.room.floor, CLEAR, 24);
    if (!p) return 0;
    const t = new Target(this, kind); t.place(p, rnd(0, 6.28)); this.models.push(t);
    return 1;
  }
  findSpot(surface, clearance, distance, tries = 400) {
    const floor = surface === this.room.floor;
    for (let i = 0; i < tries; i++) {
      const p = surface.random(); p.y += STAND;
      const fromPlayer = i < tries / 2 ? 80 : 30, near = i < tries * 0.75 ? distance : 18;
      if (surface.contains(p, clearance)
        && (floor ? this.room.isClear(p, clearance) && Math.hypot(p.x - this.view.x, p.z - this.view.z) > fromPlayer && (i > tries * 0.75 || !this.room.cluttered(p))
          : this.room.boxes.every(b => b.distance(p) > 4))
        && !this.models.some(m => m.alive && m !== this.plane && m.pos.distanceTo(p) < near)) return p;
    }
    return null;
  }
  canDrive(driver, p) {
    if (!this.room.isClear(p, CLEAR)) {
      // Chi si trova già troppo vicino a un ostacolo può almeno allontanarsene.
      return !this.room.isClear(driver.pos, CLEAR) && this.room.isClear(p, 2) && this.gap(p) > this.gap(driver.pos);
    }
    return this.models.every(m => {
      if (m === driver || m === this.plane || !m.alive) return true;
      const d = m.pos.distanceTo(p);
      return d >= 17 || d >= m.pos.distanceTo(driver.pos);
    });
  }
  gap(p) { return Math.min(...this.room.boxes.map(b => b.distance(p)), 1e3) - p.distanceTo(this.circle) * 1e-3; }
  chooseCircle() {
    const y = this.room.floor.o.y + 130;
    for (const r of [100, 80, 60, 45]) for (let i = 0; i < 200; i++) {
      const p = this.room.floor.random(); p.y = y;
      if (this.room.isClear(p, r)) { this.circle = p; this.circleRadius = r * 0.75; return; }
    }
    this.circle = V(this.view.x, y, this.view.z); this.circleRadius = 45;
  }
  circleRoom() {
    const to = this.circle.clone().sub(this.plane.pos), size = Math.hypot(to.x, to.z), inX = to.x / (size || 1), inZ = to.z / (size || 1);
    const k = clamp((size - this.circleRadius) / 25, -1, 1) * 1.5, off = turnTo(this.plane.yaw, yawOf(V(inZ + inX * k, 0, -inX + inZ * k)));
    return { turn: clamp(off / rad(25), -1, 1), climb: clamp(to.y / 40, -1, 1), throttle: -0.5 };
  }
  launchPlane() {
    this.launches++;
    for (const side of [0, 40, -40, 80, -80, 130, -130]) {
      const yaw = this.viewYaw + rad(side), f = heading(yaw), p = this.view.clone().addScaledVector(f, 50).add(V(0, -20, 0));
      if ([0, 50, 100].every(d => this.room.isClear(p.clone().addScaledVector(f, d), 12))) { this.plane.launch(p, yaw); return; }
    }
    this.plane.launch(this.circle.clone(), this.viewYaw);
  }
  /** Il carro del giocatore compare dove si vede bene: davanti a lui, tra uno e due metri e mezzo. */
  placeTank() {
    const f = heading(this.viewYaw);
    let best = null, bestScore = Infinity;
    for (let i = 0; i < 30; i++) {
      const p = this.findSpot(this.room.floor, CLEAR + 3, 26, 40);
      if (!p) continue;
      const d = V(p.x - this.view.x, 0, p.z - this.view.z), dist = d.length(), score = Math.abs(dist - 210) / 100 + (1 - d.dot(f) / dist) * 2;
      if (score < bestScore) { bestScore = score; best = p; }
    }
    if (best) { this.tank.place(best, yawOf(V(best.x - this.view.x, 0, best.z - this.view.z))); this.tank.turretYaw = this.tank.gunPitch = 0; this.tank.aim(0, 0.2, 1); }
  }

  sweep(from, to, r, filter) {
    let hit = this.room.sweep(from, to, r);
    const d = to.clone().sub(from), l2 = d.lengthSq();
    for (const m of this.models) {
      if (!m.alive || !filter(m)) continue;
      const f = from.clone().sub(m.pos), R = m.radius + r, b = f.dot(d), c = f.lengthSq() - R * R;
      let t = 0;
      if (c > 0) { const disc = b * b - l2 * c; if (b >= 0 || disc < 0) continue; t = (-b - Math.sqrt(disc)) / l2; }
      if (t <= 1 && (!hit || t < hit.t)) { const point = from.clone().lerp(to, t); hit = { t, point, normal: point.clone().sub(m.pos).normalize(), model: m, inside: false, what: 'modello' }; }
    }
    return hit;
  }
  shoot(team, p, v, spec) { this.shots.push({ team, p: p.clone(), v, damage: 1, blast: 0, gravity: 0, size: 1, stretch: 1, smoke: 0, smokes: false, age: 0, ...spec }); }
  enemyShoot(p) {
    const target = this.enemyTarget;
    if (!target || this.enemyWait > 0 || target.pos.distanceTo(p) > 350 || this.room.sweep(p, target.pos)) return false;
    // Più nemici che in Unreal, ma i colpi in volo restano schivabili.
    this.enemyWait = Math.max(0.75 - 0.08 * this.wave, 0.35);
    const speed = 80 + 10 * this.wave, lead = Math.min(0.6 * target.pos.distanceTo(p) / speed, 1.5);
    const dir = target.pos.clone().addScaledVector(target.vel, lead).add(V().randomDirection().multiplyScalar(6)).sub(p).normalize();
    this.effects.muzzle(p, dir, true);
    this.shoot('enemy', p, dir.multiplyScalar(speed), { size: 1.3, stretch: 1.6, smokes: true, color: color(1, 0.16, 0.03), halo: [1, 0.2, 0.03] });
    return true;
  }
  assist(p, dir) {
    let best = dir, dot = Math.cos(rad(12));
    for (const m of this.models) {
      const to = m.pos.clone().sub(p), l = to.length(), k = to.divideScalar(l).dot(dir);
      if (m.team === 'enemy' && m.alive && l < 300 && k > dot) { dot = k; best = to; }
    }
    return best.clone();
  }
  bomb() {
    if (this.phase !== 'playing' || this.inTank || !this.plane.alive || this.bombWait > 0) return;
    this.bombWait = 1;
    this.shoot('ally', this.plane.pos.clone().add(V(0, -4, 0)), this.plane.vel.clone().multiplyScalar(0.7), { damage: 5, blast: 22, gravity: 350, size: 1.2, stretch: 2.6, color: color(0.03, 0.035, 0.02) });
  }
  switchVehicle() {
    if (this.phase !== 'playing' && this.phase !== 'cleared') return;
    this.inTank = !this.inTank; this.switches++;
    this.rumble = Math.max(this.rumble, 0.5);
    this.sound.play('change', null, 0.35);
  }
  restart() { if (this.over) this.start(); else if (this.phase !== 'noroom' && !this.inTank) this.launchPlane(); }

  onDestroyed(m, normal) {
    this.effects.explode(m.pos.clone(), normal, 1);
    this.effects.wreck(m, normal);
    if (m === this.vehicle) this.rumble = 1;
    if (m.team === 'enemy') {
      this.score += m.score; m.remove(); this.models = this.models.filter(o => o !== m);
      if (this.phase === 'playing' && !this.enemies) {
        this.phase = this.wave < WAVES ? 'cleared' : 'won'; this.toWave = 4; this.lives++;
        this.sound.play('wave', null, 0.4);
      }
      return;
    }
    if (m.isPlane) this.toPlane = RESPAWN; else this.toTank = RESPAWN;
    const free = m.isPlane && m.flying < 1.5;
    if (this.phase === 'playing' && m === this.vehicle && !free && --this.lives <= 0) { this.phase = 'lost'; this.sound.play('lost', null, 0.4); }
  }
  tickShots(dt) {
    for (const s of [...this.shots]) {
      s.age += dt; s.v.y -= s.gravity * dt;
      const to = s.p.clone().addScaledVector(s.v, dt), hit = this.sweep(s.p, to, s.size, m => m.team !== s.team);
      if (!hit && s.age < 5) {
        s.p.copy(to); s.smoke -= dt;
        if (s.halo) this.effects.halo(to, s.size * 6, s.halo);
        if (s.smokes && s.smoke <= 0) { s.smoke = 0.04; this.effects.smoke(to, V(), 1.1, 0.6, 0.35, 0.4); }
        continue;
      }
      s.dead = true;
      if (!hit) continue;
      if (s.blast) this.effects.explode(hit.point, hit.normal, s.blast / 28); else this.effects.impact(hit.point, hit.normal);
      for (const m of [...this.models]) if (m.alive && m.team !== s.team && (m === hit.model || (s.blast && m.pos.distanceTo(hit.point) < s.blast))) m.hit(s.damage);
    }
    this.shots = this.shots.filter(s => !s.dead);
  }
  tick(dt) {
    this.rumble = Math.max(this.rumble - 2 * dt, 0);
    if (this.phase === 'noroom') return;
    if (this.phase === 'cleared' && (this.toWave -= dt) <= 0) this.startWave();
    this.tickVehicles(dt);
    for (const m of [...this.models]) if (m.alive) m.tick(dt);
    this.tickShots(dt);
    this.effects.tick(dt, this.view, this.models, this.shots);
  }
  tickVehicles(dt) {
    const c = this.controls, { plane, tank } = this;
    for (const k of ['toPlane', 'toTank', 'gunWait', 'bombWait', 'enemyWait']) this[k] -= dt;
    if (plane.alive ? plane.pos.distanceTo(this.view) > 1000 || plane.pos.y < this.room.floor.o.y - 5 : this.toPlane <= 0) this.launchPlane();
    if (!tank.alive && this.toTank <= 0) { this.placeTank(); this.toTank = RESPAWN; }
    const fire = c.fire && !this.over && this.gunWait <= 0;
    if (this.inTank || this.over) plane.input = this.circleRoom();
    else {
      plane.input = { turn: c.rx, climb: c.ry, throttle: c.ly };
      if (fire && plane.alive) {
        this.gunWait = 0.15; this.leftGun = !this.leftGun;
        const nose = plane.world(this.leftGun ? -4.5 : 4.5, -0.4, -6), f = plane.forward;
        this.shoot('ally', nose, this.assist(nose, f).multiplyScalar(450), { size: 0.45, stretch: 11, color: color(1, 0.8, 0.3) });
        this.effects.muzzle(nose, f, false); this.rumble = Math.max(this.rumble, 0.25);
      }
    }
    if (!tank.alive || this.over) return;
    if (!this.inTank) { tank.vel.set(0, 0, 0); return; }
    tank.drive(c.ly, c.lx, dt); tank.aim(c.rx, c.ry, dt);
    if (fire) {
      this.gunWait = 0.6;
      const { p, dir } = tank.muzzle();
      this.effects.muzzle(p, dir, true); this.rumble = Math.max(this.rumble, 0.6);
      this.shoot('ally', p, this.assist(p, dir).multiplyScalar(300), { damage: 2, blast: 9, size: 0.8, stretch: 5, smokes: true, color: color(1, 0.65, 0.15) });
    }
  }
}
