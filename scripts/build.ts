import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { decodeAnim } from '../src/anim.js';
import { buildScene } from '../src/scene.js';
import { railway } from '../src/railway.js';

const built = buildScene(railway);
const decoded = decodeAnim(built.anim);
for (const [i, frame] of built.frames.entries()) {
  if (Buffer.compare(decoded.frames[i]!, frame) !== 0) {
    throw new Error(`frame ${i} does not survive a decode round trip`);
  }
}
const target = process.argv[2] ?? built.file;
writeFileSync(target, built.anim);
const sha256 = createHash('sha256').update(built.anim).digest('hex');
console.log(
  `${railway.frames} frames @ ${railway.fps}fps -> ${target} ` +
    `(${(built.anim.length / 1024).toFixed(0)} KB, decode round trip ok)`,
);
console.log(`sha256 ${sha256}`);
