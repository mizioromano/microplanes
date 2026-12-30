// Suoni sintetizzati come nella versione Unreal (Tools/media.py) e collocati nella stanza.
const RATE = 22050;
const hiss = seconds => Float32Array.from({ length: seconds * RATE | 0 }, () => Math.random() * 2 - 1);
function lowPass(s, start, end = start) {
  let y = 0;
  return s.map((x, i) => y += (1 - Math.exp(-2 * Math.PI * start * (end / start) ** (i / s.length) / RATE)) * (x - y));
}
function boom(seconds, cut, thump) {
  const body = lowPass(lowPass(hiss(seconds), cut, 90), cut * 1.5, 120), crack = hiss(seconds);
  let phase = 0;
  return body.map((b, i) => {
    const t = i / RATE;
    phase += 2 * Math.PI * thump * (0.45 + 0.55 * Math.exp(-t * 9)) / RATE;
    const fade = Math.exp(-t * 4.5 / seconds) * (1 - t / seconds);
    return Math.tanh(3.2 * (b * 2.6 * fade + Math.sin(phase) * 0.55 * Math.exp(-t * 7 / seconds) + crack[i] * 0.55 * Math.exp(-t * 70)));
  });
}
function motor(base, rough) {
  const n = RATE, raw = lowPass(hiss(1.25), 900), extra = raw.length - n;
  return Float32Array.from({ length: n }, (_, i) => {
    const t = i / RATE, grain = i >= extra ? raw[i] : raw[i] * i / extra + raw[n + i] * (1 - i / extra);
    let tone = 0;
    for (const k of [1, 2, 3, 4, 6, 9]) tone += Math.sin(2 * Math.PI * base * k * t + k * k) / k ** 0.8;
    return Math.tanh(tone * 0.55 * (0.72 + 0.28 * Math.sin(Math.PI * base * t)) + grain * rough);
  });
}
function chime(notes, step) {
  return Float32Array.from({ length: (notes.length * step + 0.35) * RATE | 0 }, (_, i) => {
    const t = i / RATE;
    return notes.reduce((s, f, k) => { const u = t - k * step; return u < 0 ? s : s + Math.sin(2 * Math.PI * f * u) * Math.exp(-u * 9) * Math.min(u * 200, 1) * 0.5; }, 0);
  });
}

export class Sound {
  /** Va chiamato durante un tocco, altrimenti il browser tiene muto l'audio. */
  start() {
    if (this.context) { this.context.resume(); return; }
    const c = this.context = new AudioContext();
    this.out = c.createDynamicsCompressor();
    this.out.connect(c.destination);
    const make = samples => {
      const peak = samples.reduce((m, s) => Math.max(m, Math.abs(s)), 0), b = c.createBuffer(1, samples.length, RATE);
      b.copyToChannel(samples.map(s => s / peak * 0.9), 0);
      return b;
    };
    this.buffers = {
      shot: make(boom(0.16, 4200, 190)), cannon: make(boom(0.7, 2200, 95)), explosion: make(boom(1.9, 1700, 62)),
      plane: make(motor(84, 1.2)), tank: make(motor(44, 2.2)),
      change: make(chime([523, 784], 0.09)), wave: make(chime([523, 659, 784, 1047], 0.12)), lost: make(chime([392, 330, 262], 0.2)),
    };
  }
  setListener(p, f) {
    if (!this.context) return;
    const l = this.context.listener;
    if (l.positionX) {
      l.positionX.value = p.x / 100; l.positionY.value = p.y / 100; l.positionZ.value = p.z / 100;
      l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z;
    } else { l.setPosition(p.x / 100, p.y / 100, p.z / 100); l.setOrientation(f.x, f.y, f.z, 0, 1, 0); }
  }
  play(name, position, volume, loop = false) {
    if (!this.context) return null;
    const c = this.context, source = c.createBufferSource(), gain = c.createGain();
    source.buffer = this.buffers[name];
    source.loop = loop;
    source.playbackRate.value = loop || !position ? 1 : 0.92 + Math.random() * 0.16;
    gain.gain.value = volume;
    source.connect(gain);
    let panner = null;
    if (position) {
      panner = c.createPanner();
      panner.panningModel = 'equalpower';
      panner.refDistance = 0.6;
      gain.connect(panner).connect(this.out);
    } else gain.connect(this.out);
    source.start();
    const handle = {
      move: p => { if (panner) { panner.positionX.value = p.x / 100; panner.positionY.value = p.y / 100; panner.positionZ.value = p.z / 100; } },
      rate: r => { source.playbackRate.value = r; },
      stop: () => { source.stop(); (panner || gain).disconnect(); },
    };
    if (position) handle.move(position);
    source.onended = () => (panner || gain).disconnect();
    return handle;
  }
}
