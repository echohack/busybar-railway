const SIGNATURE = 'bicycle1';
const HEADER_LENGTH = 34;

export type ColorMode = 'rgb888' | 'gray4' | 'argb8888';

const COLOR_MODE_ID: Record<ColorMode, number> = { rgb888: 0, gray4: 1, argb8888: 2 };
const COLOR_MODES: ColorMode[] = ['rgb888', 'gray4', 'argb8888'];
const BLOCK_SIZE: Record<ColorMode, number> = { rgb888: 3, gray4: 1, argb8888: 4 };

const MASK_FULLY_BLACK = 0;
const MASK_FULLY_WHITE = 1;
const MASK_RLE_FIRST_BLACK = 2;
const MASK_RLE_FIRST_WHITE = 3;
const MASK_BITMAP = 4;

const PIXELS_RAW = 0;
const PIXELS_RLE = 1;
const PIXELS_QOI = 2;

const SHORT_RUN_BITS = 3;
const LONG_RUN_BITS = 8;
const LONG_RUN_MARKER = (1 << SHORT_RUN_BITS) - 1;
const LONG_RUN_MAX = (1 << LONG_RUN_BITS) - 1;
const MASK_RLE_REDUCTION = 0.75;

const QOI_OP_RGB = 0xfe;
const QOI_OP_RGBA = 0xff;
const QOI_TAG_MASK = 0xc0;
const QOI_OP_INDEX = 0x00;
const QOI_OP_DIFF = 0x40;
const QOI_OP_LUMA = 0x80;
const QOI_OP_RUN = 0xc0;
const QOI_RUN_LIMIT = 0b11111110;

export interface AnimSection {
  name: string;
  start: number;
  end: number;
}

export interface AnimOptions {
  width: number;
  height: number;
  fps: number;
  colorMode?: ColorMode;
  sections?: AnimSection[];
}

export interface DecodedAnim {
  width: number;
  height: number;
  fps: number;
  colorMode: ColorMode;
  sections: AnimSection[];
  frames: Uint8Array[];
}

export function rleCompress(source: Uint8Array, blkSize: number): Uint8Array {
  const MAX_BLOCKS_PER_BYTE = 127;
  const RLE_BLOCK_THRESHOLD = 3;
  const srcLen = source.length;
  const dest: number[] = [];

  const blockEq = (a: number, b: number): boolean => {
    if (a + blkSize > srcLen || b + blkSize > srcLen) return false;
    for (let k = 0; k < blkSize; k++) if (source[a + k] !== source[b + k]) return false;
    return true;
  };

  let srcI = 0;
  while (srcI < srcLen) {
    let repeatCount = 0;
    for (let i = srcI; i < srcLen; i += blkSize) {
      if (blockEq(i, srcI)) repeatCount++;
      else break;
    }
    repeatCount = Math.min(repeatCount, MAX_BLOCKS_PER_BYTE);
    if (repeatCount === 0) break;

    if (repeatCount < RLE_BLOCK_THRESHOLD) {
      repeatCount = 0;
      let verbatimCount = 0;
      for (let i = srcI; i < srcLen; i += blkSize) {
        if (blockEq(i, i + blkSize)) {
          repeatCount++;
          if (repeatCount > RLE_BLOCK_THRESHOLD) break;
        } else {
          verbatimCount += 1 + repeatCount;
          repeatCount = 0;
        }
      }
      verbatimCount = Math.min(verbatimCount + repeatCount, MAX_BLOCKS_PER_BYTE);
      dest.push(0x80 | verbatimCount);
      for (let k = 0; k < verbatimCount * blkSize; k++) dest.push(source[srcI + k]!);
      srcI += verbatimCount * blkSize;
    } else {
      dest.push(repeatCount);
      for (let k = 0; k < blkSize; k++) dest.push(source[srcI + k]!);
      srcI += repeatCount * blkSize;
    }
  }
  return Uint8Array.from(dest);
}

export function rleDecompress(source: Uint8Array, blkSize: number): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < source.length) {
    const opcode = source[i++]!;
    const count = opcode & 0x7f;
    if (opcode & 0x80) {
      for (let k = 0; k < count * blkSize; k++) out.push(source[i + k]!);
      i += count * blkSize;
    } else {
      for (let r = 0; r < count; r++) for (let k = 0; k < blkSize; k++) out.push(source[i + k]!);
      i += blkSize;
    }
  }
  return Uint8Array.from(out);
}

