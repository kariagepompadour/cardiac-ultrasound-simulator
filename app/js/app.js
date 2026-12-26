import { ScanEngine, ScanConverter, sectorGeometry, makePose, applyOffsets, PhaseClock, phaseIndex, LABEL_NAMES, LABEL_RGB, v3 } from './engine.js';
import { loadBundle, loadThoraxBundle } from './loader.js';
import { resolveProbePose, skinNormal, THORAX_NAMES, THORAX_RGB } from './thorax.js';
import { heartVisibility } from './viewcheck.js';
import { Structures } from './structures.js';
import { View3D, NullView3D } from './view3d.js';
import { runBenchmark, benchTable, glInfo } from './bench.js';
import { initPhase5 } from './phase5.js';
import { initBeamSchema } from './beamschema.js';
import { initInput } from './input.js';
import { initPhoneProbe, startMobileProbe } from './phoneprobe.js';
import { JetFlowModel, drawDoppler, dopplerColor } from './doppler.js';

// ------------------------------------------------------------------ i18n
const TXT = {
  ja: {
    title: '心エコーシミュレーター（試作・教育用）', bench: '性能測定', benchRun: '測定開始（約%s秒）', benchNote: 'この環境で通常画質/軽量画質 × 3Dあり/なしを順に測ります。実GPUのブラウザで実行してください。ソフトウェアGLと判定された場合は3Dの値は参考になりません。', benchSw: '⚠ ソフトウェアGL（%s）：3D・fpsは実機の値を代表しません', benchDl: 'JSONを保存', benchGpu: 'GPU: ', about: '出典・ライセンス', h3d: '3D 解剖（4Dデータ／走査面を同じ座標で表示）',
    hint3d: 'ドラッグ：回転 ／ ホイール：拡大縮小', lbl3dq: '3D解像度', rings: '弁輪リング', valves: '弁尖・腱索', names: '解剖ラベル', plane: '走査面',
    himg: '走査像', hview: '標準断面へ移動', mode: '表示', mEcho: 'エコー', mAna: '解剖断面', mBoth: '並べて表示',
    labels: 'ラベル名・輪郭', annulus: '弁輪（断面付近）', hbeat: '心周期', hr: '心拍数', phase: '位相', tmode: '時間軸',
    tpercent: 'データ準拠（R-R間隔の％）', tphysio: '生理学的補正（仮定）', hprobe: 'プローブ（基準姿勢からのずれ）',
    rot: '回転', tilt: 'チルト', fan: 'ファン', dx: '横移動', dn: '仰角方向', dd: 'ビーム方向', depth: '深さ', gain: 'ゲイン',
    reset: '基準姿勢に戻す (R)', spk: 'スペックル', bg: '背景テクスチャ（非解剖）', low: '軽量描画',
    helpBtn: '操作', echoHint: '走査像：Alt(Option)＋ドラッグでチルト／ファン（スマホは1本指ドラッグ）。詳しくは右上の「操作」。',
    keys: 'キー：↑↓ チルト ・ ←→ ファン ・ Space 拍動の停止/再開 ・ Q/E 回転 ・ Shift+矢印 横/仰角方向に移動 ・ Shift+[ ] ビーム方向 ・ 1〜9 標準断面 ・ R 基準姿勢 ・ , . 位相コマ送り（停止中）。エコー像上で Alt(Option)+ドラッグ：チルト/ファン。',
    caseSel: '症例', caseNormal: '正常', caseHide: '答えを隠す', caseTrue: '3Dモデルの真値', caseHidden: '（答えを隠しています）', dopNA: 'カラードップラーは、病態の症例（梗塞・拡張型）では表示しません。血流は、正常な心臓の容積変化から作った流れのデータで描いており、壁の動きを変えた症例では実際と食い違った血流になってしまうためです。正常例に切り替えると使えます。',
    dopMR: '僧帽弁逆流', mr0: 'なし', mr1: '軽度', mr2: '中等度', mr3: '高度',
    dop: 'カラードップラー（模式）', dopVortex: '左室内の巻き込み', dopNy: 'ナイキスト', dopBase: '基線', dopGain: 'カラーゲイン', dopUnavail: 'カラードップラー用の流れデータ(flow_model.json)を読み込めませんでした：', dopToward: 'プローブに向かう', dopAway: 'プローブから遠ざかる',
    dopNote: 'カラードップラーは【模式的な流れ】です（実測ではありません）。拡張期の僧帽弁流入と三尖弁流入だけを、弁輪から心尖に向かうジェットとして描きます（流量は心室ラベルの容積変化と弁の開閉タイミング由来。ジェットの形は説明用の仮定）。収縮期の駆出・弁逆流・狭窄・心室内の渦・左房側の流れは表現していません。速度は走査線方向の成分（青＝遠ざかる／赤＝向かう、BART）。ナイキスト限界を超えると折り返し、弁口付近でモザイクになります。流速・ジェットの長さは75 bpm換算で、心拍数を変えても cm/s は変わりません（再生時間だけが変わります）。肋骨・肺の音響陰影の中では色が弱くなります。左室内の巻き込み（渦）は、正常左室の拡張期にみられる血流の巻き込みを模式的に表示したもので、位置・強さは本症例の実測値ではありません（僧帽弁側のみ、チェックで消せます）。臨床的な妥当性の検証は行っていません。',
    loading: '読み込み中…', load_manifest: 'manifest を読み込み中', load_labels: '4Dラベルをダウンロード中', load_decode: '展開中', load_verify: '整合性を検証中',
    errload: 'データの読み込みに失敗しました：', errfile: 'このページはローカルサーバー経由で開いてください（例：python3 serve.py → http://127.0.0.1:8000/）。',
    retry: '再試行', frame: 'フレーム', of: '/', beat_paused: '停止中', mmUnit: 'mm',
    nogl: 'この環境では WebGL2 が使えないため 3D 表示は無効です（エコー像は動作します）。', closeBtn: '閉じる',
    pose: 'プローブ位置(RAS) ', unfinished: '【未完成断面】', thoraxOn: '胸郭モデル（合成・体表プローブ）', lyBody: '体表', lyBone: '肋骨・胸骨・脊椎', lyLung: '肺', lyLiver: '肝臓・横隔膜', lyVessel: '胸部大血管・IVC', lyHeart: '心臓', hThorax: '胸郭（3D表示）',
    onSkin: '体表に固定（入射角 %s°）', offBody: '⚠ ビームが体に当たっていません（直前の姿勢を維持）', oblique: '⚠ 入射角が大きすぎます（%s°）。接触が悪く画質が落ちます', visTxt: '心臓の可視率 %s%（肋骨・肺による遮蔽を含む）', ddOff: '（体表固定のため無効）',
    thoraxNote: '合成解剖モデル：Duke 4D心臓（症例pm0008）＋CT由来ではない暫定の胸郭。1人の実CTではありません。肋骨・肺・肝臓による音響遮蔽は教育用の近似です。',
    aboutBody: `<h3>出典・ライセンス</h3>
<p><b>解剖データ：</b>Duke 4D Heart labelmaps（PROMISE試験のCTから作成）。著作者表示：Dr. W. Paul Segars, Center for Virtual Imaging Trials, Duke University。ライセンス CC BY。引用：Malin EJ ほか. Med Phys 2025;52(7):e17945 (doi:10.1002/mp.17945)。</p>
<p><b>加工：</b>症例 pm0008 を使用。心臓周囲の切り出し、ラベルごとの符号付き距離場（SDF）による10位相→30位相の周期的時間補間、1 mm格子へのリサンプリング、弁輪（隣接ラベルの接触面）の抽出。CT画像そのものは含みません。</p>
<p><b>コード：</b>MIT License（Copyright (c) 2026 Kariage POMPADOUR Entertainment Corporation）。</p>
<p style="font-size:10px;color:var(--dim);margin-top:14px;line-height:1.5">教育用の模式的な試作であり、診断用ではありません。プローブ操作はスマートフォン／マウスによる簡易操作で、実際のプローブ操作とは異なります。臨床的な妥当性の検証は行っていません。詳細は docs/DATA_SOURCES.md を参照。<br>※友人の循環器専門医（日本循環器学会）から「教材として問題ない」との感想をもらっています。個人の感想であり、臨床的な検証ではありません。</p>`
  },
  en: {
    title: 'Cardiac Ultrasound Simulator (prototype, educational)', bench: 'Benchmark', benchRun: 'Start (about %s s)', benchNote: 'Measures normal/light quality x 3D on/off in this browser. Run it on a hardware-GL browser; if software GL is detected the 3D numbers are not representative.', benchSw: '⚠ Software GL (%s): 3D and fps are NOT representative of real hardware', benchDl: 'Save JSON', benchGpu: 'GPU: ', about: 'Sources & license', h3d: '3D anatomy (4D data; scan plane in the same coordinates)',
    hint3d: 'Drag: orbit / Wheel: zoom', lbl3dq: '3D resolution', rings: 'Valve rings', valves: 'Leaflets / chordae', names: 'Labels', plane: 'Scan plane',
    himg: 'Scan image', hview: 'Go to standard view', mode: 'Display', mEcho: 'Echo', mAna: 'Anatomy section', mBoth: 'Side by side',
    labels: 'Label names / contours', annulus: 'Annulus (near plane)', hbeat: 'Cardiac cycle', hr: 'Heart rate', phase: 'Phase', tmode: 'Time axis',
    tpercent: 'As in data (% of R-R)', tphysio: 'Physiological warp (assumed)', hprobe: 'Probe (offset from reference pose)',
    rot: 'Rotate', tilt: 'Tilt', fan: 'Fan', dx: 'Slide', dn: 'Elevation', dd: 'Beam axis', depth: 'Depth', gain: 'Gain',
    reset: 'Reset pose (R)', spk: 'Speckle', bg: 'Background texture (non-anatomical)', low: 'Light rendering',
    helpBtn: 'Controls', echoHint: 'Scan image: Alt(Option)+drag = tilt/fan (touch: one-finger drag). See "Controls" at the top right.',
    keys: 'Keys: ↑↓ tilt · ←→ fan · Space pause/resume beat · Q/E rotate · Shift+arrows slide/elevate · Shift+[ ] along beam · 1-9 standard views · R reset · , . step phase (paused). Alt(Option)+drag on the echo image: tilt/fan.',
    caseSel: 'Case', caseNormal: 'Normal', caseHide: 'Hide the answer', caseTrue: '3-D model reference', caseHidden: '(answer hidden)', dopNA: 'Colour Doppler is not shown for the pathology cases (infarct / dilated). The flow is drawn from a table built from the normal heart\'s volume changes, so for cases with altered wall motion it would show flow that does not match the wall motion. Switch back to the normal case to use it.',
    dopMR: 'Mitral regurgitation', mr0: 'None', mr1: 'Mild', mr2: 'Moderate', mr3: 'Severe',
    dop: 'Colour Doppler (schematic)', dopVortex: 'Ventricular recirculation', dopNy: 'Nyquist', dopBase: 'Baseline', dopGain: 'Colour gain', dopUnavail: 'Could not load the flow table for colour Doppler (flow_model.json): ', dopToward: 'toward the probe', dopAway: 'away from the probe',
    dopNote: 'Colour Doppler is a SCHEMATIC flow (not measured). Only diastolic mitral and tricuspid inflow are drawn, as jets running from the annulus toward the apex (flow rates come from the ventricular label volumes and the valve timing; the jet shape is an illustrative assumption). Systolic ejection, regurgitation, stenosis, intraventricular vortices and atrial-side flow are not modelled. Velocity is the component along the scan line (blue = away, red = toward, BART); it aliases beyond the Nyquist limit, giving a mosaic near the orifice. Speeds and jet lengths are for 75 bpm: changing the heart rate changes only the playback time, not the cm/s. Colour fades inside rib / lung acoustic shadows. The left-ventricular recirculation (vortex) is a schematic display of the inflow roll-up seen in a normal LV in diastole; its position and strength are not measured values of this case (mitral side only; can be switched off). Not clinically validated.',
    loading: 'Loading…', load_manifest: 'Loading manifest', load_labels: 'Downloading 4D labels', load_decode: 'Decompressing', load_verify: 'Verifying integrity',
    errload: 'Failed to load data: ', errfile: 'Open this page through a local server (e.g. python3 serve.py → http://127.0.0.1:8000/).',
    retry: 'Retry', frame: 'frame', of: '/', beat_paused: 'paused', mmUnit: 'mm',
    nogl: 'WebGL2 is unavailable here, so the 3D view is disabled (the echo image still works).', closeBtn: 'Close',
    pose: 'Probe position (RAS) ', unfinished: '[Incomplete view] ', thoraxOn: 'Thorax model (composite, body-surface probe)', lyBody: 'Body surface', lyBone: 'Ribs / sternum / spine', lyLung: 'Lungs', lyLiver: 'Liver / diaphragm', lyVessel: 'Great vessels / IVC', lyHeart: 'Heart', hThorax: 'Thorax (3D)',
    onSkin: 'On the skin (incidence %s°)', offBody: '⚠ The beam does not meet the body (previous pose kept)', oblique: '⚠ Incidence angle too large (%s°): poor contact, degraded image', visTxt: 'Heart visibility %s% (rib / lung shadowing included)', ddOff: '(disabled: probe is on the skin)',
    thoraxNote: 'Composite anatomical model: Duke 4D heart (case pm0008) + a placeholder thorax that is NOT derived from CT. Not one patient\'s real CT. Rib / lung / liver acoustics are educational approximations.',
    aboutBody: `<h3>Sources & license</h3>
<p><b>Anatomy:</b> Duke 4D Heart labelmaps (derived from PROMISE-trial CT). Attribution: Dr. W. Paul Segars, Center for Virtual Imaging Trials, Duke University. License: CC BY. Cite: Malin EJ et al. Med Phys 2025;52(7):e17945 (doi:10.1002/mp.17945).</p>
<p><b>Processing:</b> case pm0008; heart ROI crop, per-label signed-distance-field periodic temporal interpolation (10 → 30 phases), resampling to a 1 mm grid, valve annuli extracted from label contact surfaces. No CT images are included.</p>
<p><b>Code:</b> MIT License (Copyright (c) 2026 Kariage POMPADOUR Entertainment Corporation).</p>
<p style="font-size:10px;color:var(--dim);margin-top:14px;line-height:1.5">Educational, schematic prototype - not for diagnosis. Probe handling here (phone / mouse) is a simplified control and differs from handling a real transducer. It has not been clinically validated. See docs/DATA_SOURCES.md.<br>* A friend who is a cardiologist (board-certified, Japanese Circulation Society) said it works well as teaching material. This is one person's impression, not a clinical validation.</p>`
  }
};
const VIEW_EN = { IVC_LONG: 'IVC long axis (subcostal)', IVC_RA: 'IVC-RA junction (subcostal)', A4C: 'Apical 4-chamber', A2C: 'Apical 2-chamber', A3C: 'Apical 3-chamber (long axis)', PLAX: 'Parasternal long axis', PSAX_AV: 'PSAX: aortic valve level',
  PSAX_MV: 'PSAX: mitral valve level', PSAX_PM: 'PSAX: papillary muscle level', PSAX_AP: 'PSAX: apex', SC4C: 'Subcostal 4-chamber' };
