import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Art } from './art.js';
import { Effects } from './effects.js';
import { Game } from './game.js';
import { Hud } from './hud.js';
import { Sound } from './sound.js';
import { buildRoom, roomMeshes } from './room.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const { clamp, radToDeg } = THREE.MathUtils;
const $ = id => document.getElementById(id);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFramebufferScaleFactor(1.2);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.05, 30);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.75;
const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.003; sun.shadow.radius = 2;
scene.add(sun, sun.target);

/** Tutto il gioco sta qui dentro, in centimetri. La sua posa segue il pavimento vero. */
const arena = new THREE.Group();
arena.matrixAutoUpdate = false;
arena.matrix.makeScale(0.01, 0.01, 0.01);
scene.add(arena);

const art = new Art(), sound = new Sound(), effects = new Effects(arena, art, sound), game = new Game(arena, art, effects, sound), hud = new Hud(arena);
art.preload();

let roomView = null, notice = '', demo = false, tilt = false, surfaces = false;
function showRoom(room, meshes) {
  if (roomView) { arena.remove(roomView.group); roomView.group.traverse(o => o.geometry?.dispose()); }
  roomView = roomMeshes(room, meshes);
  roomView.overlay.visible = surfaces;
  arena.add(roomView.group);
  // L'ombra copre il pavimento della stanza, fino a 6 metri.
  const f = room.floor, c = arena.localToWorld(f.at((f.min[0] + f.max[0]) / 2, (f.min[1] + f.max[1]) / 2));
  const half = clamp(Math.hypot(f.max[0] - f.min[0], f.max[1] - f.min[1]) / 200, 1, 3);
  sun.target.position.copy(c); sun.position.copy(c).add(V(-1.2, 4, 1.6));
  Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 0.5, far: 7.5 });
  sun.shadow.camera.updateProjectionMatrix();
}
function toggleSurfaces() { surfaces = !surfaces; if (roomView) roomView.overlay.visible = surfaces; }

// ---------- Stanza dal visore ----------
const scan = { signature: '', stable: 0, waited: 0, wait: 0, floorPlane: null, floorStart: null, virtual: false, asked: false };
const CM = new THREE.Matrix4().makeScale(100, 100, 100), M = new THREE.Matrix4().makeScale(0.01, 0.01, 0.01);

