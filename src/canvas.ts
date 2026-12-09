export type RGB = [r: number, g: number, b: number];

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export class Canvas {
  readonly width: number;
  readonly height: number;
  readonly buf: Float32Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.buf = new Float32Array(width * height * 3);
  }

  clear(color: RGB = [0, 0, 0]): void {
    for (let i = 0; i < this.buf.length; i += 3) {
      this.buf[i] = color[0];
      this.buf[i + 1] = color[1];
      this.buf[i + 2] = color[2];
    }
  }

  blend(x: number, y: number, color: RGB, alpha = 1): void {
    if (alpha <= 0 || x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const a = alpha > 1 ? 1 : alpha;
    const i = (y * this.width + x) * 3;
    this.buf[i] = this.buf[i]! + (color[0] - this.buf[i]!) * a;
    this.buf[i + 1] = this.buf[i + 1]! + (color[1] - this.buf[i + 1]!) * a;
    this.buf[i + 2] = this.buf[i + 2]! + (color[2] - this.buf[i + 2]!) * a;
  }

  add(x: number, y: number, color: RGB, gain = 1): void {
    if (gain <= 0 || x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 3;
    this.buf[i] = this.buf[i]! + color[0] * gain;
    this.buf[i + 1] = this.buf[i + 1]! + color[1] * gain;
    this.buf[i + 2] = this.buf[i + 2]! + color[2] * gain;
  }

  addSoft(x: number, y: number, color: RGB, gain = 1): void {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    this.add(x0, y0, color, gain * (1 - fx) * (1 - fy));
    this.add(x0 + 1, y0, color, gain * fx * (1 - fy));
    this.add(x0, y0 + 1, color, gain * (1 - fx) * fy);
    this.add(x0 + 1, y0 + 1, color, gain * fx * fy);
  }

  glow(cx: number, cy: number, radius: number, color: RGB, gain = 1): void {
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + radius));
    const r2 = radius * radius;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d2 = (x - cx) ** 2 + (y - cy) ** 2;
        if (d2 >= r2) continue;
        const f = 1 - Math.sqrt(d2) / radius;
        this.add(x, y, color, gain * f * f);
      }
    }
  }

  verticalGradient(top: RGB, bottom: RGB): void {
    for (let y = 0; y < this.height; y++) {
      const t = this.height === 1 ? 0 : y / (this.height - 1);
      for (let x = 0; x < this.width; x++) {
        this.blend(x, y, [
          top[0] + (bottom[0] - top[0]) * t,
          top[1] + (bottom[1] - top[1]) * t,
          top[2] + (bottom[2] - top[2]) * t,
        ]);
      }
    }
  }

  get(x: number, y: number): RGB {
    const i = (y * this.width + x) * 3;
    return [this.buf[i]!, this.buf[i + 1]!, this.buf[i + 2]!];
  }

  fade(factor: number): void {
    for (let i = 0; i < this.buf.length; i++) this.buf[i] = this.buf[i]! * factor;
  }

  roundCorners(radius: number): void {
    const { width: w, height: h } = this;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = Math.max(radius - 0.5 - x, x - (w - radius - 0.5), 0);
        const dy = Math.max(radius - 0.5 - y, y - (h - radius - 0.5), 0);
        if (dx === 0 || dy === 0) continue;
        const d = Math.sqrt(dx * dx + dy * dy);
        const cover = clamp01(radius - d + 0.5);
        const i = (y * w + x) * 3;
        this.buf[i] = this.buf[i]! * cover;
        this.buf[i + 1] = this.buf[i + 1]! * cover;
        this.buf[i + 2] = this.buf[i + 2]! * cover;
      }
    }
  }

  toRGBA(dither = false): Uint8Array {
    const BAYER = [
      [0, 8, 2, 10],
      [12, 4, 14, 6],
      [3, 11, 1, 9],
      [15, 7, 13, 5],
    ];
    const out = new Uint8Array(this.width * this.height * 4);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const src = (y * this.width + x) * 3;
        const dst = (y * this.width + x) * 4;
        const bias = dither ? (BAYER[y & 3]![x & 3]! / 16 - 0.5) / 255 : 0;
        for (let c = 0; c < 3; c++) {
          out[dst + c] = Math.round(clamp01(this.buf[src + c]! + bias) * 255);
        }
        out[dst + 3] = 255;
      }
    }
    return out;
  }
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const mix = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

export const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

export function hex(value: string): RGB {
  const n = parseInt(value.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function makeNoise2D(seed: number): (x: number, y: number) => number {
  const rand = mulberry32(seed);
  const SIZE = 256;
  const table = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < table.length; i++) table[i] = rand();
  const at = (xi: number, yi: number): number =>
    table[(((yi % SIZE) + SIZE) % SIZE) * SIZE + (((xi % SIZE) + SIZE) % SIZE)]!;
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const tx = x - xi;
    const ty = y - yi;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const top = lerp(at(xi, yi), at(xi + 1, yi), sx);
    const bot = lerp(at(xi, yi + 1), at(xi + 1, yi + 1), sx);
    return lerp(top, bot, sy);
  };
}

export function makeLoopedNoise2D(
  seed: number,
): (x: number, y: number, t: number, driftX: number, driftY?: number) => number {
  const n = makeNoise2D(seed);
  return (x, y, t, driftX, driftY = 0) =>
    lerp(n(x + driftX * t, y + driftY * t), n(x + driftX * (t - 1), y + driftY * (t - 1)), t);
}
