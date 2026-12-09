# Railway for BUSY Bar

A slate bullet train crosses a quiet valley at night, as a looping scene for the [BUSY Bar](https://busy.app)'s 72x16 front display. Made for the idle screen.

![Railway on a BUSY Bar](preview.gif)

The preview is recorded from a real bar. Two trains run in each 30 second loop, one each way. The signal turns red as a train approaches and back to green once the tail is past. Stars twinkle, clouds drift, and town lights flicker on the hills.

## Run it

`app.py` needs Python 3 and nothing else.

```sh
python3 app.py                        # BUSY Bar over USB (always 10.0.4.20)
python3 app.py --host 192.168.1.50    # a bar on Wi-Fi, the emulator, or busybar-manager
python3 app.py --brightness 100       # also hold the display brightness at 100
python3 app.py --test                 # draw the scene once and exit
```

With [busybar-manager](https://github.com/maxswinkels/busybar-manager), install it from the Library tab once it is in the [community gallery](https://maxswinkels.github.io/busybar-apps/), or clone this repository into a folder listed in `appsDirs`.

| Option | Default | What it does |
|---|---|---|
| `--host` | `10.0.4.20` | Bar, emulator or manager address |
| `--poll` | `5` | Seconds between the draws that keep the scene up |
| `--brightness` | not set | Hold the display brightness at 0-100 or `auto`; when not set, the app does not touch it |
| `--force-upload` | off | Upload the scene even when the bar already has it |
| `--test` | off | Draw once and exit |

## How it works

The whole scene is one animation file in the firmware's own `.anim` container (`bicycle1`, firmware 1.5.1 and later). The bar plays the loop on its own clock, so the app makes one upload and then one small draw request every few seconds.

- **Download.** `app.py` fetches `railway.anim` from a pinned commit of this repository and checks it against a pinned SHA-256 before using it. It keeps a copy next to itself, so it downloads only once.
- **Upload.** A SHA-256 sidecar is stored on the bar next to the animation. The app uploads only when the bar does not already have this build.
- **Priority 20.** The scene draws above the bar's built-in idle screen (10) and below ordinary apps (50) and a BUSY session (90).
- **Redraw.** A higher-priority app removes the scene instead of covering it. The app sends the same draw every `--poll` seconds, so the scene comes back when the screen is free. The bar keeps the running loop while the element is still there.
- **Timeout.** Each draw renews a 30 second element timeout. If the app stops, the bar goes back to idle and does not show a frozen scene. On SIGINT or SIGTERM the app clears the scene at once.
- **Once a minute,** the app checks that the bar still has the scene (a firmware update can remove it) and, with `--brightness`, that the brightness has not changed.

## Build the scene

The scene is TypeScript: `src/railway.ts` draws each frame on a small float canvas (`src/canvas.ts`), and `src/anim.ts` encodes the frames into the `.anim` container.

```sh
npm install
npm run build       # renders railway.anim, checks a decode round trip, prints the SHA-256
npm run typecheck
```

To publish a new build, commit the new `railway.anim`. Then set `ANIM_COMMIT` in `app.py` to that commit and `ANIM_SHA256` to the printed hash.

The train is a set of small text sprites (`CAB` and `CAR` in `src/railway.ts`), so its shape is easy to change.

## Trademarks

BUSY Bar is a trademark of Flipper Devices. This project is not affiliated with Flipper Devices.

## License

[MIT](LICENSE)