function readRoom(frame, space) {
  const inverse = arena.matrix.clone().invert(), planes = [], meshes = [];
  let floor = null;
  const local = s => {
    const pose = frame.getPose(s, space);
    // Da metri a centimetri, restando una trasformazione rigida.
    return pose && inverse.clone().multiply(new THREE.Matrix4().fromArray(pose.transform.matrix)).multiply(M);
  };
  for (const p of frame.detectedPlanes || []) {
    const matrix = local(p.planeSpace);
    if (!matrix || p.polygon.length < 3) continue;
    const outline = p.polygon.map(q => [q.x * 100, q.z * 100]);
    if (outline.length > 3 && outline[0][0] === outline.at(-1)[0] && outline[0][1] === outline.at(-1)[1]) outline.pop();
    const label = (p.semanticLabel || '').toLowerCase();
    planes.push({ matrix, outline, label, source: p });
  }
  for (const m of frame.detectedMeshes || []) {
    const matrix = local(m.meshSpace);
    if (matrix) meshes.push({ matrix, vertices: m.vertices.map(x => x * 100), indices: m.indices, label: (m.semanticLabel || '').toLowerCase() });
  }
  const room = buildRoom(planes, meshes, game.view);
  if (room) floor = planes.find(p => p.matrix && room.floor.o.distanceTo(V().setFromMatrixPosition(p.matrix)) < 0.01 && (p.label === 'floor' || !p.label))?.source;
  return { room, meshes, floor };
}
function virtualRoom() {
  const c = game.view, wall = 200, outline = [[-wall, -wall], [wall, -wall], [wall, wall], [-wall, wall]];
  return { room: buildRoom([{ matrix: new THREE.Matrix4().setPosition(c.x, 0, c.z), outline, label: 'floor' }], [], c), meshes: [] };
}
function trackRoom(frame, space, dt) {
  // Se il visore ricentra lo spazio, la partita resta attaccata al pavimento vero.
  if (scan.floorPlane && frame.detectedPlanes?.has(scan.floorPlane)) {
    const pose = frame.getPose(scan.floorPlane.planeSpace, space);
    if (pose) arena.matrix.fromArray(pose.transform.matrix).multiply(scan.floorStart);
  }
  arena.updateMatrixWorld(true);
  scan.waited += dt;
  if ((scan.wait -= dt) > 0) return;
  scan.wait = 0.4;
  const planes = [...(frame.detectedPlanes || [])], meshes = [...(frame.detectedMeshes || [])];
  const signature = planes.map(p => (p.semanticLabel || '?') + p.lastChangedTime).join() + '|' + meshes.map(m => (m.semanticLabel || '?') + m.lastChangedTime).join();
  scan.stable = signature === scan.signature ? scan.stable + 1 : 0;
  scan.signature = signature;
  if (planes.length && scan.stable === 3) {
    const { room, meshes: found, floor } = readRoom(frame, space);
    if (room) {
      const first = !game.room || scan.virtual;
      if (floor && floor !== scan.floorPlane) {
        const pose = frame.getPose(floor.planeSpace, space);
        scan.floorPlane = floor; scan.floorStart = new THREE.Matrix4().fromArray(pose.transform.matrix).invert().multiply(arena.matrix);
      }
      scan.virtual = false; notice = '';
      if (first) game.enter(room); else game.update(room);
      showRoom(room, found);
      return;
    }
  }
  if (!game.room) {
    if (scan.waited < 5) notice = 'Leggo la tua stanza...';
    else { notice = 'Non trovo la tua stanza.\nY: fai la scansione adesso\nA: gioca su un pavimento libero'; scan.asked = true; }
  }
}
function playVirtual() { const { room, meshes } = virtualRoom(); scan.virtual = true; scan.asked = false; notice = ''; game.enter(room); showRoom(room, meshes); }

// ---------- Controller ----------
const pressed = {};
const tilting = { neutral: null, turn: 0, climb: 0, launch: -1 };
const ray = { p: V(), q: new THREE.Quaternion() };
function shape(degrees) { return Math.sign(degrees) * Math.min(Math.max(Math.abs(degrees) - 3, 0) / 32, 1); }
function readTilt(dt) {
  const f = V(0, 0, -1).applyQuaternion(ray.q), r = V(1, 0, 0).applyQuaternion(ray.q), u = V(0, 1, 0).applyQuaternion(ray.q);
  const pitch = radToDeg(Math.asin(clamp(f.y, -1, 1))), roll = radToDeg(Math.atan2(-r.y, u.y));
  if (tilting.launch !== game.launches) { tilting.launch = game.launches; tilting.neutral = null; }
  if (!tilting.neutral) { tilting.neutral = { pitch, roll }; tilting.turn = tilting.climb = 0; }
  const k = Math.min(dt * 10, 1), dRoll = ((roll - tilting.neutral.roll + 540) % 360) - 180;
  tilting.turn += (shape(dRoll) - tilting.turn) * k; tilting.climb += (shape(pitch - tilting.neutral.pitch) - tilting.climb) * k;
}
const toggleTilt = () => { tilt = !tilt; tilting.neutral = null; };
function readControllers(session, frame, space, dt) {
  const now = {}, c = { lx: 0, ly: 0, rx: 0, ry: 0, fire: false };
  let hand = null;
  for (const s of session.inputSources) {
    const g = s.gamepad;
    if (!g || s.hand) continue;
    const x = g.axes[2] || 0, y = g.axes[3] || 0, down = i => !!g.buttons[i]?.pressed;
    if (s.handedness === 'left') { c.lx = x; c.ly = -y; now.x = down(4); now.y = down(5); }
    if (s.handedness === 'right') {
      c.rx = x; c.ry = -y; c.fire = down(0); now.bomb = down(1); now.a = down(4); now.b = down(5);
      const pose = frame.getPose(s.targetRaySpace, space), grip = s.gripSpace && frame.getPose(s.gripSpace, space);
      if (pose) { ray.q.copy(pose.transform.orientation); const p = (grip || pose).transform.position; hand = arena.worldToLocal(V(p.x, p.y, p.z)); }
    }
    if (game.rumble > 0) g.hapticActuators?.[0]?.pulse?.(Math.min(game.rumble, 1), 30);
  }
  const hit = k => now[k] && !pressed[k];
  if (scan.asked) {
    if (hit('a')) playVirtual();
    if (hit('y')) { scan.asked = false; scan.waited = 0; session.initiateRoomCapture?.().catch(() => {}); }
  } else {
    if (hit('a')) game.restart();
    if (hit('y')) toggleSurfaces();
    if (hit('b')) game.switchVehicle();
    if (hit('x')) toggleTilt();
    if (hit('bomb')) game.bomb();
  }
  Object.assign(pressed, now);
  if (!game.inTank) {
    c.ry = -c.ry; // Come una vera cloche: indietro sale.
    if (tilt) { readTilt(dt); c.rx = tilting.turn; c.ry = tilting.climb; }
  }
  game.controls = c;
  return hand;
}