const STATUS_EN = { '標準断面（弁尖・乳頭筋なし）': 'Standard view (no leaflets / papillary muscles)', '標準断面（弁尖なし）': 'Standard view (no leaflets)', '未完成（大動脈弁尖なし）': 'Incomplete (no aortic leaflets)',
  '未完成（僧帽弁尖・腱索なし）': 'Incomplete (no mitral leaflets / chordae)', '未完成（乳頭筋が独立構造ではない）': 'Incomplete (papillary muscles are not separate structures)', '標準断面': 'Standard view',
  '未完成（肝臓・横隔膜・心窩部窓なし）': 'Incomplete (no liver / diaphragm / subcostal window)' };
const NOTICES_EN = [
  'Heart-only model (Duke 4D Heart, case pm0008). Chest wall, ribs, lungs, liver and diaphragm are not modelled: intercostal spaces and acoustic windows are NOT reproduced.',
  'The echo background (label 0) is NOT real thoracic tissue; it is a placeholder texture for the region outside the model.',
  'Valve leaflets, chordae and papillary muscles are schematic: shapes are supplemented on top of the Duke 4D annulus rings (leaflet / chorda / papillary shape and valve timing are NOT dataset-derived).',
  'Speckle is a space-fixed random field and does not follow tissue motion.',
  'Educational, schematic simulation - not for diagnosis.'];

