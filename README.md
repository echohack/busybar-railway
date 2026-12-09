# Railway for BUSY Bar

A night train crossing a quiet valley, as a looping ambient scene for the [BUSY Bar](https://busy.app)'s 72x16 front display.

The scene is written in TypeScript (`src/railway.ts`) and compiled into the firmware's own `.anim` container (`src/anim.ts`, format `bicycle1`).

```sh
npm install
npm run build   # renders railway.anim and prints its sha256
```

MIT licensed.