function reduceColor(rgba: Uint8Array, mode: ColorMode): Uint8Array {
  if (mode === 'argb8888') return rgba;
  const out = new Uint8Array(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    if (mode === 'rgb888') {
      out[i] = rgba[i]!;
      out[i + 1] = rgba[i + 1]!;
      out[i + 2] = rgba[i + 2]!;
    } else {
      const gray = rgba[i]! & 0xf0;
      out[i] = gray;
      out[i + 1] = gray;
      out[i + 2] = gray;
    }
    out[i + 3] = 0xff;
  }
  return out;
}

function subtract(pixels: Uint8Array, old: Uint8Array | null): { selected: Uint8Array; mask: Uint8Array } {
  const count = pixels.length / 4;
  const mask = new Uint8Array(count);
  if (!old) {
    mask.fill(1);
    return { selected: pixels, mask };
  }
  const selected: number[] = [];
  for (let i = 0; i < pixels.length; i += 4) {
    if (
      pixels[i] !== old[i] ||
      pixels[i + 1] !== old[i + 1] ||
      pixels[i + 2] !== old[i + 2] ||
      pixels[i + 3] !== old[i + 3]
    ) {
      selected.push(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!, pixels[i + 3]!);
      mask[i / 4] = 1;
    }
  }
  return { selected: Uint8Array.from(selected), mask };
}

function packPixels(pixels: Uint8Array, mode: ColorMode): Uint8Array {
  if (mode === 'rgb888') {
    const out = new Uint8Array((pixels.length / 4) * 3);
    for (let i = 0, p = 0; i < pixels.length; i += 4) {
      out[p++] = pixels[i + 2]!;
      out[p++] = pixels[i + 1]!;
      out[p++] = pixels[i]!;
    }
    return out;
  }
  if (mode === 'argb8888') {
    const out = new Uint8Array(pixels.length);
    for (let i = 0; i < pixels.length; i += 4) {
      out[i] = pixels[i + 2]!;
      out[i + 1] = pixels[i + 1]!;
      out[i + 2] = pixels[i]!;
      out[i + 3] = pixels[i + 3]!;
    }
    return out;
  }
  const out = new Uint8Array(Math.ceil(pixels.length / 8));
  for (let i = 0, p = 0; i < pixels.length; i += 8) {
    const px1 = pixels[i]! & 0xf0;
    const px2 = i + 4 >= pixels.length ? 0 : pixels[i + 4]! & 0xf0;
    out[p++] = px1 | (px2 >> 4);
  }
  return out;
}

function unpackPixels(packed: Uint8Array, mode: ColorMode): Uint8Array {
  if (mode === 'rgb888') {
    const out = new Uint8Array((packed.length / 3) * 4);
    for (let i = 0, p = 0; i < packed.length; i += 3) {
      out[p++] = packed[i + 2]!;
      out[p++] = packed[i + 1]!;
      out[p++] = packed[i]!;
      out[p++] = 0xff;
    }
    return out;
  }
  if (mode === 'argb8888') {
    const out = new Uint8Array(packed.length);
    for (let i = 0; i < packed.length; i += 4) {
      out[i] = packed[i + 2]!;
      out[i + 1] = packed[i + 1]!;
      out[i + 2] = packed[i]!;
      out[i + 3] = packed[i + 3]!;
    }
    return out;
  }
  const out = new Uint8Array(packed.length * 8);
  for (let i = 0, p = 0; i < packed.length; i++) {
    const left = packed[i]! & 0xf0;
    const right = (packed[i]! << 4) & 0xff;
    out[p++] = left;
    out[p++] = left;
    out[p++] = left;
    out[p++] = 0xff;
    out[p++] = right;
    out[p++] = right;
    out[p++] = right;
    out[p++] = 0xff;
  }
  return out;
}

const qoiHash = (r: number, g: number, b: number, a: number): number => (r * 3 + g * 5 + b * 7 + a * 11) % 64;