let lang = (navigator.language || 'ja').startsWith('ja') ? 'ja' : 'en';
const params = new URLSearchParams(location.search);
if (params.get('lang') === 'ja' || params.get('lang') === 'en') lang = params.get('lang');   // any other value is ignored (an unknown language would break every t() lookup)
const t = (k) => TXT[lang][k] ?? k;
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ state
const S = {
  show3d: true, app: null, mode: 'echo', viewKey: 'PLAX', base: null, off: { dx: 0, dn: 0, dd: 0, rot: 0, tilt: 0, fan: 0 },
  dop: { on: false, vortex: true, ny: 60, base: 0, gain: 0, model: null, err: null, buf: null, painted: 0 },
  useThorax: false, thorax: null, lastGood: null, depth: 160, halfDeg: 45, gain: 0, dr: 48, dirty: true, showLabels: false, showAnnulus: true, speckle: true, bg: true, low: params.get('quality') === 'low',
};
const perf = { echoMs: [], drawMs: [], d3Ms: [], frameT: [], renders: 0, bench: params.get('bench') === '1' };
const ema = (arr, v, n = 60) => { arr.push(v); if (arr.length > n) arr.shift(); };
const avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;

function applyLang() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach(el => { const k = el.dataset.i18n; if (TXT[lang][k]) el.textContent = TXT[lang][k]; });
  $('keys').textContent = t('keys'); $('lang').value = lang;
  const rl = $('readme-link'), fb = $('feedback-link');
  if (rl) {
    rl.href = 'https://github.com/kariagepompadour/cardiac-ultrasound-simulator/blob/master/' + (lang === 'ja' ? 'README_JA.md' : 'README.md');
    rl.title = lang === 'ja' ? '使い方・解説（GitHub）' : 'How to use & background (GitHub)';
  }
  if (fb) {
    fb.querySelector('.hdr-txt').textContent = lang === 'ja' ? ' 不具合報告' : ' Feedback';
    fb.title = lang === 'ja' ? '不具合・ご意見を送る（Googleフォーム）' : 'Send a bug report or feedback (Google Form)';
  }
  if (S.app) { buildViewButtons(); updateBanner(); updateReadouts(); }
  if (S.p5) S.p5.applyLang();
  if (S.input) S.input.refresh();
  if (S.beam) S.beam.refresh();
  if (S.phone) S.phone.refresh();
  if ($('echoHint')) $('echoHint').textContent = t('echoHint');
  if (S.dopSync) S.dopSync();
  updateCaseUi();
}
function updateBanner() {
  const n = lang === 'ja' ? S.app.manifest.notices_ja : NOTICES_EN;
  $('banner').textContent = S.useThorax ? '⚠ ' + thoraxNoteText() : '⚠ ' + n.slice(0, 2).join(' ');
  $('caseLabel').textContent = `Duke 4D Heart · ${S.app.manifest.case} · ${S.app.manifest.grid.spacing_mm} mm · ${S.app.manifest.phases.n} ${lang === 'ja' ? '位相' : 'phases'}`;
}

// ------------------------------------------------------------------ geometry / converters
function buildGeometry() {
  const q = S.low ? { nLines: 96, ds: 0.9 } : { nLines: 192, ds: 0.6 };
  S.geom = sectorGeometry({ depth: S.depth, halfDeg: S.halfDeg, ...q });
  const W = $('cEcho').width, H = $('cEcho').height;
  S.conv = new ScanConverter(W, H, S.geom);
  S.imgE = new ImageData(W, H); S.imgA = new ImageData(W, H);
  S.labPix = new Uint8Array(W * H);
}

// ------------------------------------------------------------------ view / pose
// banner / watermark text follow the thorax provenance: a real-CT-derived thorax must not be labelled "placeholder" (and the placeholder must not be labelled CT)
function realThorax() { return !!(S.thorax && S.thorax.manifest && S.thorax.manifest.provenance === 'totalsegmentator_v2'); }
function thoraxNoteText() {
  if (!realThorax()) return t('thoraxNote');
  const m = S.thorax.manifest, c = (m.source && m.source.case) || '';
  return lang === 'ja' ? `${m.notice_ja || ''} 肋骨・肺・肝臓による音響遮蔽は教育用の近似です。` : `${m.notice_en || ''} Rib / lung / liver acoustics are educational approximations.`;
}
function thoraxMark() { if (!realThorax()) return lang === 'ja' ? '合成解剖モデル（心臓：Duke pm0008／胸郭：CT由来ではない暫定）' : 'Composite model (heart: Duke pm0008 / thorax: placeholder, not CT)'; const c = S.thorax.manifest.source.case; return lang === 'ja' ? `合成解剖モデル（心臓：Duke pm0008／胸郭：TotalSegmentator ${c}）。単一患者のCTではありません` : `Composite model (heart: Duke pm0008 / thorax: TotalSegmentator ${c}); not a single patient's CT`; }
function viewDef(key) { const th = S.useThorax && S.thorax && S.thorax.manifest.views && S.thorax.manifest.views[key]; return th || S.app.manifest.views[key]; }
function setView(key) {
  const v = viewDef(key); if (!v) return;
  S.viewKey = key; if (S.p5) S.p5.onViewChange(); S.base = makePose(v.p, v.e1, v.d); S.off = { dx: 0, dn: 0, dd: 0, rot: 0, tilt: 0, fan: 0 }; S.lastGood = null; S.lastGoodOff = null;
  S.depth = v.depth_mm; S.halfDeg = v.half_deg; $('depth').value = S.depth; if (S.phone) S.phone.notifyReset();
  buildGeometry(); syncSliders(); S.dirty = true; updateReadouts();
}
function curPose() {
  const raw = applyOffsets(S.base, S.useThorax ? { ...S.off, dd: 0 } : S.off);          // on the skin the beam-axis slide is meaningless: the probe stays on the surface
  if (!(S.useThorax && S.thorax)) { S.skin = null; S.stopped = false; return raw; }
  // Body-surface mode NEVER scans with an unconstrained pose: resolveProbePose returns a skin-snapped pose or null (-> scanning stops).
  const mem = { lastGood: S.lastGood, lastGoodOff: S.lastGoodOff };
  const r = resolveProbePose(S.thorax, S.base, S.off, mem);
  S.lastGood = mem.lastGood; S.lastGoodOff = mem.lastGoodOff;
  if (!r.pose) { S.skin = { ok: false, stopped: true }; S.stopped = true; return null; }
  S.stopped = false;
  if (r.restoreOff) { S.off = { ...r.restoreOff }; syncSliders(); S.dirty = true; }
  const sp = r.pose, n = skinNormal(S.thorax, sp.p), inc = Math.acos(Math.max(-1, Math.min(1, -v3.dot(n, sp.d)))) * 180 / Math.PI;
  S.skin = r.status === 'ok' ? { ok: true, inc, snap: sp.snap } : { ok: false, rejected: true, status: r.status, inc, snap: sp.snap };
  return sp;
}
function syncSliders() { for (const k of ['rot', 'tilt', 'fan', 'dx', 'dn', 'dd']) $(k).value = S.off[k]; updateReadouts(); }
function setOff(k, v) { const el = $(k); S.off[k] = Math.max(+el.min, Math.min(+el.max, v)); el.value = S.off[k]; S.dirty = true; updateReadouts(); }

