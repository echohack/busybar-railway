import { Canvas, hex, mix, smoothstep, mulberry32, makeLoopedNoise2D, type RGB } from './canvas.js';
import type { Scene } from './scene.js';

const W = 72;
const H = 16;
const FPS = 30;
const FRAMES = 900;

const DARK = hex('#131415');
const SKY_TOP = hex('#07060d');
const SKY_HORIZON = hex('#1b0f33');
const HILL_FAR = hex('#2a1c4e');
const HILL_CREST = hex('#3d2a68');
const HILL_NEAR = hex('#080410');
const BALLAST = hex('#131415');
const SLEEPER = hex('#1d1b22');
const RAIL = hex('#3a3e46');
const RAIL_TOP = hex('#6b7280');
const STEEL = hex('#2c2f35');
const STEEL_LIT = hex('#41454e');
const SLATE_LIGHT = hex('#7d83a5');
const SLATE = hex('#5e6881');
const SLATE_DARK = hex('#3a4151');
const GLASS = hex('#141826');
const BAND = hex('#e3cc88');
const PASSENGER = hex('#8a5560');
const HEADLIGHT = hex('#fff7b2');
const TAIL_LIGHT = hex('#d8343f');
const TOWN_LIGHT = hex('#ffb14a');
const SIGNAL_GO = hex('#48bb78');
const SIGNAL_STOP = hex('#bf2c35');

const RAIL_Y = 13;
const BODY_TOP = 7;
const HILL_BASE = 12;
const RIDGE_BASE = 13;
const SIGNAL_X = 66;

const cloud = makeLoopedNoise2D(0x7a11);

interface Train {
  dir: 1 | -1;
  cars: number;
  start: number;
  duration: number;
}

const CAB = [
  '.....GGGLLLLLLLL',
  '...GGGGLLLLLLLLL',
  '.LGGGLLLLLLLLLLL',
  'LLLSSSSSSSSSSSSS',
  'hSSSSSSSSDDDDDSS',
  '.DDDDDDDDDDDDDDD',
];
const CAR = [
  '.LLLLLLLLLLLLL.',
  'LLLLLLLLLLLLLLL',
  'LLLLLLLLLLLLLLL',
  'SBBBBBBBBBBBBBS',
  'SSSSSSSSSSSSSSS',
  'DDDDDDDDDDDDDDD',
];
const PAINT: Record<string, RGB> = {
  L: SLATE_LIGHT,
  S: SLATE,
  D: SLATE_DARK,
  G: GLASS,
  B: BAND,
};
const CAB_LEN = CAB[0]!.length;
const CAR_LEN = CAR[0]!.length;
const GANGWAY = 1;
const CAB_BOGIES = [5, 12];
const CAR_BOGIES = [2, CAR_LEN - 5];
const SPEED = 0.5;

const trainLength = (cars: number): number => 2 * CAB_LEN + cars * CAR_LEN + (cars + 1) * GANGWAY;

const service = (dir: 1 | -1, cars: number, start: number): Train => ({
  dir,
  cars,
  start,
  duration: Math.round((W + trainLength(cars) + 1) / SPEED),
});

const TRAINS: Train[] = [service(1, 3, 60), service(-1, 2, 520)];

function drawUnit(c: Canvas, sprite: string[], offset: number, n: number, dir: 1 | -1, rear: boolean): void {
  const len = sprite[0]!.length;
  for (const [row, line] of sprite.entries()) {
    for (let i = 0; i < len; i++) {
      const ch = line[rear ? len - 1 - i : i]!;
      if (ch === '.') continue;
      const color = ch === 'h' ? (rear ? TAIL_LIGHT : HEADLIGHT) : PAINT[ch]!;
      c.blend(n - dir * (offset + i), BODY_TOP + row, color, 1);
    }
  }
  const bogies = sprite === CAB ? CAB_BOGIES : CAR_BOGIES;
  for (const b of bogies) {
    const at = rear ? len - 3 - b : b;
    for (let i = 0; i < 3; i++) c.blend(n - dir * (offset + at + i), RAIL_Y, i === 1 ? STEEL_LIT : STEEL, 1);
  }
}

function gangway(c: Canvas, offset: number, n: number, dir: 1 | -1): void {
  for (let g = 0; g < GANGWAY; g++) {
    for (let y = BODY_TOP + 1; y < RAIL_Y; y++) c.blend(n - dir * (offset + g), y, SLATE_DARK, 1);
  }
}

function drawTrain(c: Canvas, train: Train, nose: number): void {
  const { dir } = train;
  const n = Math.round(nose);
  const length = trainLength(train.cars);

  drawUnit(c, CAB, 0, n, dir, false);
  let offset = CAB_LEN;
  for (let i = 0; i < train.cars; i++) {
    gangway(c, offset, n, dir);
    offset += GANGWAY;
    drawUnit(c, CAR, offset, n, dir, false);
    for (const seat of [3 + ((i * 5) % 6), 9 + ((i * 3) % 3)]) {
      c.blend(n - dir * (offset + seat), BODY_TOP + 3, PASSENGER, 0.85);
    }
    for (let x = 2; x < CAR_LEN - 2; x++) c.add(n - dir * (offset + x), RAIL_Y + 1, BAND, 0.05);
    offset += CAR_LEN;
  }
  gangway(c, offset, n, dir);
  offset += GANGWAY;
  drawUnit(c, CAB, offset, n, dir, true);

  for (let i = 1; i < 11; i++) {
    const falloff = (1 - i / 11) ** 2.2;
    c.add(n + dir * i, RAIL_Y, HEADLIGHT, falloff * 0.32);
    c.add(n + dir * i, RAIL_Y - 1, HEADLIGHT, falloff * 0.15);
  }
  const tail = n - dir * (length - 1);
  for (let i = 1; i < 4; i++) c.add(tail - dir * i, RAIL_Y, TAIL_LIGHT, 0.18 / i);

  for (let x = Math.min(n, tail) - 2; x <= Math.max(n, tail) + 2; x++) {
    c.add(x, RAIL_Y + 1, SLATE, 0.12);
    c.add(x, RAIL_Y + 2, SLATE_DARK, 0.1);
  }
}

