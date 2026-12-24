# Recording the demo video

Everything in `demo/out/` is produced by one command:

```bash
pnpm install
pnpm -C demo record
```

`record` renders the caption cards, records the five terminal segments with
`vhs`, records the local explorer and the public web explorer in a real browser
with Playwright, and composites the segments into
**`demo/out/x402-lens-demo.mp4`** — 1920×1080, H.264, about 103 seconds, no audio
(the demo is captioned, not narrated). One still per segment is written to
`demo/out/frames/`. `demo/out/` is in `.gitignore`; the video is a build artefact,
not a source file.

## Requirements

| tool | why | install |
| --- | --- | --- |
| `pnpm` 10 | runs the steps | — |
| `vhs` | records the terminal segments from `demo/tapes/*.tape` | `brew install vhs` |
| `ffmpeg` / `ffprobe` | composites and probes the video | `brew install ffmpeg` |
| Chromium | Playwright drives the explorer and the public page, and the caption cards are Chromium PNGs | `pnpm -C demo exec playwright install chromium` |

`record` checks for `vhs` first and stops with a message naming the install
command rather than failing partway through. `ffmpeg` is not checked, so its
absence surfaces at the build step.

## What runs

| step | script | what it produces |
| --- | --- | --- |
| caption cards | `demo/caption-cards.ts` | `demo/out/captions/*.png`, 1920×108 transparent strips |
| title card | `demo/tapes/00-title.tape` | `demo/out/seg0-title.mp4` |
| the four scenarios | `demo/tapes/01-scenarios.tape` | `demo/out/seg1-scenarios.mp4` |
| the ledger case (longest) | `demo/tapes/02-ledger-case.tape` | `demo/out/seg2-ledger-case.mp4` |
| the local explorer | `demo/explorer-video.ts` | `demo/out/seg3-explorer/explorer.webm` |
| the public web explorer | `demo/web-video.ts` | `demo/out/seg4-web/web.webm` |
| our own payment | `demo/tapes/05-our-payment.tape` | `demo/out/seg5-our-payment.mp4` |
| MCP | `demo/tapes/04-mcp.tape` | `demo/out/seg4-mcp.mp4` |
| composite | `demo/build-video.ts` | `demo/out/x402-lens-demo.mp4` |

The tape files are recorded from the repository root, so the paths they type
(`demo/out/…`, `pnpm -s -C examples/broken demo`) resolve the same way on any
machine. Each tape sets `PS1` to a bare `$` so no home directory path appears on
screen, and `demo/explorer-video.ts` writes its scratch database under
`demo/out/`, not in a user directory.

Nothing recorded here signs, submits or reads a key. The explorer segment opens
the store read-only, the public-page segment opens a static build and answers its
one Horizon request from `apps/web/test/fixtures/tx-transfer.json` (so the take
is deterministic and offline — the caption names the page, not a live lookup),
the MCP segment answers from a recorded fixture, and the scenario segment prints
the diagnosis of recorded fixtures. The pay segment reads the Horizon record
saved in `apps/web/test/fixtures/tx-ours.json` and prints only the public keys and
the hash; `examples/pay` is never run, so no keypair is created by a recording.

## Leak check

The recording is checked for leaks: every frame in `demo/out/frames/` and 17
sampled frames across the finished MP4 are read with OCR and the text searched
for a home directory, a user name, `localhost`, `127.0.0.1`, `.env`,
`fromSecret`, a seed-shaped string and token patterns. Zero matches. No loopback
address appears either: `examples/pay` is never run during a recording, and the
pay segment reads the output that was saved from it.

## Re-recording one segment

`pnpm -C demo record` rebuilds everything. To redo a single terminal segment,
run its tape on its own from the repository root and then re-run the composite:

```bash
vhs demo/tapes/02-ledger-case.tape
pnpm -C demo build
```
