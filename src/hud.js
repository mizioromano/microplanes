// Scritte e segnali: pannello di gioco, cartellino sul controller, freccia e anello sul veicolo da prendere.
import * as THREE from 'three';
import { WAVES } from './game.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const GREEN = '#7dff8a', AMBER = '#ffd35a', RED = '#ff7a66';

/** Un cartello disegnato su canvas; lines: [{t, size, color}] oppure righe di pezzi affiancati. */
class Panel {
  key = '';
  constructor(parent, width, w, h, { onTop = true } = {}) {
    this.canvas = document.createElement('canvas'); this.canvas.width = w; this.canvas.height = h;
    this.texture = new THREE.CanvasTexture(this.canvas); this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width * h / w), new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: !onTop, depthWrite: false, toneMapped: false }));
    this.mesh.renderOrder = 20; parent.add(this.mesh);
  }
  draw(lines, border = GREEN) {
    const key = JSON.stringify(lines) + border;
    if (key === this.key) return;
    this.key = key;
    const c = this.canvas.getContext('2d'), { width: w, height: h } = this.canvas;
    c.clearRect(0, 0, w, h);
    c.fillStyle = 'rgba(8,14,12,.72)'; c.strokeStyle = border; c.lineWidth = 5;
    c.beginPath(); c.roundRect(5, 5, w - 10, h - 10, 34); c.fill(); c.stroke();
    c.textBaseline = 'middle';
    const rows = lines.map(l => Array.isArray(l) ? l : [l]), sizes = rows.map(r => Math.max(...r.map(p => p.size)));
    let y = (h - sizes.reduce((s, x) => s + x * 1.25, 0)) / 2;
    rows.forEach((row, i) => {
      const font = p => `${p.weight || 700} ${p.size}px system-ui, "Segoe UI", Roboto, sans-serif`;
      const widths = row.map(p => { c.font = font(p); return c.measureText(p.t).width + (p.key ? p.size * 0.7 : 0); }), gap = 26;
      let x = (w - widths.reduce((s, a) => s + a, 0) - gap * (row.length - 1)) / 2;
      const mid = y + sizes[i] * 0.62;
      row.forEach((p, k) => {
        c.font = font(p);
        if (p.key) { c.fillStyle = p.color || AMBER; c.beginPath(); c.roundRect(x, mid - p.size * 0.6, widths[k], p.size * 1.2, p.size * 0.35); c.fill(); }
        c.fillStyle = p.key ? '#10150f' : p.color || '#fff';
        c.fillText(p.t, x + (p.key ? p.size * 0.35 : 0), mid + p.size * 0.04);
        x += widths[k] + gap;
      });
      y += sizes[i] * 1.25;
    });
    this.texture.needsUpdate = true;
  }
}