function updateReadouts() {
  if (!S.app) return;
  const u = { rot: '°', tilt: '°', fan: '°', dx: ' mm', dn: ' mm', dd: ' mm' };
  for (const k in u) $(k + 'v').textContent = (+S.off[k]).toFixed(0) + u[k];
  $('depthv').textContent = S.depth + ' mm'; $('gainv').textContent = (S.gain >= 0 ? '+' : '') + S.gain + ' dB';
  $('hrv').textContent = Math.round(S.clock.hr) + ' bpm';
  const v = viewDef(S.viewKey);
  const nm = lang === 'ja' ? v.name_ja : (v.name_en || VIEW_EN[S.viewKey]);
  const fe = v.fixed_probe_eval, st = (S.useThorax && v.status_ja) ? (lang === 'ja' ? v.status_ja : v.status_en) : fe ? (lang === 'ja' ? v.status_ja : `Fixed probe over the whole cycle: ${fe.phases_pass}/30 phases meet the view criteria` + (fe.fail_phases.length ? ` (fails at phases ${fe.fail_phases.join(',')}: ${fe.fail_features.join(', ')})` : '')) : (lang === 'ja' ? v.status_ja : (STATUS_EN[v.status_ja] || v.status_ja));
  const moved = Object.values(S.off).some(x => Math.abs(x) > 0.01);
  $('viewName').textContent = '— ' + nm + (moved ? (lang === 'ja' ? '（基準姿勢から移動中）' : ' (moved from reference)') : '');
  $('status').textContent = (st.includes('未完成') || st.includes('Incomplete') ? t('unfinished') : '') + st + ' / ' + (lang === 'ja' ? S.app.manifest.notices_ja[2] : NOTICES_EN[2]);
  $('dd').disabled = !!S.useThorax; $('ddv').textContent = S.useThorax ? t('ddOff') : (+S.off.dd).toFixed(0) + ' mm';
  document.querySelectorAll('#viewBtns button').forEach(b => b.classList.toggle('on', b.dataset.key === S.viewKey));
}
function buildViewButtons() {
  const box = $('viewBtns'); box.innerHTML = '';
  // order follows the usual TTE examination sequence: parasternal (long axis, short axes base -> apex), apical (4C -> 2C -> 3C), subcostal (4C, IVC)
  const order = ['PLAX', 'PSAX_AV', 'PSAX_MV', 'PSAX_PM', 'PSAX_AP', 'A4C', 'A2C', 'A3C', 'SC4C', 'IVC_LONG', 'IVC_RA'];
  order.forEach((k, i) => {
    const v = viewDef(k); if (!v) return;
    const b = document.createElement('button'); b.dataset.key = k;
    const unfinished = !S.useThorax && v.status_ja.includes('未完成');
    b.textContent = `${i < 9 ? i + 1 + ' ' : ''}${lang === 'ja' ? v.name_ja : (v.name_en || VIEW_EN[k])}${unfinished ? ' ⚠' : ''}`;
    b.onclick = () => setView(k); box.appendChild(b);
  });
}
function setNames3d() { const v3d = S.app && S.app.v3d; if (v3d && v3d.ok) v3d.names = Object.fromEntries(Object.entries(LABEL_NAMES).map(([k, v]) => [k, v[lang === 'ja' ? 1 : 0]])); }
function buildThoraxToggles(v3d) {
  const row = $('rowThorax'); row.innerHTML = ''; if (!v3d || !v3d.ok || !S.thorax) return;
  const defs = [['body', 'lyBody'], ['bone', 'lyBone'], ['lung', 'lyLung'], ['liver', 'lyLiver'], ['vessel', 'lyVessel']];
  for (const [k, tk] of defs) { const lab = document.createElement('label'), c = document.createElement('input'); c.type = 'checkbox'; c.checked = v3d.layerOn(k); c.id = 'ly_' + k; c.onchange = () => { v3d.setLayer(k, c.checked); S.dirty = true; }; lab.append(c, document.createTextNode(' ' + t(tk))); row.appendChild(lab); }
  const lab = document.createElement('label'), c = document.createElement('input'); c.type = 'checkbox'; c.checked = true; c.id = 'ly_heart'; c.checked = v3d.heartOn !== false; c.onchange = () => { v3d.setHeartVisible(c.checked); S.dirty = true; }; lab.append(c, document.createTextNode(' ' + t('lyHeart'))); row.prepend(lab);
}
function buildLayerToggles(v3d) {
  const row = $('rowLayers'); row.innerHTML = '';
  if (!v3d || !v3d.ok) return;                       // 3D unavailable: nothing to toggle
  const defs = [[1, 'LV'], [5, 'LV myo'], [2, 'RV'], [3, 'LA'], [4, 'RA'], [7, 'Ao'], [8, 'PA'], [6, 'wall']];
  for (const [l, nm] of defs) {
    const lab = document.createElement('label'); const c = document.createElement('input'); c.type = 'checkbox'; c.checked = v3d.alpha[l] > 0;
    c.onchange = () => { v3d.alpha[l] = c.checked ? (l === 6 ? 0.12 : l === 5 ? 0.35 : l >= 7 ? 0.8 : 0.55) : 0; S.dirty = true; };
    const sw = document.createElement('span'); sw.style.cssText = `display:inline-block;width:9px;height:9px;background:rgb(${LABEL_RGB[l].join(',')});margin:0 3px;border-radius:2px`;
    lab.append(c, sw, document.createTextNode(lang === 'ja' ? LABEL_NAMES[l][1] : LABEL_NAMES[l][0])); row.appendChild(lab);
  }
}