// ---------- Prova sul PC ----------
const keys = new Set();
addEventListener('keydown', e => {
  if (!demo || e.repeat) return;
  keys.add(e.code);
  ({ KeyB: () => game.switchVehicle(), KeyN: () => game.bomb(), KeyR: () => game.restart(), KeyY: toggleSurfaces })[e.code]?.();
  if (/Arrow|Space/.test(e.code)) e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));
function startDemo() {
  demo = true; document.body.classList.add('playing');
  const block = (x, y, z, w, h, d, label) => {
    const g = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w - 1, h - 1, d - 1).translate(x, y - 0.5, z), new THREE.MeshStandardMaterial({ color: label === 'couch' ? 0x44586e : 0x7a5a3c, roughness: 0.85 }));
    arena.add(mesh);
    return { matrix: new THREE.Matrix4().setPosition(x, y, z), vertices: g.attributes.position.array, indices: g.index.array, label };
  };
  const flat = (x, y, z, w, d, label) => ({ matrix: new THREE.Matrix4().setPosition(x, y, z), outline: [[-w, -d], [w, -d], [w, d], [-w, d]], label });
  const up = (x, z, turn, w) => ({ matrix: new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.PI / 2, 0, turn, 'YXZ')).setPosition(x, 130, z), outline: [[-w, -130], [w, -130], [w, 130], [-w, 130]], label: 'wall' });
  const meshes = [block(-120, 38, -190, 130, 76, 70, 'table'), block(150, 40, -90, 80, 80, 180, 'couch')];
  const planes = [flat(0, 0, -60, 220, 220, 'floor'), flat(0, 260, -60, 220, 220, 'ceiling'), flat(-120, 76, -190, 65, 35, 'table'), up(0, -280, 0, 220), up(0, 160, 0, 220)];
  const side = a => ({ matrix: new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(a, 130, -60), outline: [[-130, -220], [130, -220], [130, 220], [-130, 220]], label: 'wall' });
  planes.push(side(-220), side(220));
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(440, 440).rotateX(-Math.PI / 2).translate(0, -0.6, -60), new THREE.MeshStandardMaterial({ color: 0x8b8174, roughness: 0.9 }));
  const back = new THREE.Mesh(new THREE.BoxGeometry(441, 261, 441).translate(0, 130, -60), new THREE.MeshStandardMaterial({ color: 0xb9bfc4, roughness: 1, side: THREE.BackSide }));
  arena.add(floor, back);
  camera.position.set(0, 1.75, 1.2); camera.lookAt(0, 0.75, -1.2);
  arena.updateMatrixWorld(true);
  game.view = V(0, 165, 60);
  const room = buildRoom(planes, meshes, game.view);
  game.enter(room); showRoom(room, meshes);
  for (const o of roomView.group.children) if (o.renderOrder === -10) o.visible = false; // Qui i mobili si vedono davvero.
}
function readKeys() {
  const axis = (a, b) => (keys.has(b) ? 1 : 0) - (keys.has(a) ? 1 : 0), ry = axis('ArrowUp', 'ArrowDown');
  return { lx: axis('KeyA', 'KeyD'), ly: axis('KeyS', 'KeyW'), rx: axis('ArrowLeft', 'ArrowRight'), ry: game.inTank ? -ry : ry, fire: keys.has('Space') };
}

