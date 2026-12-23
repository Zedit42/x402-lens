/**
 * Composites the recorded segments into one 1080p H.264 MP4.
 *
 * Segments 0, 1, 2 and 4 are recorded by vhs from the tape files in
 * `demo/tapes/`; segment 3 is recorded by Playwright from the running explorer
 * (`demo/explorer-video.ts`) and the public web explorer segment by
 * `demo/web-video.ts`. Captions are transparent PNGs rendered by
 * Chromium (`demo/caption-cards.ts`) and laid over the bottom of the frame,
 * because this machine's ffmpeg has no `drawtext`.
 *
 * Output: `demo/out/x402-lens-demo.mp4`, 1920x1080, H.264, -preset veryfast.
 * No audio: the demo is captioned, not narrated.
 *
 * Run: `pnpm -C demo build` from the repository root.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const CAPTIONS = join(OUT, "captions");
const TMP = join(OUT, ".build");
const FINAL = join(OUT, "x402-lens-demo.mp4");

/** Frame size of the finished video, and the height of the caption strip. */
const WIDTH = 1920;
const HEIGHT = 1080;
const CAPTION_HEIGHT = 108;

type Caption = readonly [id: string, from: number, to: number];
interface Segment {
  readonly file: string;
  readonly captions: readonly Caption[];
}

/** The segments, in order, with the caption shown over each time range. */
const SEGMENTS: readonly Segment[] = [
  { file: join(OUT, "seg0-title.mp4"), captions: [["c0", 0, 99]] },
  { file: join(OUT, "seg1-scenarios.mp4"), captions: [["c1", 0, 99]] },
  {
    file: join(OUT, "seg2-ledger-case.mp4"),
    captions: [
      ["c2a", 0, 13],
      ["c2b", 13, 22],
      ["c2c", 22, 99],
    ],
  },
  { file: join(OUT, "seg3-explorer", "explorer.webm"), captions: [["c3", 0, 99]] },
  { file: join(OUT, "seg4-web", "web.webm"), captions: [["c3b", 0, 99]] },
  { file: join(OUT, "seg5-our-payment.mp4"), captions: [["c6", 0, 99]] },
  { file: join(OUT, "seg4-mcp.mp4"), captions: [["c4", 0, 99]] },
];

for (const segment of SEGMENTS) {
  if (!existsSync(segment.file)) {
    throw new Error(`missing segment: ${segment.file}`);
  }
}
for (const caption of SEGMENTS.flatMap((segment) => segment.captions)) {
  if (!existsSync(join(CAPTIONS, `${caption[0]}.png`))) {
    throw new Error(`missing caption: ${caption[0]}.png`);
  }
}

rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });

/** Processes one segment at the final size, overlays its captions, normalises the stream. */
function buildSegment(segment: Segment, index: number): string {
  const inputs = ["-i", segment.file];
  for (const caption of segment.captions) {
    inputs.push("-i", join(CAPTIONS, `${caption[0]}.png`));
  }
  // Every segment is recorded at 1920x1080 already; the scale+pad is a guard so
  // a segment recorded at another size is letterboxed rather than stretched.
  let chain =
    `[0:v]scale=${String(WIDTH)}:${String(HEIGHT)}:force_original_aspect_ratio=decrease,` +
    `pad=${String(WIDTH)}:${String(HEIGHT)}:(ow-iw)/2:(oh-ih)/2:color=0x111318,fps=30,setsar=1[base]`;
  const captionY = HEIGHT - CAPTION_HEIGHT;
  segment.captions.forEach((caption, i) => {
    const source = i === 0 ? "[base]" : `[v${String(i - 1)}]`;
    const target = i === segment.captions.length - 1 ? "[out]" : `[v${String(i)}]`;
    chain +=
      `;${source}[${String(i + 1)}:v]overlay=0:${String(captionY)}` +
      `:enable='between(t,${String(caption[1])},${String(caption[2])})'${target}`;
  });

  const target = join(TMP, `seg${String(index)}.mp4`);
  execFileSync(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      ...inputs,
      "-filter_complex",
      chain,
      "-map",
      "[out]",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "20",
      "-pix_fmt",
      "yuv420p",
      "-an",
      target,
    ],
    { stdio: "inherit" },
  );
  process.stdout.write(`built seg${String(index)}.mp4 from ${segment.file}\n`);
  return target;
}

const built = SEGMENTS.map((segment, index) => buildSegment(segment, index));

// One still from each segment, kept beside the video: the check a reader can
// redo without a player, and what the README's frame list points at. The time
// is a third of the way in, which is past the typing and inside the result.
const FRAMES = join(OUT, "frames");
mkdirSync(FRAMES, { recursive: true });
const NAMES = [
  "seg0-title",
  "seg1-scenarios",
  "seg2-ledger-case",
  "seg3-explorer",
  "seg4-web",
  "seg5-our-payment",
  "seg6-mcp",
];
/** Where in each segment the still is taken, as a fraction or as seconds.
 * Segment 3 (the explorer) is scrolled to the bottom by 8s, which pushes the
 * weak-correlation banner off the top of the frame; its still is taken before
 * the scroll so the banner is whole. */
const FRAME_SECONDS: Record<number, number> = { 3: 6 };

built.forEach((file, index) => {
  const seconds = execFileSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file],
    { encoding: "utf8" },
  ).trim();
  const fixed = FRAME_SECONDS[index];
  const at = fixed === undefined ? (Number(seconds) * 0.55).toFixed(2) : fixed.toFixed(2);
  const target = join(FRAMES, `${NAMES[index] ?? `seg${String(index)}`}.png`);
  execFileSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-y", "-ss", at, "-i", file, "-frames:v", "1", target],
    { stdio: "inherit" },
  );
  process.stdout.write(`frame ${target} at ${at}s\n`);
});

const list = join(TMP, "concat.txt");
execFileSync("bash", [
  "-c",
  `printf "file '%s'\\n" ${built.map((file) => `'${file}'`).join(" ")} > ${list}`,
]);

execFileSync(
  "ffmpeg",
  [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    list,
    "-c",
    "copy",
    FINAL,
  ],
  { stdio: "inherit" },
);

const probe = execFileSync(
  "ffprobe",
  ["-v", "error", "-show_entries", "format=duration,size", "-of", "default=nw=1", FINAL],
  { encoding: "utf8" },
);
process.stdout.write(`\n${FINAL}\n${probe}`);
rmSync(TMP, { recursive: true, force: true });