// ------------------------------------------------------------------ rendering
function renderFrame() {
  const A = S.app, t0 = performance.now();
  const phi = S.clock.phase, idx = phaseIndex(phi, A.vol.nphase), pose = curPose();
  if (S.beam) S.beam.draw(pose, S.depth, S.halfDeg);
  if (!pose) { drawStopped(); S.lastScan = null; S.lastIdx = idx; return; }          // no valid skin pose: scanning stopped, nothing is rendered from raw coordinates
  S.structs.update(phi);                       // valve/chordae meshes for the CONTINUOUS phase (not the quantised frame)
  const scan = S.engine.render(idx, pose, S.geom, { speckle: S.speckle, bg: S.bg, structs: S.structs, thorax: S.useThorax ? S.thorax : null });
  S.vis = S.useThorax ? heartVisibility(scan, S.geom) : null;
  const t1 = performance.now();
  const wantEcho = S.mode !== 'ana', wantAna = S.mode !== 'echo';
  if (wantEcho) {
    S.conv.drawEcho(scan, S.imgE.data, { gainDb: -4 + S.gain, dr: S.dr });
    if (S.dop.on && S.dop.model) {                 // flow interval = the one containing the continuous phase; valve gates from the continuous phase (anatomy uses the nearest frame)
      const nph = A.vol.nphase, di = Math.min(nph - 1, Math.floor(phi * nph + 1e-9)), gates = S.dop.model.gatesAt(phi * 100);
      S.dop.buf = S.dop.model.scan(di, pose, S.geom, S.dop.buf, gates, S.dop.vortex ? S.dop.model.vortexWeight(phi * 100) : 0);
      S.dop.painted = drawDoppler(S.conv, S.dop.buf, S.geom, S.imgE.data, { nyquist: S.dop.ny, shift: S.dop.base, gainDb: S.dop.gain, strength: scan.gain, variance: S.dop.model.mrLevel ? S.dop.model.varBuf : null });
    }
    $('cEcho').getContext('2d').putImageData(S.imgE, 0, 0);
  }
  if (wantAna) { S.conv.drawAnatomy(scan, S.imgA.data); $('cAna').getContext('2d').putImageData(S.imgA, 0, 0); }
  { let uf = 0; if (scan.unk) { if (wantEcho) uf = S.conv.drawUnknown(scan, S.imgE.data); if (wantAna) uf = Math.max(uf, S.conv.drawUnknown(scan, S.imgA.data)); if (uf > 0) { if (wantEcho) $('cEcho').getContext('2d').putImageData(S.imgE, 0, 0); if (wantAna) $('cAna').getContext('2d').putImageData(S.imgA, 0, 0); } }
    const un = $('unkNote'); if (un) { const show = uf > 0.003; un.hidden = !show; if (show) un.textContent = lang === 'ja' ? `青い斜線＝伝播経路が不明な領域（CT撮影範囲外、またはその奥）。画像の ${(uf * 100).toFixed(0)}% は有効な走査像ではありません。` : `Blue hatch = acoustic path unknown (outside the CT field of view, or behind it). ${(uf * 100).toFixed(0)}% of the sector is not a valid scan image.`; } }
  drawOverlays(scan, pose, idx);
  if (S.p5) S.p5.frame(scan, pose, idx);
  const t2 = performance.now();
  if (A.v3d && A.v3d.ok && S.show3d) A.v3d.draw(idx, pose, { depth: S.geom.depth, halfDeg: S.geom.halfDeg, minR: S.geom.minR, canvasW: S.conv.W, canvasH: S.conv.H, x0: S.conv.x0, y0: S.conv.y0, scale: S.conv.scale }, wantEcho ? $('cEcho') : $('cAna'));
  const t3 = performance.now();
  ema(perf.echoMs, t1 - t0); ema(perf.drawMs, t2 - t1); ema(perf.d3Ms, t3 - t2); perf.renders++;
  S.lastScan = scan; S.lastIdx = idx;
  updatePhaseUI(phi, idx);
}
function drawStopped() {
  for (const id of ['cEcho', 'cAna']) { const c = $(id), x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#ffb347'; x.font = '15px sans-serif'; x.textAlign = 'center';
    x.fillText(lang === 'ja' ? '走査停止：プローブを体表に置ける有効な姿勢がありません' : 'Scan stopped: no valid body-surface probe pose', c.width / 2, c.height / 2 - 8);
    x.fillText(lang === 'ja' ? '標準断面ボタンを押すか、スライダーを戻してください' : 'Press a standard-view button or move the sliders back', c.width / 2, c.height / 2 + 14); }
}
function drawOverlays(scan, pose, idx) {
  for (const [ovId, on] of [['oEcho', S.mode !== 'ana'], ['oAna', S.mode !== 'echo']]) {
    const ov = $(ovId); const ctx = ov.getContext('2d'); ctx.clearRect(0, 0, ov.width, ov.height); if (!on) continue;
    const conv = S.conv;
    // depth ruler + orientation marker
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = '11px system-ui'; ctx.textAlign = 'left';
    for (let d = 20; d < S.geom.depth; d += 20) { const [x, y] = conv.mmToPx(0, d); ctx.fillRect(x - 12, y, 5, 1); ctx.fillText(String(d / 10), x - 30, y + 4); }
    ctx.fillStyle = '#4dd2ff'; ctx.beginPath(); ctx.moveTo(conv.x0 + 40, 4); ctx.lineTo(conv.x0 + 52, 4); ctx.lineTo(conv.x0 + 46, 14); ctx.fill();
    if (S.showLabels) {
      conv.labelPixels(S.lastScan || scan, S.labPix); const W = conv.W, H = conv.H, lp = S.labPix;
      const id = ctx.getImageData(0, 0, W, H), d = id.data;
      for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
        const i = y * W + x, l = lp[i]; if (l === 255) continue;
        if (lp[i + 1] !== l && lp[i + 1] !== 255 || lp[i + W] !== l && lp[i + W] !== 255) { const o = i * 4; d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; d[o + 3] = 150; }
      }
      ctx.putImageData(id, 0, 0);
      const st = conv.labelStats(scan); ctx.font = '12px system-ui'; ctx.textAlign = 'center';
      for (const k in st) { const l = +k; if (l < 1 || l > 8 || st[k].area < 120) continue; const [x, y] = conv.mmToPx(st[k].x, st[k].y);
        const nm = lang === 'ja' ? LABEL_NAMES[l][1] : LABEL_NAMES[l][0]; const w = ctx.measureText(nm).width + 6;
        ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(x - w / 2, y - 11, w, 15); ctx.fillStyle = '#fff'; ctx.fillText(nm, x, y); }
    }
    if (S.showAnnulus) {
      const cols = { mitral: '#ffffff', aortic: '#00e5ff', tricuspid: '#ffa726', pulmonic: '#ce93d8' };
      for (const [k, v] of Object.entries(S.app.manifest.valves)) {
        for (const P of v.interpolated.ring[idx]) {
          const q = v3.sub(P, pose.p), n = v3.dot(q, pose.n); if (Math.abs(n) > 4) continue;
          const X = v3.dot(q, pose.e1), Y = v3.dot(q, pose.d); const r = Math.hypot(X, Y);
          if (r < conv.g.minR || r > S.geom.depth || Math.abs(Math.atan2(X, Y)) > S.geom.halfDeg * Math.PI / 180) continue;
          const [x, y] = conv.mmToPx(X, Y); ctx.fillStyle = cols[k]; ctx.beginPath(); ctx.arc(x, y, 4 - Math.abs(n) * 0.6, 0, 7); ctx.fill();
        }
      }
    }
    if (ovId === 'oEcho' && S.dop.on && S.dop.model) {         // colour bar (BART, Nyquist window) + schematic notice
      const bx = ov.width - 26, by = 22, bh = 110, N = S.dop.ny, sh = S.dop.base;
      for (let y = 0; y < bh; y++) { const v = sh + N - (y + 0.5) / bh * 2 * N, c = dopplerColor(v, { nyquist: N, shift: sh, gainDb: S.dop.gain }); ctx.fillStyle = c ? `rgb(${c[0]},${c[1]},${c[2]})` : '#000'; ctx.fillRect(bx, by + y, 12, 1); }
      ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.strokeRect(bx - 0.5, by - 0.5, 13, bh + 1);
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.font = '10px system-ui'; ctx.textAlign = 'right';
      ctx.fillText(`+${sh + N}`, bx - 3, by + 8); ctx.fillText(String(sh - N), bx - 3, by + bh); ctx.fillText('cm/s', bx + 12, by - 8);
      ctx.fillStyle = '#ff9a8a'; ctx.fillText(t('dopToward'), bx + 12, by + bh + 12); ctx.fillStyle = '#8ab4ff'; ctx.fillText(t('dopAway'), bx + 12, by + bh + 24);
      ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,211,77,0.95)'; ctx.font = '11px system-ui';
      ctx.fillText(lang === 'ja' ? 'カラードップラー：模式的な流れ（実測ではない）' : 'Colour Doppler: schematic flow (not measured)', 8, conv.H - 36);
    }
    // overlay text: phase + non-anatomical warning
    ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = '12px ui-monospace,Menlo,monospace';
    ctx.fillText(`${(S.clock.phase * 100).toFixed(0)}%  ${Math.round(S.clock.hr)}bpm`, 8, conv.H - 22);
    ctx.fillStyle = 'rgba(255,211,77,0.9)'; ctx.font = '11px system-ui';
    ctx.fillText(S.useThorax ? thoraxMark() : (lang === 'ja' ? '心臓単体モデル：胸壁・肋骨・肺なし／背景は非解剖' : 'Heart-only model: no chest wall/ribs/lungs; background not anatomical'), 8, conv.H - 8);
  }
}
function updatePhaseUI(phi, idx) {
  if (document.activeElement !== $('phase')) $('phase').value = (phi * 100).toFixed(1);
  $('phv').textContent = (phi * 100).toFixed(0) + ' %';
  $('phinfo').textContent = `${t('frame')} ${idx + 1}${t('of')}${S.app.vol.nphase}` + (S.clock.playing ? '' : ' · ' + t('beat_paused'));
  $('btnPlay').textContent = S.clock.playing ? '❚❚' : '▶';
}

