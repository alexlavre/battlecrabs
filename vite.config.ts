import { defineConfig, type Plugin } from 'vite';
import zlib from 'node:zlib';

// PWA icons (192/512 for the manifest, 180 for apple-touch-icon) are
// generated at build time: the repo is pushed as text files only, so
// no binary PNGs live in git. Tiny RGBA PNG encoder + a rasterised
// version of public/icon.svg, drawn per-pixel in normalised coords.

type Rgba = [number, number, number, number];
const TEAL: Rgba = [14, 90, 114, 255];
const DEEP: Rgba = [10, 32, 56, 255];
const SAND: Rgba = [232, 207, 154, 255];
const SUN: Rgba = [255, 216, 102, 255];
const CLAW: Rgba = [232, 80, 30, 255];
const SHELL: Rgba = [242, 100, 48, 255];
const SHELL_HI: Rgba = [255, 122, 60, 255];
const DARK_RED: Rgba = [198, 61, 30, 255];
const WHITE: Rgba = [255, 255, 255, 255];
const INK: Rgba = [20, 32, 46, 255];

function inEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  return dx * dx + dy * dy <= 1;
}
function distToSegment(x: number, y: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

function crabPixel(u: number, v: number): Rgba {
  let c: Rgba = [
    Math.round(TEAL[0] + (DEEP[0] - TEAL[0]) * v),
    Math.round(TEAL[1] + (DEEP[1] - TEAL[1]) * v),
    Math.round(TEAL[2] + (DEEP[2] - TEAL[2]) * v),
    255,
  ];
  const bg = c;
  if (v > 0.74) c = SAND;
  if (inEllipse(u, v, 0.5, 0.23, 0.1, 0.1)) c = SUN;
  const legs: Array<[number, number, number, number]> = [
    [0.29, 0.64, 0.14, 0.76],
    [0.31, 0.7, 0.17, 0.84],
    [0.71, 0.64, 0.86, 0.76],
    [0.69, 0.7, 0.83, 0.84],
  ];
  for (const [x1, y1, x2, y2] of legs) {
    if (distToSegment(u, v, x1, y1, x2, y2) < 0.026) c = DARK_RED;
  }
  if (inEllipse(u, v, 0.18, 0.465, 0.12, 0.12)) c = CLAW;
  if (inEllipse(u, v, 0.82, 0.465, 0.12, 0.12)) c = CLAW;
  if (inEllipse(u, v, 0.13, 0.38, 0.075, 0.075)) c = bg;
  if (inEllipse(u, v, 0.87, 0.38, 0.075, 0.075)) c = bg;
  if (distToSegment(u, v, 0.42, 0.49, 0.4, 0.36) < 0.02) c = DARK_RED;
  if (distToSegment(u, v, 0.58, 0.49, 0.6, 0.36) < 0.02) c = DARK_RED;
  if (inEllipse(u, v, 0.4, 0.335, 0.058, 0.058)) c = WHITE;
  if (inEllipse(u, v, 0.6, 0.335, 0.058, 0.058)) c = WHITE;
  if (inEllipse(u, v, 0.4, 0.343, 0.027, 0.027)) c = INK;
  if (inEllipse(u, v, 0.6, 0.343, 0.027, 0.027)) c = INK;
  if (inEllipse(u, v, 0.5, 0.645, 0.273, 0.186)) c = SHELL;
  if (inEllipse(u, v, 0.5, 0.596, 0.205, 0.121)) c = SHELL_HI;
  const smileRing = Math.abs(Math.hypot((u - 0.5) / 0.1, (v - 0.66) / 0.07) - 1);
  if (v > 0.68 && smileRing < 0.16) c = [143, 42, 16, 255];
  return c;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function makeIconPng(size: number): Buffer {
  const raw = Buffer.alloc(size * (1 + size * 4));
  let o = 0;
  for (let y = 0; y < size; y++) {
    raw[o++] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = crabPixel((x + 0.5) / size, (y + 0.5) / size);
      raw[o++] = r;
      raw[o++] = g;
      raw[o++] = b;
      raw[o++] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const ICON_SIZES = [180, 192, 512];

function pwaIconsPlugin(): Plugin {
  return {
    name: 'battlecrabs-pwa-icons',
    generateBundle() {
      for (const size of ICON_SIZES) {
        this.emitFile({
          type: 'asset',
          fileName: `icon-${size}.png`,
          source: makeIconPng(size),
        });
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const match = /^\/icon-(180|192|512)\.png$/.exec(req.url ?? '');
        if (!match) return next();
        res.setHeader('Content-Type', 'image/png');
        res.end(makeIconPng(Number(match[1])));
      });
    },
  };
}

export default defineConfig({
  plugins: [pwaIconsPlugin()],
  server: {
    port: 5173,
    proxy: {
      '/ws': {
        target: 'ws://localhost:3000',
        ws: true
      },
      '/api': {
        target: 'http://localhost:3000'
      }
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