function qoiCompress(pixels: Uint8Array): Uint8Array {
  const lut: number[][] = Array.from({ length: 64 }, () => [0, 0, 0, 0]);
  const out: number[] = [];
  let last = [0, 0, 0, 0xff];
  let lastIsRun = false;
  const same = (a: number[], b: number[]): boolean =>
    a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];

  for (let i = 0; i < pixels.length; i += 4) {
    const px = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!, pixels[i + 3]!];
    const hash = qoiHash(px[0]!, px[1]!, px[2]!, px[3]!);

    if (same(px, last)) {
      let extended = false;
      if (lastIsRun) {
        const next = out[out.length - 1]! + 1;
        if (next < QOI_RUN_LIMIT) {
          out[out.length - 1] = next;
          extended = true;
        }
      }
      if (!extended) out.push(QOI_OP_RUN);
      lut[hash] = px;
      lastIsRun = true;
      last = px;
      continue;
    }
    lastIsRun = false;

    if (same(lut[hash]!, px)) {
      out.push(QOI_OP_INDEX | hash);
      last = px;
      continue;
    }

    const dr = px[0]! - last[0]!;
    const dg = px[1]! - last[1]!;
    const db = px[2]! - last[2]!;
    if (dr >= -2 && dr <= 1 && dg >= -2 && dg <= 1 && db >= -2 && db <= 1 && px[3] === last[3]) {
      out.push(QOI_OP_DIFF | ((dr + 2) << 4) | ((dg + 2) << 2) | (db + 2));
      lut[hash] = px;
      last = px;
      continue;
    }

    const drDg = dr - dg;
    const dbDg = db - dg;
    if (dg >= -32 && dg <= 31 && drDg >= -8 && drDg <= 7 && dbDg >= -8 && dbDg <= 7 && px[3] === last[3]) {
      out.push(QOI_OP_LUMA | (dg + 32), ((drDg + 8) << 4) | (dbDg + 8));
      lut[hash] = px;
      last = px;
      continue;
    }

    if (px[3] === last[3]) {
      out.push(QOI_OP_RGB, px[0]!, px[1]!, px[2]!);
    } else {
      out.push(QOI_OP_RGBA, px[0]!, px[1]!, px[2]!, px[3]!);
    }
    lut[hash] = px;
    last = px;
  }
  return Uint8Array.from(out);
}

function qoiDecompress(data: Uint8Array): Uint8Array {
  const lut: number[][] = Array.from({ length: 64 }, () => [0, 0, 0, 0]);
  const out: number[] = [];
  let last = [0, 0, 0, 0xff];
  const emit = (px: number[]): void => {
    lut[qoiHash(px[0]!, px[1]!, px[2]!, px[3]!)] = px;
    last = px;
    out.push(px[0]!, px[1]!, px[2]!, px[3]!);
  };
  const wrap = (v: number): number => v & 0xff;

  for (let i = 0; i < data.length; i++) {
    const tag = data[i]!;
    const payload = tag & ~QOI_TAG_MASK;
    if (tag === QOI_OP_RGB) {
      if (data.length - i < 4) throw new Error('qoi: QOI_OP_RGB source overrun');
      emit([data[i + 1]!, data[i + 2]!, data[i + 3]!, last[3]!]);
      i += 3;
    } else if (tag === QOI_OP_RGBA) {
      if (data.length - i < 5) throw new Error('qoi: QOI_OP_RGBA source overrun');
      emit([data[i + 1]!, data[i + 2]!, data[i + 3]!, data[i + 4]!]);
      i += 4;
    } else if ((tag & QOI_TAG_MASK) === QOI_OP_INDEX) {
      emit([...lut[payload]!]);
    } else if ((tag & QOI_TAG_MASK) === QOI_OP_DIFF) {
      const dr = ((payload >> 4) & 3) - 2;
      const dg = ((payload >> 2) & 3) - 2;
      const db = (payload & 3) - 2;
      emit([wrap(last[0]! + dr), wrap(last[1]! + dg), wrap(last[2]! + db), last[3]!]);
    } else if ((tag & QOI_TAG_MASK) === QOI_OP_LUMA) {
      if (data.length - i < 2) throw new Error('qoi: QOI_OP_LUMA source overrun');
      const dg = (payload & 0x3f) - 32;
      const dr = ((data[i + 1]! >> 4) & 0xf) - 8 + dg;
      const db = (data[i + 1]! & 0xf) - 8 + dg;
      emit([wrap(last[0]! + dr), wrap(last[1]! + dg), wrap(last[2]! + db), last[3]!]);
      i += 1;
    } else {
      for (let j = 0; j < payload + 1; j++) emit([...last]);
    }
  }
  return Uint8Array.from(out);
}

