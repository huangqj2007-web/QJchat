import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 1024;
const SS = 2; // 2x2 supersampling for crisp anti-aliased edges

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function sdRoundRect(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

function sdCapsule(px, py, ax, ay, bx, by, r) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function blend(dstR, dstG, dstB, srcR, srcG, srcB, alpha) {
  const a = clamp01(alpha);
  return [
    dstR * (1 - a) + srcR * a,
    dstG * (1 - a) + srcG * a,
    dstB * (1 - a) + srcB * a,
  ];
}

function samplePixel(nx, ny) {
  const t = clamp01((ny + 1) * 0.5);
  let r = lerp(45, 29, t);
  let g = lerp(42, 27, t);
  let b = lerp(38, 24, t);

  const radial = clamp01(1 - Math.hypot(nx, ny + 0.15) * 0.85);
  r += radial * 8;
  g += radial * 6;
  b += radial * 4;

  const dFrame = Math.abs(sdRoundRect(nx, ny, 0.83, 0.83, 0.24)) - 0.0045;
  if (dFrame < 0.004) {
    const a = clamp01((0.004 - dFrame) / 0.008) * 0.16;
    [r, g, b] = blend(r, g, b, 200, 185, 166, a);
  }

  const cx = -0.02;
  const cy = -0.03;
  const ringR = 0.37;
  const strokeHalf = 0.072;
  const distFromCenter = Math.hypot(nx - cx, ny - cy);
  const dRing = Math.abs(distFromCenter - ringR) - strokeHalf;
  const dTail = sdCapsule(nx, ny, 0.14, 0.13, 0.43, 0.42, 0.068);

  const dQ = Math.min(dRing, dTail);
  if (dQ < 0.006) {
    const a = clamp01((0.006 - dQ) / 0.012);
    [r, g, b] = blend(r, g, b, 250, 248, 245, a);
  }

  const dDot = Math.hypot(nx - cx, ny - cy) - 0.088;
  if (dDot < 0.006) {
    const a = clamp01((0.006 - dDot) / 0.012);
    [r, g, b] = blend(r, g, b, 208, 188, 162, a);
  }

  return [r, g, b, 255];
}

const rgba = Buffer.alloc(SIZE * SIZE * 4);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const nx = ((x + (sx + 0.5) / SS) / SIZE) * 2 - 1;
        const ny = ((y + (sy + 0.5) / SS) / SIZE) * 2 - 1;
        const [cr, cg, cb] = samplePixel(nx, ny);
        sr += cr;
        sg += cg;
        sb += cb;
      }
    }
    const n = SS * SS;
    const idx = (y * SIZE + x) * 4;
    rgba[idx] = Math.round(sr / n);
    rgba[idx + 1] = Math.round(sg / n);
    rgba[idx + 2] = Math.round(sb / n);
    rgba[idx + 3] = 255;
  }
}

const outPath = process.argv[2] || path.resolve('src-tauri/icons/app-icon.png');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, encodePng(SIZE, SIZE, rgba));
console.log(`Generated QJchat icon: ${outPath} (${SIZE}x${SIZE})`);