function setThoraxMode(on) {
  if (!S.thorax) return; S.useThorax = on; S.lastGood = null; $('chkThorax').checked = on; if (S.app.v3d && S.app.v3d.ok) S.app.v3d.thoraxOn = on;
  updateBanner(); buildViewButtons(); setView(S.viewKey in (on ? S.thorax.manifest.views : S.app.manifest.views) ? S.viewKey : 'A4C');
}

// ------------------------------------------------------------------ main loop + HUD
let last = performance.now(), lastHud = 0, lastErrLog = -1e9;
function loop(now) {
  const dt = Math.min(1.0, (now - last) / 1000); last = now;   // wall-clock driven: slow frames drop phases, they never slow the heart
  const before = S.clock.phase;
  S.clock.update(dt);
  if (S.p5) S.p5.tick(before);
  const idxChanged = phaseIndex(S.clock.phase, S.app.vol.nphase) !== S.lastIdx;
  // An exception in one frame must not stop the animation loop for good: log it (rate-limited) and keep going.
  try {
    if (S.dirty || idxChanged || perf.bench) { renderFrame(); S.dirty = false; ema(perf.frameT, now); }
    if (now - lastHud > 500) { lastHud = now; updateHud(); }
  } catch (e) {
    S.dirty = false;
    if (now - lastErrLog > 5000) { lastErrLog = now; console.error('render error (loop continues):', e); }
  }
  requestAnimationFrame(loop);
}
function fps() { const a = perf.frameT; if (a.length < 2) return 0; return 1000 * (a.length - 1) / (a[a.length - 1] - a[0]); }
function updateHud() {
  const A = S.app, i = A.loadInfo;
  $('hud').textContent =
    `echo ${avg(perf.echoMs).toFixed(1)} ms | draw ${avg(perf.drawMs).toFixed(1)} ms | 3D ${avg(perf.d3Ms).toFixed(1)} ms | ${fps().toFixed(1)} fps (rendered frames)\n` +
    `load: ${(i.totalMs / 1000).toFixed(2)} s (gz ${(i.gzBytes / 1e6).toFixed(2)} MB → ${(i.rawBytes / 1e6).toFixed(1)} MB, decode ${i.decodeMs.toFixed(0)} ms, sha256 ${i.hashChecked ? i.hashMs.toFixed(0) + ' ms' : 'skipped'})\n` +
    `samples/frame ${S.geom.nLines}x${S.geom.nS}=${S.geom.nLines * S.geom.nS} | pose p=(${(curPose() || { p: ['stopped'] }).p.map(x => typeof x === 'number' ? x.toFixed(0) : x).join(',')})` +
    (S.useThorax && S.thorax ? `\nthorax: gz ${(S.thorax.info.gzBytes / 1e6).toFixed(2)} MB → ${(S.thorax.info.rawBytes / 1e6).toFixed(1)} MB, load ${S.thorax.info.totalMs.toFixed(0)} ms | ` + (S.skin && S.skin.ok ? t('onSkin').replace('%s', S.skin.inc.toFixed(0)) : t('offBody')) + (S.skin && S.skin.ok && S.skin.inc > 55 ? ' ' + t('oblique').replace('%s', S.skin.inc.toFixed(0)) : '') + (S.vis ? ' | ' + t('visTxt').replace('%s', (100 * S.vis.frac).toFixed(0)) : '') : '');
}

// ------------------------------------------------------------------ interaction
// ------------------------------------------------------------------ bug report / feedback form (prefills the first field with the app state; no personal data)
const FEEDBACK_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSeFubPbCMs8x3hFxMKXE5KsN56Ke3uGzG4L-SAMbI5nE-nPog/viewform';
const FEEDBACK_ENTRY_STATE = 'entry.1799182697';   // 「アプリと状況（自動入力）」欄
function openFeedbackForm(ev) {
  let text;
  try {
    const onOff = (v) => v ? 'ON' : 'OFF';
    const ua = navigator.userAgent;
    const device = /iPhone|iPad|Android|Mobile/i.test(ua) ? 'スマホ/タブレット' : 'PC';
    const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /Firefox\//.test(ua) ? 'Firefox' : 'その他';
    const caseId = new URLSearchParams(location.search).get('case');
    const caseName = CASE_IDS.includes(caseId) ? CASE_NAMES[caseId][0] : '正常';
    const modeName = { echo: 'エコー', ana: '解剖断面', both: '並べて表示' }[S.mode] || S.mode;
    const v = viewDef(S.viewKey);
    const moved = Object.values(S.off).some(x => Math.abs(x) > 0.01);
    const r0 = (x) => Math.round(+x);
    const o = S.off;
    const status = ($('status') ? $('status').textContent : '').replace(/\s+/g, ' ').trim().slice(0, 180);
    text = [
      '心エコーシミュレーター',
      `症例: ${caseName} / 言語: ${lang} / 表示: ${modeName} / 胸郭モデル: ${onOff(S.useThorax)}`,
      `標準断面: ${(v && v.name_ja) || S.viewKey}${moved ? '（基準姿勢から移動中）' : ''}`,
      `プローブのずれ: 回転 ${r0(o.rot)}° チルト ${r0(o.tilt)}° ファン ${r0(o.fan)}° 横 ${r0(o.dx)} 仰角方向 ${r0(o.dn)} ビーム方向 ${r0(o.dd)} mm / 深さ ${S.depth} mm ゲイン ${S.gain} dB`,
      `心周期: ${r0(S.clock.hr)} bpm 位相 ${(S.clock.phase * 100).toFixed(0)}% ${S.clock.playing ? '再生中' : '停止中'}`,
      `ドップラー: ${onOff(S.dop.on)}${S.dop.on ? ' 僧帽弁逆流 ' + ($('selMR') ? $('selMR').value : '') : ''} / スマホ連携: ${$('btnPhone') && $('btnPhone').classList.contains('on') ? 'あり' : 'なし'}`,
      `表示中の案内: ${status}`,
      `端末: ${device} / ${browser} / 画面 ${window.innerWidth}x${window.innerHeight}`
    ].join('\n');
  } catch (e) {
    text = '心エコーシミュレーター（状態の取得に失敗）';
  }
  window.open(FEEDBACK_FORM + '?usp=pp_url&' + FEEDBACK_ENTRY_STATE + '=' + encodeURIComponent(text), '_blank', 'noopener');
  if (ev) ev.preventDefault();
  return false;
}