// ---------- Ciclo ----------
let last = 0, slow = 0;
renderer.setAnimationLoop((time, frame) => {
  const raw = (time - last) / 1000, dt = clamp(raw, 0, 0.05);
  last = time;
  const session = renderer.xr.getSession();
  let hand = null;
  if (session && frame) {
    const space = renderer.xr.getReferenceSpace(), pose = frame.getViewerPose(space);
    if (session.visibilityState !== 'visible') return renderer.render(scene, camera);
    if (pose) {
      const t = pose.transform, q = new THREE.Quaternion().copy(t.orientation);
      const toArena = arena.matrix.clone().invert(), f = V(0, 0, -1).applyQuaternion(q).transformDirection(toArena);
      game.view = V(t.position.x, t.position.y, t.position.z).applyMatrix4(toArena);
      if (Math.hypot(f.x, f.z) > 0.2) game.viewYaw = Math.atan2(f.x, -f.z);
      sound.setListener(game.view, f);
    }
    trackRoom(frame, space, dt);
    hand = readControllers(session, frame, space, dt);
    // Se il visore non regge, si rinuncia alle ombre vere: restano quelle morbide.
    slow = raw > 1 / 55 && raw < 0.5 ? slow + raw : Math.max(slow - raw * 0.5, 0);
    if (slow > 4 && sun.castShadow) sun.castShadow = false;
  } else if (demo) {
    game.controls = readKeys();
    sound.setListener(game.view, V(0, 0, -1));
  } else return;
  game.tick(dt);
  hud.tick(dt, game, { tilt, hand, notice, keyboard: demo });
  renderer.render(scene, camera);
});

// ---------- Pagina ----------
const status = t => { $('status').textContent = t; };
async function enterAr() {
  sound.start();
  try {
    const session = await navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['local-floor'], optionalFeatures: ['plane-detection', 'mesh-detection', 'layers'] });
    session.addEventListener('end', () => { sound.context.suspend(); location.reload(); });
    const rates = session.supportedFrameRates;
    if (rates && [...rates].includes(72)) session.updateTargetFrameRate(72).catch(() => {});
    await renderer.xr.setSession(session);
    document.body.classList.add('playing');
  } catch (e) { status('Il visore non ha avviato la realtà mista: ' + e.message); }
}
$('ar').addEventListener('click', enterAr);
$('demo').addEventListener('click', () => { sound.start(); startDemo(); });
if (!navigator.xr) status('Questo browser non ha la realtà mista: apri la pagina dal browser del Quest 3. Qui puoi provarlo con la tastiera.');
else navigator.xr.isSessionSupported('immersive-ar').then(ok => {
  $('ar').disabled = !ok;
  status(ok ? 'Pronto. Alla prima partita il Quest chiede il permesso di leggere la stanza: accettalo.' : 'Realtà mista non disponibile qui: apri la pagina dal browser del Quest 3. Qui puoi provarlo con la tastiera.');
}).catch(e => status('Realtà mista bloccata: ' + e.message));
addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return;
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight);
});
if (new URLSearchParams(location.search).has('test')) window.micro = { game, effects, renderer, scene, camera, scan, arena, sun, hud, V, get roomView() { return roomView; } };
