// Node helpers: load the app bundle with the same validation as the browser, write PNGs.
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import path from 'node:path';
import { Volume4D, validateManifest } from '../../app/js/engine.js';
import { Thorax, validateThoraxManifest } from '../../app/js/thorax.js';

export function loadBundle(dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../app/data')) {
  const m = validateManifest(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')));
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(dir, 'labels4d.u8.gz')));
  const sha = crypto.createHash('sha256').update(raw).digest('hex');
  if (sha !== m.data_sha256) throw new Error('sha256 mismatch');
  return { manifest: m, vol: new Volume4D(m, new Uint8Array(raw.buffer, raw.byteOffset, raw.length)) };
}

function crc32(buf) { let c, crc = 0xffffffff; for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; }
export function writePNG(file, W, H, rgba) {
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) { raw[y * (W * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * W * 4, W * 4).copy(raw, y * (W * 4 + 1) + 1); }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

// default = the deterministic SYNTHETIC thorax (tests were designed on it); set THORAX_DIR=app/data to use the shipped real-CT-derived thorax
export function loadThorax(dir = process.env.THORAX_DIR || path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../app/data_synthetic_thorax')) {
  const m = validateThoraxManifest(JSON.parse(fs.readFileSync(path.join(dir, 'thorax_manifest.json'), 'utf8')));
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(dir, 'thorax.u8.gz')));
  if (crypto.createHash('sha256').update(raw).digest('hex') !== m.data_sha256) throw new Error('thorax sha256 mismatch');
  return new Thorax(m, new Uint8Array(raw.buffer, raw.byteOffset, raw.length));
}