function bindUI() {
  if ($('feedback-link')) $('feedback-link').onclick = openFeedbackForm;
  $('lang').onchange = (e) => { lang = e.target.value; applyLang(); setNames3d(); buildLayerToggles(S.app.v3d); buildThoraxToggles(S.app.v3d); S.dirty = true; };
  $('btnAbout').onclick = () => { $('aboutBox').innerHTML = t('aboutBody') + `<p><button id="aboutClose">${t('closeBtn')}</button></p>`; $('about').style.display = 'flex'; $('aboutClose').onclick = () => $('about').style.display = 'none'; };
  $('about').onclick = (e) => { if (e.target === $('about')) $('about').style.display = 'none'; };
  const setMode = (m) => { S.mode = m; $('mEcho').classList.toggle('on', m === 'echo'); $('mAna').classList.toggle('on', m === 'ana'); $('mBoth').classList.toggle('on', m === 'both');
    $('stackEcho').style.display = m === 'ana' ? 'none' : ''; $('stackAna').style.display = m === 'echo' ? 'none' : ''; S.dirty = true; };
  $('mEcho').onclick = () => setMode('echo'); $('mAna').onclick = () => setMode('ana'); $('mBoth').onclick = () => setMode('both');
  S.setMode = setMode;
  $('btnBench').onclick = () => {
    const gi = glInfo(), secs = 4, nc = gi.webgl2 && S.app.v3d.ok ? 4 : 2;
    const box = $('aboutBox'); $('about').style.display = 'flex';
    box.innerHTML = `<h3>${t('bench')}</h3><p class="hint">${t('benchNote')}</p><p>${t('benchGpu')}${gi.webgl2 ? gi.renderer : 'WebGL2 n/a'}</p>${gi.software ? `<p style="color:var(--warn)">${t('benchSw').replace('%s', gi.renderer)}</p>` : ''}<p><button id="benchGo">${t('benchRun').replace('%s', secs * nc)}</button> <button id="aboutClose">${t('closeBtn')}</button></p><div id="benchOut"></div>`;
    $('aboutClose').onclick = () => $('about').style.display = 'none';
    $('benchGo').onclick = async () => {
      $('benchGo').disabled = true; const ctx = { S, perf, has3D: S.app.v3d.ok, setQuality: (b) => { S.low = b; buildGeometry(); }, set3D: (b) => { S.show3d = b; $('stack3d').style.visibility = b ? '' : 'hidden'; }, renderFrame };
      const r = await runBenchmark(ctx, secs, (i, n, c) => { $('benchOut').textContent = `${i + 1}/${n}: ${c.quality}, 3D ${c.show3d ? 'ON' : 'OFF'} …`; });
      const tb = benchTable(r, lang); window.__benchResult = r;
      $('benchOut').innerHTML = `<table style="border-collapse:collapse;font-size:12px"><tr>${tb.head.map(x => `<th style="padding:3px 8px;border-bottom:1px solid var(--line)">${x}</th>`).join('')}</tr>${tb.rows.map(rw => `<tr>${rw.map(x => `<td style="padding:3px 8px;text-align:right">${x}</td>`).join('')}</tr>`).join('')}</table><p><button id="benchSave">${t('benchDl')}</button></p>`;
      $('benchSave').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 1)], { type: 'application/json' })); a.download = 'cardiac-sim-benchmark.json'; a.click(); };
      $('benchGo').disabled = false;
    };
  };
  $('chkLabels').onchange = (e) => { S.showLabels = e.target.checked; S.dirty = true; };
  $('chkAnnulus').onchange = (e) => { S.showAnnulus = e.target.checked; S.dirty = true; };
  $('chkValves').onchange = (e) => { S.app.v3d.showValves = e.target.checked; S.dirty = true; };
  $('chkRings').onchange = (e) => { S.app.v3d.showRings = e.target.checked; S.dirty = true; };
  $('chkNames3d').onchange = (e) => { S.app.v3d.showNames = e.target.checked; S.dirty = true; };
  $('chkPlane').onchange = (e) => { S.app.v3d.showPlane = e.target.checked; S.dirty = true; };
  $('chkSpk').onchange = (e) => { S.speckle = e.target.checked; S.dirty = true; };
  $('chkBg').onchange = (e) => { S.bg = e.target.checked; S.dirty = true; };
  $('chkThorax').onchange = (e) => { setThoraxMode(e.target.checked); };
  $('chkLow').onchange = (e) => { S.low = e.target.checked; buildGeometry(); S.dirty = true; };
  $('q3d').onchange = (e) => { S.app.v3d.scale = +e.target.value; S.app.v3d.setSize(S.app.v3d.cssW, S.app.v3d.cssH); S.dirty = true; };
  $('btnPlay').onclick = () => { S.clock.playing = !S.clock.playing; S.dirty = true; };
  $('hr').oninput = (e) => { S.clock.setHr(+e.target.value); updateReadouts(); S.dirty = true; };
  $('phase').oninput = (e) => { S.clock.playing = false; S.clock.setPhase(+e.target.value / 100); S.dirty = true; };
  $('tmode').onchange = (e) => { S.clock.setMode(e.target.value); S.dirty = true; };
  for (const k of ['rot', 'tilt', 'fan', 'dx', 'dn', 'dd']) $(k).oninput = (e) => { S.off[k] = +e.target.value; S.dirty = true; updateReadouts(); };
  $('depth').oninput = (e) => { S.depth = +e.target.value; buildGeometry(); S.dirty = true; updateReadouts(); };
  $('gain').oninput = (e) => { S.gain = +e.target.value; S.dirty = true; updateReadouts(); };
  const dopSync = () => {
    const N = S.dop.ny; S.dop.base = Math.max(-(N - 5), Math.min(N - 5, S.dop.base)); $('dopBase').min = -(N - 5); $('dopBase').max = N - 5; $('dopBase').value = S.dop.base;
    $('dopNyv').textContent = N + ' cm/s'; $('dopBasev').textContent = (S.dop.base >= 0 ? '+' : '') + S.dop.base + ' cm/s'; $('dopGainv').textContent = (S.dop.gain >= 0 ? '+' : '') + S.dop.gain + ' dB';
    for (const id of ['dopNy', 'dopBase', 'dopGain', 'chkVortex', 'selMR']) $(id).disabled = !S.dop.model || !S.dop.on;
    $('dopNote').hidden = !S.dop.on && !S.dop.err; $('dopNote').textContent = S.dop.err ? (S.dop.caseNA ? t('dopNA') : t('dopUnavail') + S.dop.err) : t('dopNote'); $('dopNote').style.cssText = S.dop.caseNA ? 'margin-top:4px;padding:4px 8px;border:1px solid #8a6d1a;background:#2a2410;color:#ffd34d;font-size:12px;line-height:1.5' : 'margin-top:2px'; S.dirty = true;
  };
  S.dopSync = dopSync;
  $('chkDop').onchange = (e) => { S.dop.on = e.target.checked && !!S.dop.model; if (e.target.checked && !S.dop.model) e.target.checked = false; dopSync(); };
  $('selMR').onchange = (e) => { if (S.dop.model) S.dop.model.setMR(+e.target.value); S.dirty = true; };
  $('chkVortex').onchange = (e) => { S.dop.vortex = e.target.checked; S.dirty = true; };
  $('dopNy').oninput = (e) => { S.dop.ny = +e.target.value; dopSync(); };
  $('dopBase').oninput = (e) => { S.dop.base = +e.target.value; dopSync(); };
  $('dopGain').oninput = (e) => { S.dop.gain = +e.target.value; dopSync(); };
  $('btnReset').onclick = () => setView(S.viewKey);
  const stepPhase = (dir) => { const n = S.app.vol.nphase; S.clock.setPhase(((phaseIndex(S.clock.phase, n) + dir + n) % n) / n); S.dirty = true; };
  const setDepth = (mm) => { S.depth = mm; $('depth').value = mm; buildGeometry(); S.dirty = true; updateReadouts(); };
  S.input = initInput({ S, $, setOff, setView, stepPhase, setDepth, getLang: () => lang });
  S.beam = initBeamSchema({ S, $, getLang: () => lang });
  S.phone = initPhoneProbe({ S, $, setOff, getLang: () => lang });
}


