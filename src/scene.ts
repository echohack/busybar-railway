import { Canvas } from './canvas.js';
import { encodeAnim } from './anim.js';

export interface Scene {
  name: string;
  description: string;
  width: number;
  height: number;
  fps: number;
  frames: number;
  render(c: Canvas, frame: number): void;
}

export interface BuiltScene {
  frames: Uint8Array[];
  anim: Buffer;
  file: string;
}

export function buildScene(scene: Scene): BuiltScene {
  const frames: Uint8Array[] = [];
  for (let f = 0; f < scene.frames; f++) {
    const canvas = new Canvas(scene.width, scene.height);
    scene.render(canvas, f);
    frames.push(canvas.toRGBA());
  }
  const anim = encodeAnim(frames, { width: scene.width, height: scene.height, fps: scene.fps });
  return { frames, anim, file: `${scene.name}.anim` };
}