class BitWriter {
  private queue = 0;
  private queueLength = 0;
  private readonly bytes: number[] = [];
  bits = 0;

  push(value: number, count: number): void {
    this.queue = (this.queue << count) | (value & ((1 << count) - 1));
    this.queueLength += count;
    this.bits += count;
    while (this.queueLength >= 8) {
      const low = this.queueLength - 8;
      this.bytes.push((this.queue >> low) & 0xff);
      this.queueLength -= 8;
      this.queue &= (1 << this.queueLength) - 1;
    }
  }

  finish(): Uint8Array {
    if (this.queueLength > 0) {
      this.bytes.push((this.queue << (8 - this.queueLength)) & 0xff);
      this.queueLength = 0;
      this.queue = 0;
    }
    return Uint8Array.from(this.bytes);
  }
}

class BitReader {
  private position = 0;

  constructor(
    private readonly data: Uint8Array,
    private readonly bits: number,
  ) {}

  get done(): boolean {
    return this.position >= this.bits;
  }

  read(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++) {
      const byte = this.data[this.position >> 3] ?? 0;
      const bit = (byte >> (7 - (this.position & 7))) & 1;
      value = (value << 1) | bit;
      this.position++;
    }
    return value;
  }
}

function encodeMask(mask: Uint8Array): { data: Uint8Array; bits: number; encoding: number } {
  const first = mask[0] === 1;
  const runs: number[] = [];
  let runValue = first;
  let runLength = 0;
  for (const px of mask) {
    const value = px === 1;
    if (value === runValue) {
      runLength++;
    } else {
      runs.push(runLength);
      runValue = value;
      runLength = 1;
    }
  }
  runs.push(runLength);

  if (runs.length === 1) {
    return { data: new Uint8Array(0), bits: 0, encoding: first ? MASK_FULLY_WHITE : MASK_FULLY_BLACK };
  }

  const writer = new BitWriter();
  for (let length of runs) {
    if (length >= LONG_RUN_MARKER) {
      while (length >= LONG_RUN_MAX) {
        writer.push(LONG_RUN_MARKER, SHORT_RUN_BITS);
        writer.push(LONG_RUN_MAX, LONG_RUN_BITS);
        length -= LONG_RUN_MAX;
        writer.push(0, SHORT_RUN_BITS);
      }
      writer.push(LONG_RUN_MARKER, SHORT_RUN_BITS);
      writer.push(length, LONG_RUN_BITS);
    } else {
      writer.push(length, SHORT_RUN_BITS);
    }
  }
  const data = writer.finish();
  if (writer.bits <= mask.length * MASK_RLE_REDUCTION) {
    return { data, bits: writer.bits, encoding: first ? MASK_RLE_FIRST_WHITE : MASK_RLE_FIRST_BLACK };
  }

  const bitmap = new Uint8Array(Math.ceil(mask.length / 8));
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === 1) bitmap[i >> 3] = bitmap[i >> 3]! | (0x80 >> (i & 7));
  }
  return { data: bitmap, bits: mask.length, encoding: MASK_BITMAP };
}

function maskRanges(
  encoding: number,
  data: Uint8Array,
  bits: number,
  width: number,
  height: number,
): Array<[number, number]> {
  const total = width * height;
  const ranges: Array<[number, number]> = [];
  if (encoding === MASK_FULLY_BLACK) return ranges;
  if (encoding === MASK_FULLY_WHITE) {
    for (let y = 0; y < height; y++) ranges.push([y * width, (y + 1) * width]);
    return ranges;
  }
  const reader = new BitReader(data, bits);
  let index = 0;
  if (encoding === MASK_BITMAP) {
    while (!reader.done) {
      if (reader.read(1) === 1 && index < total) ranges.push([index, index + 1]);
      index++;
    }
    return ranges;
  }
  let white = encoding === MASK_RLE_FIRST_WHITE;
  while (!reader.done) {
    let run = reader.read(SHORT_RUN_BITS);
    if (run === LONG_RUN_MARKER) run = reader.read(LONG_RUN_BITS);
    if (white) {
      let left = run;
      while (left > 0) {
        const x = index % width;
        const lineLength = Math.min(left, width - x);
        if (index < total) ranges.push([index, index + lineLength]);
        index += lineLength;
        left -= lineLength;
      }
    } else {
      index += run;
    }
    white = !white;
  }
  return ranges;
}

