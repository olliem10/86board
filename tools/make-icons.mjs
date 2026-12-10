// Draws the 86 Board home-screen icons as PNG files (no packages needed).
// A plain "86" on black with a red bar: no New Balance logo or brand assets.
// Run: node tools/make-icons.mjs

import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
mkdirSync(OUT, { recursive: true });

const BLACK = [0x11, 0x11, 0x11]; // matches --nb-black (placeholder)
const WHITE = [0xff, 0xff, 0xff];
const RED = [0xcf, 0x0a, 0x2c];   // matches --nb-red (placeholder)

// Shapes on a 512 x 512 design grid; everything sits in the middle 80% so
// it survives being cropped to a circle or rounded square ("maskable").
function shapes() {
  const T = 40, W = 150, H = 250, y0 = 110;
  const half = H / 2;
  const seg = (x0) => ({
    a: [x0, y0, W, T],
    b: [x0 + W - T, y0, T, half + T / 2],
    c: [x0 + W - T, y0 + half - T / 2, T, half + T / 2],
    d: [x0, y0 + H - T, W, T],
    e: [x0, y0 + half - T / 2, T, half + T / 2],
    f: [x0, y0, T, half + T / 2],
    g: [x0, y0 + half - T / 2, W, T],
  });
  const eight = seg(86);
  const six = seg(276);
  return [
    ...Object.values(eight).map((r) => [r, WHITE]),
    ...['a', 'c', 'd', 'e', 'f', 'g'].map((k) => [six[k], WHITE]),
    [[86, 400, 340, 36], RED],
  ];
}

function png(size) {
  const px = Buffer.alloc(size * size * 3);
  for (let i = 0; i < size * size; i++) px.set(BLACK, i * 3);
  const k = size / 512;
  for (const [[x, y, w, h], colour] of shapes()) {
    const x1 = Math.round(x * k), y1 = Math.round(y * k);
    const x2 = Math.round((x + w) * k), y2 = Math.round((y + h) * k);
    for (let yy = y1; yy < y2; yy++) for (let xx = x1; xx < x2; xx++) px.set(colour, (yy * size + xx) * 3);
  }
  // PNG rows each start with filter byte 0
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) px.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3);

  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [180, 192, 512]) {
  writeFileSync(path.join(OUT, `icon-${size}.png`), png(size));
  console.log(`public/icons/icon-${size}.png`);
}