// ------------------------------------------------------------------ case (schematic pathology presets)
const CASE_IDS = ['anterior-mi', 'inferior-mi', 'dilated-cm'];
const CASE_NAMES = { 'anterior-mi': ['前壁梗塞', 'Anterior MI'], 'inferior-mi': ['下壁梗塞', 'Inferior MI'], 'dilated-cm': ['拡張型心筋症', 'Dilated cardiomyopathy'] };
function updateCaseUi() {
  const sel = $('selCase'); if (!sel) return; const cur = new URLSearchParams(location.search).get('case'), li = lang === 'ja' ? 0 : 1;
  sel.innerHTML = ''; [['', t('caseNormal')], ...CASE_IDS.map(id => [id, CASE_NAMES[id][li]])].forEach(([v, n]) => { const o = document.createElement('option'); o.value = v; o.textContent = (v ? '' : t('caseSel') + '：') + n; sel.appendChild(o); });
  sel.value = CASE_IDS.includes(cur) ? cur : '';
  const pa = S.app && S.app.manifest.pathology, bar = $('caseBar'); bar.hidden = !pa; if (!pa) return;
  const tr = pa.truth, hide = $('chkHideAns').checked;
  $('caseName').textContent = lang === 'ja' ? pa.ja : pa.en;
  $('caseTruth').textContent = hide ? t('caseHidden') : `${t('caseTrue')}：EDV ${tr.edv_ml} mL ／ ESV ${tr.esv_ml} mL ／ EF ${tr.ef_pct} %`;
  $('caseNote').textContent = lang === 'ja' ? '模式的な病態例です（実際の症例の再現ではありません）。弁・弁輪・乳頭筋の動きは正常のままです。診断用ではありません。' : 'A schematic example, not a reproduction of a real patient. Valve, annulus and papillary-muscle motion stay normal. Not for diagnosis.';
}
$('selCase').onchange = () => { const u = new URL(location.href); if ($('selCase').value) u.searchParams.set('case', $('selCase').value); else u.searchParams.delete('case'); location.href = u.toString(); };
$('chkHideAns').onchange = updateCaseUi;

// ------------------------------------------------------------------ boot
async function boot() {
  applyLang();
  $('err').style.display = 'none'; $('banner').textContent = t('loading');
  let bundle;
  try {
    const caseId = CASE_IDS.includes(params.get('case')) ? params.get('case') : null;
    bundle = await loadBundle(caseId ? './data/path_' + caseId : './data', (st) => { $('banner').textContent = t('load_' + st) + '…'; });
  } catch (e) {
    const msg = t('errload') + e.message + (location.protocol === 'file:' ? ' — ' + t('errfile') : '');
    $('err').innerHTML = ''; $('err').append(document.createTextNode(msg + ' '));
    const b = document.createElement('button'); b.textContent = t('retry'); b.onclick = boot; $('err').appendChild(b); $('err').style.display = 'block';
    $('banner').textContent = ''; window.__simError = e.message; return;
  }
  let tb = null;
  try { tb = await loadThoraxBundle(({ synthetic: './data_synthetic_thorax', s1404: './data_s1404_thorax' })[params.get('thorax')] || './data', (st) => { $('banner').textContent = t('load_labels') + '…'; }); } catch (e) { console.warn('thorax load failed', e); window.__thoraxError = e.message; }
  const { manifest, vol, info } = bundle;
  S.clock = new PhaseClock({ hr: 75, mode: 'percent', esPct: 40 });
  S.engine = new ScanEngine(vol);
  if (params.get('case') && CASE_IDS.includes(params.get('case'))) { S.dop.err = 'case'; S.dop.caseNA = true; } else try { const fr = await fetch('./data/flow_model.json'); if (!fr.ok) throw new Error('HTTP ' + fr.status); S.dop.model = new JetFlowModel(vol, await fr.json()); } catch (e) { console.warn('flow model unavailable', e); S.dop.err = String(e.message || e); }
  S.structs = new Structures(manifest);
  S.app = { manifest, vol, loadInfo: info, v3d: null };
  if (tb && params.get('thorax') !== '0') { S.thorax = tb.thorax; S.thorax.info = tb.info; S.useThorax = true; S.depth = 190; }
  let v3d = null;
  try { if (params.get('no3d') === '1') throw new Error('3D disabled by ?no3d=1'); v3d = new View3D($('c3d'), $('o3d'), vol, manifest); } catch (e) { console.warn('3D init failed', e); v3d = new NullView3D(String(e.message || e)); }
  S.app.v3d = v3d; v3d.structs = S.structs; if (v3d.ok && S.thorax) v3d.setThorax(S.thorax);
  if (v3d.ok) { setNames3d(); v3d.setSize(Math.min(560, Math.floor(window.innerWidth * 0.45)), 520); buildLayerToggles(v3d); buildThoraxToggles(v3d); }
  else { $('c3d').style.display = 'none'; $('o3d').style.display = 'none'; const m = document.createElement('div'); m.id = 'nogl'; m.style.cssText = 'padding:14px;color:#ffd34d;line-height:1.5'; m.dataset.i18n = 'nogl'; m.textContent = t('nogl'); $('stack3d').appendChild(m); document.querySelectorAll('#rowLayers, #q3d, #chkRings, #chkValves, #chkNames3d, #chkPlane').forEach(el => { const r = el.closest('.row') || el; el.disabled = true; r.style.opacity = 0.4; }); window.__no3d = v3d.reason; }
  bindUI(); $('chkDop').disabled = !S.dop.model; S.dopSync(); S.p5 = initPhase5({ S, $, lang: () => lang, curPose, markDirty: () => { S.dirty = true; } }); { const cc = $('cycleCard'), ew = $('ecgWrap'); if (cc && ew) { cc.style.margin = '6px 0 0'; ew.parentNode.insertBefore(cc, ew); } } $('chkThorax').checked = S.useThorax; $('chkThorax').disabled = !S.thorax; applyLang(); updateBanner(); buildViewButtons();
  $('viewPair').after($('rowDop'), $('dopNote'));           // directly under the scan image (phase 5 inserts its own blocks after it)
  { const v = new URLSearchParams(location.search).get('view'); setView(v && S.app.manifest.views[v] ? v : 'PLAX'); }       // first button of the standard exam order; ?view=A4C opens another view
  if (params.get('view')) setView(params.get('view'));
  if (params.get('mode')) S.setMode(params.get('mode'));
  if (params.get('mr') && S.dop.model) { const m = Math.max(0, Math.min(3, +params.get('mr') || 0)); S.dop.model.setMR(m); $('selMR').value = m; }
  if (params.get('dop') === '1' && S.dop.model) { $('chkDop').checked = true; S.dop.on = true; S.dopSync(); }
  if (params.get('tool')) S.p5.setTool(params.get('tool'));
  window.__sim = { S, doppler: S.dop, perf, setThoraxMode, setView, setOff, renderFrame, fps, engine: S.engine, manifest, vol, makePose, applyOffsets, curPose, phaseIndex, loadInfo: info, ready: true, labelsOn: (b) => { S.showLabels = b; S.dirty = true; } };
  requestAnimationFrame((n) => { last = n; loop(n); });
}
if (params.get('probe') === 'local') startMobileProbe();   // opened from the phone-pairing QR: only the blind-probe screen, no data download
else boot();