interface FileFrame {
  joint: number;
  maskBits: number;
  mask: Uint8Array;
  pixels: Uint8Array;
}

function fileFrameLength(frame: FileFrame): number {
  return 5 + frame.mask.length + frame.pixels.length;
}

export function encodeAnim(frames: Uint8Array[], opts: AnimOptions): Buffer {
  const { width, height, fps } = opts;
  const mode = opts.colorMode ?? 'rgb888';
  const blkSize = BLOCK_SIZE[mode];
  if (frames.length === 0) throw new Error('encodeAnim: no frames');
  if (width > 255 || height > 255) throw new Error('encodeAnim: width/height are u8 in the header');
  if (fps < 1 || fps > 255) throw new Error('encodeAnim: fps is a u8');

  const sections: AnimSection[] = [{ name: 'default', start: 0, end: frames.length - 1 }, ...(opts.sections ?? [])];
  for (const [i, s] of sections.entries()) {
    if (s.start < 0 || s.end >= frames.length || s.start > s.end) {
      throw new Error(`section '${s.name}': range [${s.start}, ${s.end}] out of bounds`);
    }
    if (i > 0 && s.name === 'default') throw new Error("section name 'default' is reserved");
  }
  const sectionStarts = new Set(sections.map((s) => s.start));

  const fileFrames: FileFrame[] = [];
  let framesChunkLen = 0;
  let maxPixelLen = 0;
  let maxMaskLen = 0;
  let last: Uint8Array | null = null;

  for (const [i, frame] of frames.entries()) {
    if (frame.length !== width * height * 4) {
      throw new Error(`frame ${i}: expected ${width * height * 4} RGBA bytes, got ${frame.length}`);
    }
    const raw = reduceColor(frame, mode);
    const keyframe = sectionStarts.has(i);
    const { selected, mask } = subtract(raw, keyframe ? null : last);
    const packed = packPixels(selected, mode);

    const candidates: Array<[Uint8Array, number]> = [
      [packed, PIXELS_RAW],
      [rleCompress(packed, blkSize), PIXELS_RLE],
    ];
    if (mode !== 'gray4' && !keyframe) candidates.push([qoiCompress(selected), PIXELS_QOI]);
    let best = candidates[0]!;
    for (const candidate of candidates) if (candidate[0].length < best[0].length) best = candidate;
    const [pixels, pixelEncoding] = best;
    const encodedMask = encodeMask(mask);

    if (pixels.length > 0xffff) throw new Error(`frame ${i}: encoded pixel length exceeds u16`);
    if (encodedMask.bits > 0xffff) throw new Error(`frame ${i}: mask length exceeds u16`);

    const ff: FileFrame = {
      joint: pixelEncoding | (encodedMask.encoding << 4),
      maskBits: encodedMask.bits,
      mask: encodedMask.data,
      pixels,
    };
    fileFrames.push(ff);
    framesChunkLen += fileFrameLength(ff);
    maxPixelLen = Math.max(maxPixelLen, pixels.length);
    maxMaskLen = Math.max(maxMaskLen, encodedMask.bits);
    last = raw;
  }

  let sectionsChunkLen = 0;
  for (const s of sections) sectionsChunkLen += 12 + Buffer.byteLength(s.name, 'utf8') + 1;

  const frameOffsets: number[] = [];
  let offset = HEADER_LENGTH + sectionsChunkLen;
  for (const ff of fileFrames) {
    frameOffsets.push(offset);
    offset += fileFrameLength(ff);
  }

  const out = Buffer.alloc(HEADER_LENGTH + sectionsChunkLen + framesChunkLen);
  let p = 0;
  p += out.write(SIGNATURE, p, 'ascii');
  p = out.writeUInt8(0, p);
  p = out.writeUInt8(width, p);
  p = out.writeUInt8(height, p);
  p = out.writeUInt8(COLOR_MODE_ID[mode], p);
  p = out.writeUInt16LE(maxMaskLen, p);
  p = out.writeUInt16LE(maxPixelLen, p);
  p = out.writeUInt8(fps, p);
  p = out.writeUInt8(0, p);
  p = out.writeUInt32LE(sectionsChunkLen, p);
  p = out.writeUInt32LE(framesChunkLen, p);
  p = out.writeUInt32LE(sections.length, p);
  p = out.writeUInt32LE(frames.length, p);

  for (const s of sections) {
    p = out.writeUInt32LE(s.start, p);
    p = out.writeUInt32LE(s.end, p);
    p = out.writeUInt32LE(frameOffsets[s.start]!, p);
    p += out.write(s.name, p, 'utf8');
    p = out.writeUInt8(0, p);
  }

  for (const ff of fileFrames) {
    p = out.writeUInt8(ff.joint, p);
    p = out.writeUInt16LE(ff.maskBits, p);
    p = out.writeUInt16LE(ff.pixels.length, p);
    p += Buffer.from(ff.mask).copy(out, p);
    p += Buffer.from(ff.pixels).copy(out, p);
  }

  if (p !== out.length) throw new Error(`encodeAnim: wrote ${p} of ${out.length} bytes`);
  return out;
}