function nosePosition(train: Train, frame: number): number | null {
  if (frame < train.start || frame > train.start + train.duration) return null;
  const p = (frame - train.start) / train.duration;
  const travel = W + trainLength(train.cars) + 1;
  return train.dir === 1 ? -1 + p * travel : W - p * travel;
}

const rand = mulberry32(0x8a11);
const STARS = Array.from({ length: 14 }, () => ({
  x: Math.floor(rand() * W),
  y: Math.floor(rand() * 5),
  mag: 0.2 + rand() * 0.6,
  cycles: 3 + Math.floor(rand() * 7),
  phase: rand(),
}));

const hillHeight = (x: number): number =>
  3.2 + Math.sin(x * 0.075) * 1.7 + Math.sin(x * 0.21 + 2.1) * 0.8;
const ridgeHeight = (x: number): number =>
  1.5 + Math.sin(x * 0.16 + 0.7) * 0.7 + Math.sin(x * 0.41) * 0.35;

const TOWN = Array.from({ length: 12 }, () => {
  const x = Math.floor(rand() * W);
  return {
    x,
    y: Math.round(HILL_BASE - hillHeight(x) + 1 + rand() * 2),
    cycles: 1 + Math.floor(rand() * 3),
    phase: rand(),
  };
});

export const railway: Scene = {
  name: 'railway',
  description: 'A slate bullet train crossing a quiet valley at night',
  width: W,
  height: H,
  fps: FPS,
  frames: FRAMES,

  render(c: Canvas, frame: number): void {
    const t = frame / FRAMES;

    for (let y = 0; y < H; y++) {
      const sky = mix(SKY_TOP, SKY_HORIZON, smoothstep(-3, HILL_BASE, y) ** 1.3);
      for (let x = 0; x < W; x++) c.blend(x, y, sky);
    }

    for (const s of STARS) {
      const twinkle = 0.55 + 0.45 * Math.sin(2 * Math.PI * (s.cycles * t + s.phase));
      c.add(s.x, s.y, hex('#e8e4f6'), s.mag * twinkle);
    }

    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < W; x++) {
        const n = cloud(x * 0.05, y * 0.4, t, 10);
        const v = smoothstep(0.74, 0.97, n) * (1 - Math.abs(y - 3) / 5);
        if (v > 0) c.add(x, y, hex('#1a1030'), v * 0.4);
      }
    }

    for (let x = 0; x < W; x++) {
      const h = hillHeight(x);
      for (let y = 0; y < H; y++) {
        const above = HILL_BASE - y;
        const cover = smoothstep(h + 0.4, h - 0.4, above);
        if (cover > 0) c.blend(x, y, mix(HILL_CREST, HILL_FAR, smoothstep(h, 0, above)), cover);
      }
    }
    for (const light of TOWN) {
      const flicker = 0.5 + 0.5 * Math.sin(2 * Math.PI * (light.cycles * t + light.phase));
      c.add(light.x, light.y, TOWN_LIGHT, 0.45 * flicker);
    }
    for (let x = 0; x < W; x++) {
      const r = ridgeHeight(x);
      for (let y = 0; y < H; y++) {
        c.blend(x, y, HILL_NEAR, smoothstep(r + 0.4, r - 0.4, RIDGE_BASE - y));
      }
    }

    for (let x = 0; x < W; x++) {
      for (let y = RAIL_Y; y < H; y++) c.blend(x, y, BALLAST, 1);
      if (x % 4 === 0) c.blend(x, RAIL_Y + 1, SLEEPER, 1);
      c.blend(x, RAIL_Y, RAIL, 1);
      c.add(x, RAIL_Y, RAIL_TOP, 0.16);
    }

    const noses = TRAINS.map((train) => nosePosition(train, frame));
    const APPROACH = 26;
    const lamp = noses.some((nose, i) => {
      if (nose === null) return false;
      const tail = nose - TRAINS[i]!.dir * (trainLength(TRAINS[i]!.cars) - 1);
      return Math.max(nose, tail) > -APPROACH && Math.min(nose, tail) < W + APPROACH;
    })
      ? SIGNAL_STOP
      : SIGNAL_GO;
    for (let y = RAIL_Y - 1; y >= RAIL_Y - 5; y--) c.blend(SIGNAL_X, y, STEEL, 1);
    c.blend(SIGNAL_X, RAIL_Y - 6, lamp, 1);
    c.glow(SIGNAL_X, RAIL_Y - 6, 3, lamp, 0.2 + 0.06 * Math.sin(2 * Math.PI * (t * 6)));

    for (const [i, nose] of noses.entries()) {
      if (nose !== null) drawTrain(c, TRAINS[i]!, nose);
    }

    c.roundCorners(4);
  },
};