export class Hud {
  time = 0; moving = true; seen = 0; beamAge = 9;
  constructor(arena) {
    this.arena = arena;
    this.main = new Panel(arena, 84, 1280, 330);
    this.main.mesh.position.set(0, 160, -150);
    this.tag = new Panel(arena, 32, 640, 230);
    this.hand = new Panel(arena, 17, 640, 520);
    const green = { color: 0x5dff70, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide };
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(2.6, 5, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ ...green, depthTest: false, opacity: 0.95 }));
    this.arrow.renderOrder = 19;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ ...green }));
    this.ring.renderOrder = 6;
    this.wave = new THREE.Mesh(this.ring.geometry, new THREE.MeshBasicMaterial({ ...green }));
    this.wave.renderOrder = 6;
    // Il raggio che, quando premi B, va dal veicolo che lasci a quello che prendi.
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1, true), new THREE.MeshBasicMaterial({ ...green, blending: THREE.AdditiveBlending }));
    this.beam.renderOrder = 18;
    arena.add(this.arrow, this.ring, this.wave, this.beam);
  }
  face(mesh, view) { mesh.lookAt(this.arena.localToWorld(view.clone())); }

  tick(dt, game, { tilt, hand, notice, keyboard }) {
    this.time += dt;
    const { view } = game, B = 'B';
    const playing = game.phase === 'playing', over = game.over, active = playing || game.phase === 'cleared';
    // Pannello principale: fermo nella stanza, ti raggiunge solo se ti giri o ti sposti.
    const want = view.clone().add(V(Math.sin(game.viewYaw) * 150, 34, -Math.cos(game.viewYaw) * 150));
    const off = this.main.mesh.position.distanceTo(want);
    this.moving = off > (this.moving ? 3 : 70);
    if (this.moving) this.main.mesh.position.lerp(want, Math.min(dt * 4, 1));
    this.face(this.main.mesh, view);
    if (notice || game.phase === 'noroom') this.main.draw((notice || game.notice).split('\n').map(t => ({ t, size: 58 })), AMBER);
    else if (playing) this.main.draw([
      [{ t: game.inTank ? 'GUIDI IL CARRO' : tilt ? 'PILOTI L’AEREO (inclinazione)' : 'PILOTI L’AEREO', size: 60, color: GREEN }, { t: `Ondata ${game.wave}/${WAVES}`, size: 50 }],
      [{ t: `Nemici ${game.enemies}`, size: 56, color: RED }, { t: `Vite ${game.lives}`, size: 56 }, { t: `Punti ${game.score}`, size: 56 }],
      [{ t: B, size: 46, key: true }, { t: game.inTank ? 'torna sull’aereo' : 'prendi il carro armato verde', size: 48, color: AMBER }]]);
    else if (game.phase === 'cleared') this.main.draw([{ t: `Ondata ${game.wave} superata!`, size: 84, color: GREEN }, { t: `Punti ${game.score}   Vite ${game.lives}`, size: 58 }]);
    else this.main.draw([{ t: game.phase === 'won' ? 'VITTORIA!' : 'SCONFITTA', size: 96, color: game.phase === 'won' ? GREEN : RED }, { t: `Punti ${game.score}`, size: 58 },
      [{ t: keyboard ? 'R' : 'A', size: 50, key: true }, { t: 'gioca ancora', size: 52 }]], game.phase === 'won' ? GREEN : RED);

    // Il veicolo che puoi prendere: freccia che rimbalza e cartello, visibili anche dietro i mobili.
    const other = game.inTank ? game.plane : game.tank, showOther = active && other.alive;
    this.arrow.visible = this.tag.mesh.visible = showOther;
    if (showOther) {
      const bounce = Math.abs(Math.sin(this.time * 3)) * 3, scale = Math.max(other.pos.distanceTo(view) / 170, 0.7);
      this.arrow.position.copy(other.pos).add(V(0, 9 + 3 * scale + bounce, 0)); this.arrow.scale.setScalar(scale); this.arrow.rotation.y = this.time * 2;
      this.tag.mesh.position.copy(other.pos).add(V(0, 10 + 15 * scale, 0)); this.tag.mesh.scale.setScalar(scale);
      this.face(this.tag.mesh, view);
      this.tag.draw([[{ t: 'Premi', size: 62 }, { t: B, size: 70, key: true }], { t: game.inTank ? 'torna sull’aereo' : 'guida questo carro', size: 58, color: GREEN }]);
    }
    // Anello a terra attorno al tuo carro: pulsa se è libero, fisso se lo guidi.
    this.ring.visible = active && game.tank.alive;
    if (this.ring.visible) {
      this.ring.position.copy(game.tank.pos).add(V(0, -5.4, 0));
      this.ring.scale.setScalar(game.inTank ? 12 : 12 + 2 * Math.sin(this.time * 5)); this.ring.material.opacity = game.inTank ? 0.55 : 0.9;
    }
    // Passaggio di comando.
    if (this.seen !== game.switches) { this.seen = game.switches; this.beamAge = 0; }
    this.beamAge += dt;
    const k = this.beamAge / 0.7, a = game.inTank ? game.plane : game.tank, b = game.vehicle;
    this.beam.visible = this.wave.visible = active && k < 1 && b.alive;
    if (this.beam.visible) {
      const d = b.pos.clone().sub(a.pos);
      this.beam.position.copy(a.pos).addScaledVector(d, 0.5);
      this.beam.quaternion.setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
      this.beam.scale.set(1 + k, d.length(), 1 + k); this.beam.material.opacity = 0.8 * (1 - k);
      this.wave.position.copy(b.pos); this.wave.scale.setScalar(6 + 34 * k); this.wave.material.opacity = 1 - k;
    }
    // Cartellino sopra il controller destro, con i comandi del veicolo che hai adesso.
    this.hand.mesh.visible = !!hand && active;
    if (this.hand.mesh.visible) {
      this.hand.mesh.position.copy(hand).add(V(0, 15, 0)); this.face(this.hand.mesh, view);
      const row = (key, t) => [{ t: key, size: 44, key: true }, { t, size: 44, weight: 600 }];
      this.hand.draw(game.inTank
        ? [{ t: 'CARRO', size: 52, color: GREEN }, row('Sinistra', 'guida'), row('Destra', 'torretta'), row('Grilletto', 'spara'), row('B', 'torna sull’aereo')]
        : [{ t: 'AEREO', size: 52, color: GREEN }, row('Grilletto', 'spara'), row('Grip', 'bomba'), row('X', tilt ? 'vola con levetta' : 'vola inclinando'), row('B', 'prendi il carro')]);
    }
  }
}