export function decodeAnim(file: Uint8Array): DecodedAnim {
  const buf = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  if (buf.length < HEADER_LENGTH) throw new Error('decodeAnim: incomplete header');
  if (buf.toString('ascii', 0, 8) !== SIGNATURE) throw new Error(`decodeAnim: not a ${SIGNATURE} file`);
  const width = buf.readUInt8(9);
  const height = buf.readUInt8(10);
  const colorMode = COLOR_MODES[buf.readUInt8(11)];
  if (!colorMode) throw new Error('decodeAnim: invalid color format');
  const fps = buf.readUInt8(16);
  const sectionsChunkLen = buf.readUInt32LE(18);
  const framesChunkLen = buf.readUInt32LE(22);
  const sectionCount = buf.readUInt32LE(26);
  const frameCount = buf.readUInt32LE(30);
  if (buf.length !== HEADER_LENGTH + sectionsChunkLen + framesChunkLen) throw new Error('decodeAnim: invalid size');

  const sections: AnimSection[] = [];
  let p = HEADER_LENGTH;
  const sectionsEnd = HEADER_LENGTH + sectionsChunkLen;
  while (p < sectionsEnd && sections.length < sectionCount) {
    const start = buf.readUInt32LE(p);
    const end = buf.readUInt32LE(p + 4);
    const nameEnd = buf.indexOf(0, p + 12);
    sections.push({ name: buf.toString('utf8', p + 12, nameEnd), start, end });
    p = nameEnd + 1;
  }

  const total = width * height;
  const current = new Uint8Array(total * 4);
  const frames: Uint8Array[] = [];
  p = sectionsEnd;
  for (let f = 0; f < frameCount; f++) {
    const joint = buf.readUInt8(p);
    const maskBits = buf.readUInt16LE(p + 1);
    const pixelLen = buf.readUInt16LE(p + 3);
    p += 5;
    const maskLen = Math.ceil(maskBits / 8);
    const mask = buf.subarray(p, p + maskLen);
    p += maskLen;
    const data = buf.subarray(p, p + pixelLen);
    p += pixelLen;

    const pixelEncoding = joint & 0xf;
    const maskEncoding = joint >> 4;
    let pixels: Uint8Array;
    if (pixelEncoding === PIXELS_QOI) pixels = qoiDecompress(data);
    else pixels = unpackPixels(pixelEncoding === PIXELS_RLE ? rleDecompress(data, BLOCK_SIZE[colorMode]) : data, colorMode);

    let src = 0;
    for (const [start, end] of maskRanges(maskEncoding, mask, maskBits, width, height)) {
      for (let i = start; i < end; i++) {
        if (src + 4 > pixels.length) throw new Error(`decodeAnim: frame ${f}: overrun pixels during dispersion`);
        current.set(pixels.subarray(src, src + 4), i * 4);
        src += 4;
      }
    }
    const leftover = (pixels.length - src) / 4;
    if (leftover > (colorMode === 'gray4' ? 1 : 0)) {
      throw new Error(`decodeAnim: frame ${f}: ${leftover} leftover pixels after dispersion`);
    }
    frames.push(Uint8Array.from(current));
  }
  if (p !== buf.length) throw new Error(`decodeAnim: read ${p} of ${buf.length} bytes`);
  return { width, height, fps, colorMode, sections, frames };
}
