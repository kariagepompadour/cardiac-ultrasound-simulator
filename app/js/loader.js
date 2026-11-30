// Bundle loader (browser). Validates manifest, data length and sha256 so that corrupted/mismatched data fails loudly.
import { Volume4D, validateManifest } from './engine.js';
import { Thorax, validateThoraxManifest } from './thorax.js';

export class BundleLoadError extends Error { constructor(msg, cause) { super(msg); this.name = 'BundleLoadError'; this.cause = cause; } }

async function fetchOk(url, what) {
  let r;
  try { r = await fetch(url); } catch (e) { throw new BundleLoadError(`${what}: ネットワーク/ファイルアクセスに失敗 (${e.message})`, e); }
  if (!r.ok) throw new BundleLoadError(`${what}: HTTP ${r.status}`);
  return r;
}
async function gunzip(buf) {
  const u8 = new Uint8Array(buf);
  if (u8.length < 2 || u8[0] !== 0x1f || u8[1] !== 0x8b) return u8;      // already decoded by the server
  if (typeof DecompressionStream === 'undefined') throw new BundleLoadError('このブラウザは gzip 展開(DecompressionStream)に未対応です');
  const ds = new DecompressionStream('gzip');
  const out = await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(out);
}
async function sha256hex(u8) {
  if (!(globalThis.crypto && crypto.subtle)) return null;                  // insecure context: skip
  const d = await crypto.subtle.digest('SHA-256', u8);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function loadBundle(base = './data', onProgress = () => {}) {
  const t0 = performance.now(); const info = {};
  onProgress('manifest');
  const mr = await fetchOk(`${base}/manifest.json`, 'manifest.json');
  let manifest;
  try { manifest = validateManifest(await mr.json()); } catch (e) { throw new BundleLoadError('manifest.json が不正です: ' + e.message, e); }
  info.manifestMs = performance.now() - t0;
  onProgress('labels');
  const t1 = performance.now();
  const lr = await fetchOk(`${base}/labels4d.u8.gz`, 'labels4d.u8.gz');
  const buf = await lr.arrayBuffer();
  info.gzBytes = buf.byteLength; info.fetchMs = performance.now() - t1;
  onProgress('decode');
  const t2 = performance.now();
  let data; try { data = await gunzip(buf); } catch (e) { throw new BundleLoadError('gzip 展開に失敗: ' + e.message, e); }
  info.decodeMs = performance.now() - t2; info.rawBytes = data.length;
  const g = manifest.grid, want = manifest.phases.n * g.nx * g.ny * g.nz;
  if (data.length !== want) throw new BundleLoadError(`ラベルデータのサイズが一致しません (${data.length} ≠ ${want})。ファイル破損の可能性があります`);
  onProgress('verify');
  const t3 = performance.now();
  const sha = await sha256hex(data);
  info.hashMs = performance.now() - t3;
  if (sha && sha !== manifest.data_sha256) throw new BundleLoadError('データの SHA-256 が manifest と一致しません（別ビルドのデータ、または破損）');
  info.totalMs = performance.now() - t0; info.hashChecked = !!sha;
  return { manifest, vol: new Volume4D(manifest, data), info };
}

/** Static thorax model (separate files; loaded once, never per phase).  Returns null when the files are absent (heart-only mode); throws BundleLoadError when present but invalid. */
export async function loadThoraxBundle(base = './data', onProgress = () => {}) {
  const t0 = performance.now(); const info = {};
  let mr; try { mr = await fetch(`${base}/thorax_manifest.json`); } catch (e) { return null; }
  if (!mr.ok) return null;
  let manifest; try { manifest = validateThoraxManifest(await mr.json()); } catch (e) { throw new BundleLoadError('thorax_manifest.json が不正です: ' + e.message, e); }
  onProgress('thorax');
  const t1 = performance.now(); const lr = await fetchOk(`${base}/thorax.u8.gz`, 'thorax.u8.gz'); const buf = await lr.arrayBuffer(); info.gzBytes = buf.byteLength; info.fetchMs = performance.now() - t1;
  const t2 = performance.now(); let data; try { data = await gunzip(buf); } catch (e) { throw new BundleLoadError('胸郭データの gzip 展開に失敗: ' + e.message, e); }
  info.decodeMs = performance.now() - t2; info.rawBytes = data.length; const g = manifest.grid;
  if (data.length !== g.nx * g.ny * g.nz) throw new BundleLoadError(`胸郭データのサイズが一致しません (${data.length})`);
  const t3 = performance.now(); const sha = await sha256hex(data); info.hashMs = performance.now() - t3;
  if (sha && sha !== manifest.data_sha256) throw new BundleLoadError('胸郭データの SHA-256 が manifest と一致しません');
  info.totalMs = performance.now() - t0; info.hashChecked = !!sha;
  return { manifest, thorax: new Thorax(manifest, data), info };
}
