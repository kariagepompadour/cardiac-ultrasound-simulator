// Phase 5 UI: ECG strip, M-mode, B-mode calipers / LV / IVC measurements, Simpson biplane EF.  Educational, non-diagnostic.
// Everything geometric goes through SectorMap (mm), never canvas pixels.
import { SectorMap, selfIntersects, dist2, classifyPoint, polygonArea, diskWidths, simpsonBiplane, fractionalShortening, ejectionFraction, traceProblems, planeKind, dimensionValidity, checkPhaseRole, lvReference } from './measure.js';
import { ecgTimes, drawEcgStrip, valveEvents, lvVolumeCurve } from './ecg.js';
import { MMode, drawMMode, drawMMCursor } from './mmode.js';
import { phaseIndex } from './engine.js';
import { reason, FSTOL, classifyWall, wallReasons, fsCorrespondence, endocardialEval, pathValidity, regionObservable, centroidOf, isCavity } from './measure2.js';
import { Structures } from './structures.js';

const TX = {
  ja: {
    tools: '操作モード', free: '自由走査', measure: 'Bモード計測', mmode: 'Mモード', simpson: 'Simpson法 EF',
    edu: '教育用・非診断用。合成解剖モデル（Duke心臓＋CT胸郭）と合成心電図を使用。心エコー専門医による確認は未実施です。Duke心臓とCT胸郭の大動脈は連結していないため、大動脈径・上行大動脈の形状・大動脈血流の評価は提供しません。',
    ecgOverlap: '警告：この心拍数・時間設定では、T波の終わりが次拍のP波の開始より後ろになります（生理的範囲を超えた設定）。教育用の合成波形であり、実際の波形とは異なります。', ecgOn: '心電図を表示', ecgNote: '合成心電図は教育用の波形で、実患者の測定データではありません。電気的事象と機械的事象は同時ではありません（T波終末は大動脈弁閉鎖の約20 ms後と仮定）。',
    mHint: 'Mモード：Bモード上をクリック／ドラッグして走査線を選びます（黄色の破線）。Mモードは現在のプローブ位置とこの走査線から生成されます。',
    mDepth: '深度 (mm)', mTime: '時間（心電図と同じ時間軸）',
    tCal: '汎用キャリパー', tLVIDd: 'LVIDd', tLVIDs: 'LVIDs', tIVSd: 'IVSd', tLVPWd: 'LVPWd', tIVC: 'IVC径', delAll: '全て削除', del: '削除',
    pauseNote: '計測のため拍動を停止しました。', clickTwo: '2点をクリックして計測（点はドラッグで移動、Deleteで削除）。', placing: 'もう1点をクリックしてください。',
    res: '計測結果', none: '（なし）', stale: '別の位相・断面で計測（現在の画像には表示されません）', rejected: '点を置けません：', outSector: '画像（セクタ）の外です', unkPath: '伝播経路が不明な領域（CT撮影範囲外）です',
    valid: '有効', invalid: '参考値（不適切な計測）', fs: '左室内径短縮率 FS', fsNeed: 'LVIDd（拡張末期）とLVIDs（収縮末期）の両方が必要です',
    edBtn: '拡張末期へ（R波）', esBtn: '収縮末期へ（T波終末付近）', ivcNote: 'IVC径のみ。呼吸性変動を実装していないため、虚脱率・右房圧の推定は行いません。',
    sSlot: 'トレース枠', sA4Ced: 'A4C 拡張末期', sA4Ces: 'A4C 収縮末期', sA2Ced: 'A2C 拡張末期', sA2Ces: 'A2C 収縮末期',
    sHelp: '手順：A4C/A2C断面に移動 → 拍動を停止 → 拡張末期/収縮末期の位相に合わせる → 僧帽弁輪の一端 → 心内膜に沿って心尖部を回り → 僧帽弁輪の他端 の順にクリック → 「トレース確定」。',
    sFinish: 'トレース確定', sClear: '枠を消去', sRef: '参照輪郭（自動・正解）を表示', sUseRef: '参照トレースを挿入（自動・手動ではありません）', sPts: '点', sDone: '確定', sEmpty: '未入力',
    sResult: 'Simpson法（ビプレーン）', edv: 'EDV', esv: 'ESV', ef: 'EF', ref3d: '3Dモデル基準値', diff: '差', mL: 'mL',
    sNeed: 'A4CとA2Cの拡張末期・収縮末期（4枠）のトレースが必要です。', sNoForce: '2D計測値は3D基準値に合わせていません。差は手技・断面・トレースの違いと、Duke固有の左室長軸短縮を含みます。',
    sLen: '左室長軸（トレース）', sLen3d: '3Dモデルの左室長（僧帽弁輪面〜心尖）', sShort: '短縮', sFore: 'プローブ操作による心尖部短縮像はトレース長が3Dより短くなります。Dukeデータ自体も左室長軸が20〜23%短縮したデータです（別の要因）。',
    sMism: '2断面の長軸差', plane: '断面と左室長軸の角度', unknown: '不明', auto: '自動(参照)', manual: '手動',
    stopped: 'この状態では計測できません。', mline: 'M', bpm: 'bpm', beats: '拍',
  },
  en: {
    tools: 'Mode', free: 'Free scan', measure: 'B-mode measure', mmode: 'M-mode', simpson: 'Simpson EF',
    edu: 'Educational, non-diagnostic. Uses a composite anatomical model (Duke heart + CT thorax) and a synthetic ECG. Not reviewed by an echocardiography specialist. The aorta of the Duke heart is not connected to the CT thorax, so no aortic diameter, ascending-aorta shape or aortic flow is offered.',
    ecgOverlap: 'Warning: with this heart rate / timing mode the end of the T wave falls after the onset of the next P wave (beyond the physiological range of the synthetic model). The waveform is educational and not realistic here.', ecgOn: 'Show ECG', ecgNote: 'The synthetic ECG is an educational waveform, not patient data. Electrical and mechanical events are not simultaneous (T-wave end assumed ~20 ms after aortic closure).',
    mHint: 'M-mode: click / drag on the B-mode image to choose the scan line (yellow dashed). The M-mode is generated from the current probe pose and this line.',
    mDepth: 'Depth (mm)', mTime: 'Time (same axis as the ECG)',
    tCal: 'Caliper', tLVIDd: 'LVIDd', tLVIDs: 'LVIDs', tIVSd: 'IVSd', tLVPWd: 'LVPWd', tIVC: 'IVC diameter', delAll: 'Delete all', del: 'Delete',
    pauseNote: 'The heart was paused for measuring.', clickTwo: 'Click two points (drag a point to move it, Delete key removes).', placing: 'Click the second point.',
    res: 'Results', none: '(none)', stale: 'measured at another phase / plane (not shown on the current image)', rejected: 'Cannot place the point: ', outSector: 'it is outside the image (sector)', unkPath: 'its acoustic path is unknown (outside the CT range)',
    valid: 'valid', invalid: 'reference only (not a valid measurement)', fs: 'Fractional shortening FS', fsNeed: 'needs both LVIDd (end-diastole) and LVIDs (end-systole)',
    edBtn: 'Go to end-diastole (R wave)', esBtn: 'Go to end-systole (T-wave end)', ivcNote: 'IVC diameter only. Respiratory variation is not modelled, so collapsibility and RA pressure are not estimated.',
    sSlot: 'Trace slot', sA4Ced: 'A4C end-diastole', sA4Ces: 'A4C end-systole', sA2Ced: 'A2C end-diastole', sA2Ces: 'A2C end-systole',
    sHelp: 'Steps: go to A4C / A2C → pause → set end-diastole / end-systole → click one mitral annulus end → along the endocardium around the apex → the other annulus end → "Finish trace".',
    sFinish: 'Finish trace', sClear: 'Clear slot', sRef: 'Show reference contour (automatic, ground truth)', sUseRef: 'Insert reference trace (automatic, not manual)', sPts: 'pts', sDone: 'done', sEmpty: 'empty',
    sResult: 'Simpson method of disks (biplane)', edv: 'EDV', esv: 'ESV', ef: 'EF', ref3d: '3-D model reference', diff: 'diff', mL: 'mL',
    sNeed: 'Traces of A4C and A2C at end-diastole and end-systole (4 slots) are required.', sNoForce: 'The 2-D result is NOT forced to match the 3-D reference. The difference includes technique, plane and tracing differences and the Duke data\'s own shortened LV long axis.',
    sLen: 'LV long axis (trace)', sLen3d: '3-D model LV length (mitral annulus plane to apex)', sShort: 'shortening', sFore: 'Probe-induced apical foreshortening makes the traced length shorter than the 3-D length. The Duke data itself also has a 20-23 % shortened LV long axis (a separate cause).',
    sMism: 'long-axis mismatch between views', plane: 'angle between plane and LV long axis', unknown: 'unknown', auto: 'auto (reference)', manual: 'manual',
    stopped: 'Cannot measure in this state.', mline: 'M', bpm: 'bpm', beats: 'beats',
  },
};

// Phase 5.1: Japanese texts for the localisable reasons (English text is carried by the reason object itself).  {x} = reason params.
const W_JA = { basal: '基部側', mid: '中間部', apical: '心尖部', imgLeft: '画像の左', imgRight: '画像の右', outside: '心内膜の外側（心筋など他の組織を含んでいる）', inside: '血液腔の内側（内腔を削っている）', septum: '心室中隔', posterior: '左室後壁（自由壁）', other: '中隔でも後壁でもない壁', trace: 'トレース', line: '線', ED: '拡張末期', ES: '収縮末期' };
const RJA = {
  trFew: '点が少なすぎます（弁輪・壁・心尖・弁輪の順に6点以上）', ptOutside: '画像（セクタ）の外に点があります', ptUnknown: '音響経路が不明（CT範囲外）の領域に点があります', trCross: 'トレースが自分自身と交差しています', trArea: '囲まれた面積が小さすぎます（3 cm²未満）',
  zeroLen: '2点が同一点（または1 mm未満）です：計測になっていません', trAxisBad: '長軸を定義できません', trShort: '長軸が40 mm未満です', trAnnW: '弁輪幅が15–55 mmの範囲外です', oblique: '臓器の軸と断面のなす角が{deg}°で、長軸像でも短軸像でもない斜め断面です（長軸像は{tol}°未満が必要）', notPerp: '計測線が臓器の軸から{deg}°です（軸に垂直から{tol}°以内が必要）',
  phaseRole: 'この位相は{want}ではありません（左室容積{v} mL、拡張末期 {ed} / 収縮末期 {es} mL）', phaseSwap: '。拡張末期と収縮末期を取り違えている可能性があります',
  wallEnds: '線が壁を横切っていません：左室内腔が片方の端の外側に、組織がもう片方の外側にある必要があります', papillary: '線が乳頭筋を含む（または乳頭筋から始まっている）ため、壁厚として計測できません', wallTissue: '線の{pct}%しか心筋・壁ラベルの中にありません',
  notSeptum: 'これは{got}であり、心室中隔（IVSd）ではありません（{rvTxt}）', notPosterior: 'これは{got}であり、左室後壁（LVPWd）ではありません（{rvTxt}）', wallLevel: '計測位置が僧帽弁輪から左室長の{pct}%です（基部〜中部：{lo}–{hi}%が必要）', wallDir: '線が壁の半径方向から{deg}°ずれています（{tol}°以内：壁は斜めでなく横切って測ります）',
  lvLevel: '計測位置が僧帽弁輪から左室長の{pct}%です（基部〜中部：5–75%が必要）', ivcView: 'この走査面にIVC内腔がほとんど写っていません（面内のIVC {mm2} mm²）：断面名ではなく面内の解剖で判定しています', noAxis: '臓器の軸が得られません', lineTissue: '線の{pct}%しか期待する組織（{tissue}）の中にありません', endBorder: '端点が外側の境界上にありません（3 mm先も同じ組織が続いています）',
  fsNeed: 'LVIDd（拡張末期）とLVIDs（収縮末期）の両方が必要です', fsOrder: 'LVIDsの方がLVIDdより大きい：拡張末期と収縮末期を取り違えている可能性があります', fsItemInvalid: '{which}自体が無効な計測です', fsPlane: 'LVIDdとLVIDsの断面が{deg}°ずれています（同一断面：{tol}°未満が必要）', fsKind: '左室軸に対する断面の種類が違います（{a} と {b}）', fsLevel: '左室長軸上の計測レベルが違います：拡張末期 {a}% / 収縮末期 {b}%（僧帽弁輪から、許容 {tol} ポイント）', fsDir: '2本の計測線の向きが{deg}°違います（許容{tol}°）：別の壁の組み合わせです',
  noCavity: 'モデルの左室内腔がこの断面にほとんどありません', trMean: 'トレースは平均して心内膜から{v} mm離れています（許容{tol} mm）', trP95: 'トレースの95%が心内膜から{v} mm以内です（許容{tol} mm）', trRun: '{level}・{side}側：トレースが最大{max} mm、{kind}に外れています（{len} mm区間）',
  trRecall: 'トレースが断面内の左室内腔の{pct}%しか囲んでいません（{tol}%以上が必要）', trLeak: '囲んだ面積の{pct}%が左室内腔ではありません（許容{tol}%）', trAnnulus: '僧帽弁輪の端点がモデルの僧帽弁輪面から{v} mm離れています（許容{tol} mm）', trEndWall: '弁輪側の端点が心内膜から{v} mm離れています（許容{tol} mm）：トレースは弁輪レベルの壁から始まり壁で終わる必要があります', trApex: 'トレースの心尖がモデルの心尖から{v} mm離れています（許容{tol} mm）',
  trFore: '心尖部短縮：トレースの長軸がモデルの左室長より{pct}%短く、断面が心尖を通っていません', trForeWarn: '軽度の心尖部短縮：長軸が左室長より{pct}%短くなっています', trAxis: '左室長軸と断面のなす角が{deg}°です（許容{tol}°）：長軸断面ではありません',
  pathOutside: '{what}の一部が画像（セクタ）の外にあります', pathUnknown: '{what}の一部が音響経路の不明な領域（CT範囲外またはその背後）を通っています。解剖ラベルがあっても超音波では観察できません', pathShadow: '{what}の一部（{pct}%）が強い音響陰影（肋骨・肺）の中にあります：モデルにラベルがあっても構造を識別できません',
  regionBad: 'トレース内の{pct}%が観察できません（CT未知{unk}・陰影{sh}・セクタ外{out}・配信範囲外{grid}・判定不能{undet}サンプル）：容積には空洞全体が見える必要があります', regionSome: 'トレース内の{pct}%が観察できていません（CT未知{unk}・陰影{sh}・セクタ外{out}・配信範囲外{grid}）。許容内ですが、容積の一部は観察されていない領域を含みます', pathGrid: '{what}の一部がスキャンの配信範囲の外にあります（データなし）', pathUndet: '{what}の一部が観察できるか判定できません（スキャンデータなし）：観察不能として扱います', fsPos: 'LVIDdとLVIDsの走査面の位置が{mm} mmずれています（許容{tol} mm）：同じ位置・同じ面で計測してください', fsModel: 'LVIDdとLVIDsは異なる胸郭モデルで計測されています', slotPos: '{a}と{b}の走査面の位置が{mm} mmずれています（許容{tol} mm）', slotModel: '4つのトレースの胸郭モデル（または標準断面）が混在しています', slotAngle2: 'A4CとA2Cの面のなす角がEDで{ed}°、ESで{es}°と異なります（差の許容{tol}°）', ivcNoAxis: 'IVCの解剖学的な長軸を定義できません（この断面にIVC内腔が十分写っていません）',
  slot4c: 'A4Cには四つの心腔（左室・右室・左房・右房）がこの断面に必要です（モデルの断面：左室{lv} 右室{rv} 左房{la} 右房{ra} mm²）', slot2c: 'A2Cは左房と左室だけの断面が必要です（右心系が入っています：右室{rv} 右房{ra} mm²、または左房{la} / 左室{lv} mm²が不足）',
  slotAxis: '左室長軸と断面のなす角が{deg}°です（許容{tol}°）', slotPair: '{a}と{b}で断面が{deg}°ずれています（同じ断面でEDとESを撮る必要があります。許容{tol}°）', slotPhase: 'A4CとA2Cの位相が合っていません（{a} と {b}：同じ心周期の位相で{tol}位相以内が必要）', slotLen: 'A4CとA2Cの長軸長の差が{pct}%です（許容{tol}%）', slotLenWarn: 'A4CとA2Cの長軸長の差が{pct}%です（10%を超えています）', slotAngle: 'A4CとA2Cの断面のなす角が{deg}°です（35–90°が必要）',
  abort_probe: 'プローブが動いたため、未確定の計測を中止しました', abort_phase: '心周期が変わった（拍動の再開など）ため、未確定の計測を中止しました', abort_model: '標準断面または胸郭モデルが変わったため、未確定の計測を中止しました', abort_stopped: '走査が停止したため、未確定の計測を中止しました', abort_range: '表示範囲の変更で点が画像の外／不明領域になったため、未確定の計測を中止しました',
};
const fmtReason = (r, lang) => {
  const code = r && r.code; if (lang !== 'ja' || !code) return String(r);
  let t = RJA[code]; if (!t) return String(r); const p = { ...r.params };
  if (code === 'phaseRole') { p.want = W_JA[p.want] || p.want; t = RJA.phaseRole + (p.swapped ? RJA.phaseSwap : ''); }
  if (code === 'notSeptum' || code === 'notPosterior') { p.got = W_JA[p.got] || p.got; p.rvTxt = (p.rv ? '壁の後ろに右室腔があります' : '壁の後ろに右室腔はありません'); }
  for (const k of ['level', 'side', 'kind', 'what']) if (p[k] !== undefined && W_JA[p[k]]) p[k] = W_JA[p[k]];
  if (['pathOutside', 'pathUnknown', 'pathShadow', 'pathGrid', 'pathUndet'].includes(code)) p.what = W_JA[r.params.what] || r.params.what;
  return t.replace(/\{(\w+)\}/g, (m, k) => (p[k] !== undefined ? p[k] : m));
};

Object.assign(TX.ja, { ideal: 'モデル断面（理想）', autoNote: '自動参照輪郭はモデルに基づく参照値で、専門医が確認した臨床的な正解画像ではありません。', sIdeal: 'モデル断面の理想輪郭を挿入（参照）', sFeed: 'トレースの評価（教育用フィードバック。自動修正はしません）', sMetrics: '心内膜からの距離：平均 {mean} / 95% {p95} / 最大 {max} mm・囲んだ内腔 {recall}%・内腔外 {leak}%', sTolNote: '許容範囲はモデル解像度（1 mm）と画像の性質から決めた教育用の値で、臨床の普遍的な基準ではありません。', sWarn: '注意', sOk: '評価：問題なし（教育用基準）', sInc: '含まれた他の組織：{t}',
  lockNote: '計測中は断面・心周期・モデルが固定されます（変わると未確定の計測は中止）。', pairNote: '2D/3D差の要因は docs/PHASE5_1_SIMPSON.md', fsWhy: 'FSを有効にできない理由', ivsLvpw: '中隔/後壁の判定' });
Object.assign(TX.en, { ideal: 'model cut (ideal)', autoNote: 'The automatic reference contour is a model-based reference value, not a clinically verified correct image (no specialist review).', sIdeal: 'Insert ideal contour of the model cut (reference)', sFeed: 'Trace evaluation (educational feedback; nothing is corrected automatically)', sMetrics: 'distance to the endocardium: mean {mean} / 95 % {p95} / max {max} mm · enclosed cavity {recall} % · non-cavity {leak} %', sTolNote: 'Tolerances are educational values derived from the model resolution (1 mm) and the image properties, not universal clinical criteria.', sWarn: 'Note', sOk: 'Evaluation: no problem found (educational criteria)', sInc: 'other tissue included: {t}',
  lockNote: 'While measuring, the plane, cardiac phase and model are locked (an unfinished measurement is cancelled if they change).', pairNote: 'Causes of the 2D/3D difference: docs/PHASE5_1_SIMPSON.md', fsWhy: 'Why FS is not valid', ivsLvpw: 'Septum / posterior wall check' });
const rtext = (r, lng) => fmtReason(r, lng);
const KINDS = { caliper: { key: 'tCal' }, LVIDd: { key: 'tLVIDd', role: 'ED', axis: 'lv', tissue: 'cavity' }, LVIDs: { key: 'tLVIDs', role: 'ES', axis: 'lv', tissue: 'cavity' }, IVSd: { key: 'tIVSd', role: 'ED', axis: 'lv', tissue: 'wall' }, LVPWd: { key: 'tLVPWd', role: 'ED', axis: 'lv', tissue: 'wall' }, IVC: { key: 'tIVC', axis: 'ivc', tissue: 'ivc' } };
const SLOTS = [['A4C', 'ED', 'sA4Ced'], ['A4C', 'ES', 'sA4Ces'], ['A2C', 'ED', 'sA2Ced'], ['A2C', 'ES', 'sA2Ces']];
const copyPose = (p) => ({ p: [...p.p], d: [...p.d], e1: [...p.e1], n: [...p.n] });
const sameSig = (a, b) => a && b && [0, 1, 2].every((i) => Math.abs(a.p[i] - b.p[i]) < 0.05 && Math.abs(a.d[i] - b.d[i]) < 1e-3 && Math.abs(a.e1[i] - b.e1[i]) < 1e-3);
const dotv = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], subv = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], unitv = (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };

export function initPhase5(env) {
  const { S, $, lang, curPose, markDirty } = env; const tr = (k) => TX[lang()][k] ?? k;
  const P = { tool: 'free', ecgOn: true, beatNo: 0, mAng: 0, items: [], pending: null, sel: -1, drag: null, slot: 0, traces: {}, trace: [], showRef: false, ref: null, msg: '', nBeats: 3 };
  const st = P;
  // ---------------------------------------------------------------- model facts (lazy)
  const facts = { lv: null, events: null, axisCache: new Map(), refCache: new Map(), ivcAxis: null };
  const ensureFacts = () => { if (!facts.lv) { facts.lv = lvVolumeCurve(S.app.vol); facts.events = valveEvents(S.structs); } return facts; };
  const mitralAt = (idx) => { const phi = idx / S.app.vol.nphase; const R = S.structs.ringsAt(phi).mitral; return R; };
  const lvRef = (idx) => {                                              // 3-D reference with the same definition as the 2-D trace (apical side of the mitral annulus plane)
    if (facts.refCache.has(idx)) return facts.refCache.get(idx); const vol = S.app.vol, R = mitralAt(idx); let n = 0, cx = 0, cy = 0, cz = 0; const off = idx * vol.stride, h = vol.h;
    for (let k = 0; k < vol.nz; k++) for (let j = 0; j < vol.ny; j++) { const row = off + (k * vol.ny + j) * vol.nx; for (let i = 0; i < vol.nx; i++) if (vol.data[row + i] === 1 || vol.data[row + i] === 11) { n++; cx += vol.ox + i * h; cy += vol.oy + j * h; cz += vol.oz + k * h; } }
    let nn = unitv(R.n); if (n && dotv(subv([cx / n, cy / n, cz / n], R.c), nn) < 0) nn = [-nn[0], -nn[1], -nn[2]];
    const r = lvReference(vol, idx, { c: R.c, n: nn }); r.mitral = { c: R.c, n: nn }; r.axis = r.apex ? unitv(subv(r.apex, R.c)) : null; facts.refCache.set(idx, r); return r;
  };
  const ivcAxis = () => {
    if (facts.ivcAxis || !S.thorax) return facts.ivcAxis; const th = S.thorax, pts = []; for (let i = 0; i < th.data.length; i += 1) if (th.data[i] === 29) { const x = i % th.nx, y = ((i / th.nx) | 0) % th.ny, z = (i / (th.nx * th.ny)) | 0; pts.push([x, y, z]); }
    if (pts.length < 50) return null; const m = [0, 0, 0]; for (const p of pts) for (let a = 0; a < 3; a++) m[a] += p[a] / pts.length; const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const p of pts) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += (p[a] - m[a]) * (p[b] - m[b]); let v = [0.3, 0.3, 1];
    for (let it = 0; it < 40; it++) { const w = [0, 1, 2].map((a) => C[a][0] * v[0] + C[a][1] * v[1] + C[a][2] * v[2]); v = unitv(w); } return (facts.ivcAxis = v);
  };

  // ---------------------------------------------------------------- DOM
  const stackEcho = $('stackEcho'), viewPair = $('viewPair'), card = viewPair.parentElement;
  viewPair.insertAdjacentHTML('beforebegin', '<div class="row" id="p5Modes" style="margin:0 0 6px"></div>');
  viewPair.insertAdjacentHTML('afterend', `<div id="mmWrap" hidden style="margin-top:6px"><div class="stack" style="width:560px"><canvas id="cMM" width="560" height="190"></canvas><canvas id="oMM" class="ov" width="560" height="190"></canvas></div><div class="hint" id="mmHint" style="margin-top:2px"></div></div>
    <div id="ecgWrap" style="margin-top:6px"><div class="stack" style="width:560px"><canvas id="cEcg" width="560" height="112"></canvas></div><div class="row" style="margin:3px 0"><label><input type="checkbox" id="chkEcg" checked> <span id="lblEcg"></span></label><span class="hint" id="ecgNote"></span></div></div>`);
  card.insertAdjacentHTML('beforeend', '<div id="ecgWarn" class="hint" style="color:#ffcc66"></div><div id="p5Edu" class="hint" style="margin-top:4px"></div>');
  const panel = document.createElement('div'); panel.className = 'card'; panel.id = 'p5Panel'; panel.style.marginTop = '10px'; panel.hidden = true; card.parentElement.insertBefore(panel, card.nextSibling);
  const eC = $('cEcg'), eX = eC.getContext('2d'), mC = $('cMM'), mX = mC.getContext('2d'), mO = $('oMM'), mOX = mO.getContext('2d');
  const mm = new MMode(S.app.vol, S.engine.spk); let mmDirty = true, mmLast = '';
  // Phase 5.1-10: the M-mode has its OWN Structures instance (leaflet / chordae shapes are driven by update(phi), which mutates the instance); the B-mode / 3-D view never see the M-mode's phases.
  let mmStructs = null; const getMmStructs = () => (mmStructs ||= new Structures(S.app.manifest));

  // ---------------------------------------------------------------- tool selection
  const TOOLS = ['free', 'measure', 'mmode', 'simpson'];
  function buildModes() {
    const el = $('p5Modes'); el.innerHTML = `<label style="color:var(--dim);min-width:5.5em">${tr('tools')}</label>` + TOOLS.map((k) => `<button data-tool="${k}" class="${st.tool === k ? 'on' : ''}">${tr(k)}</button>`).join('');
    el.querySelectorAll('button').forEach((b) => { b.onclick = () => setTool(b.dataset.tool); });
    $('lblEcg').textContent = tr('ecgOn'); $('ecgNote').textContent = tr('ecgNote'); $('p5Edu').textContent = tr('edu'); $('mmHint').textContent = tr('mHint');
  }
  function setTool(k) {
    if (!TOOLS.includes(k)) return; st.tool = k; st.pending = null; st.drag = null; st.trace = []; $('mmWrap').hidden = k !== 'mmode'; panel.hidden = !(k === 'measure' || k === 'simpson'); st.msg = '';
    if (k === 'mmode') { mmDirty = true; } buildModes(); buildPanel(); markDirty();
  }

  // ---------------------------------------------------------------- measurement helpers
  const curMap = () => new SectorMap(S.geom, S.conv);
  const phaseIdxNow = () => phaseIndex(S.clock.phase, S.app.vol.nphase);
  function pause(reason) { if (S.clock.playing) { S.clock.playing = false; st.msg = tr('pauseNote'); } }
  function checkPoint(pt) { const c = classifyPoint(curMap(), S.lastScan, pt); return c === 'ok' ? null : (c === 'outside_sector' ? tr('outSector') : tr('unkPath')); }

  /** model frame of the left ventricle at a phase: long axis, annulus, centroids (LV incl. papillary muscles, RV), label lookup */
  const ventCache = new Map();
  function ventFrame(idx) {
    if (ventCache.has(idx)) return ventCache.get(idx); const vol = S.app.vol, r = lvRef(idx), lv = centroidOf(vol, idx, isCavity), rv = centroidOf(vol, idx, (l) => l === 2);
    const F = r.axis && lv && rv ? { axis: r.axis, mitralC: r.mitral.c, mitralN: r.mitral.n, length: r.lengthMm, lvC: lv.c, rvC: rv.c, lab3: (x, y, z) => vol.labelAt(idx, x, y, z) } : null; ventCache.set(idx, F); return F;
  }

  /** all validity logic of one dimension item; returns {valueMm, valid, reasons[], ...details}.  `scan` = the delivered scan of the SAME image (frozen state). */
  const IVC_MIN_MM2 = 150;   // mm^2 of IVC lumen cut by the plane (a 20 mm IVC cut along its length is ~ 20 x 30 = 600 mm^2)
  const ivcPlaneArea = (it) => { if (!S.thorax || !S.useThorax) return 0; const map = new SectorMap(it.g, it.view), g = it.g, step = 1.5, xm = g.depth * Math.sin(g.halfDeg * Math.PI / 180); let A = 0; for (let y = g.minR; y <= g.depth; y += step) for (let x = -xm; x <= xm; x += step) { if (!map.inSector(x, y)) continue; const q = map.to3D(it.pose, x, y); if (S.thorax.labelAt(q[0], q[1], q[2]) === 29) A += step * step; } return A; };
  function evaluate(it, scan) {
    const out = { valueMm: dist2(it.pts[0], it.pts[1]), valid: true, reasons: [] }, K = KINDS[it.kind], map = new SectorMap(it.g, it.view), pose = it.pose, a3 = map.to3D(pose, it.pts[0].x, it.pts[0].y), b3 = map.to3D(pose, it.pts[1].x, it.pts[1].y);
    out.a3 = a3; out.b3 = b3;
    // (review 7) the WHOLE segment must be observable: inside the sector, not in an unknown-path region, not in a strong shadow
    const pv = pathValidity(map, scan === undefined ? S.lastScan : scan, it.pts, { what: 'line' }); out.path = pv.counts; if (!pv.ok) { out.valid = false; out.reasons.push(...pv.reasons); }
    if (!K || it.kind === 'caliper') return out;
    ensureFacts(); const vol = S.app.vol;
    if (K.role) { const r = checkPhaseRole(facts.lv.ml, it.phaseIdx, K.role); if (!r.ok) { out.valid = false; out.reasons.push(r.reason); } }
    let axis = null, F = null;
    if (K.axis === 'lv') {
      F = ventFrame(it.phaseIdx); axis = F && F.axis;
      if (axis && F.length) { const mid = [(a3[0] + b3[0]) / 2, (a3[1] + b3[1]) / 2, (a3[2] + b3[2]) / 2], s = dotv(subv(mid, F.mitralC), axis) / F.length; out.level = s; const lo = K.tissue === 'wall' ? 0 : 0.05, hi = K.tissue === 'wall' ? 1 : 0.75; if (K.tissue !== 'wall' && (s < lo || s > hi)) { out.valid = false; out.reasons.push(reason('lvLevel', { pct: Math.round(s * 100) }, `measurement level ${(s * 100).toFixed(0)} % of the LV length from the mitral annulus (expected 5-75 %: basal to mid cavity)`)); } }
    } else if (K.axis === 'ivc') { axis = ivcAxis(); const ia = ivcPlaneArea(it); out.ivcAreaMm2 = ia; if (!(ia >= IVC_MIN_MM2)) { out.valid = false; out.reasons.push(reason('ivcView', { mm2: Math.round(ia) }, `the IVC lumen is (almost) not in this scan plane (${Math.round(ia)} mm² of IVC in the plane; needs >= ${IVC_MIN_MM2}): judged from the anatomy in the plane, not from the view name`)); } if (!axis) { out.valid = false; out.reasons.push(reason('ivcNoAxis', {}, 'the anatomical long axis of the IVC cannot be defined')); } }
    if (axis) { const v = dimensionValidity(pose, axis, a3, b3, { tolDeg: it.kind === 'IVC' ? 25 : 20 }); if (!v.valid) { out.valid = false; out.reasons.push(...v.reasons); } out.kind = v.kind; out.angleToAxisDeg = v.angleToAxisDeg; const pk = planeKind(pose, axis, 20); out.planeKind = pk.kind; out.angleToPlaneDeg = pk.angleToPlaneDeg; }
    else { out.valid = false; out.reasons.push(reason('noAxis', {}, 'organ axis not available')); }
    // (review 2) wall thickness: septum vs posterior wall, papillary muscle, level and direction
    if (K.tissue === 'wall') {
      if (F) { const c = classifyWall(F, a3, b3); out.wall = { kind: c.kind, rvHit: c.rvHit, cosRho: c.cosRho, level: c.level, radialDeg: c.radialDeg, papillary: c.papillary, wallFrac: c.wallFrac }; out.level = c.level; const rs = wallReasons(c, it.kind === 'IVSd' ? 'septum' : 'posterior'); if (rs.length) { out.valid = false; out.reasons.push(...rs); } }
      return out;
    }
    // cavity / IVC: end points on the borders of the model
    const m = unitv(subv(b3, a3)), L = Math.hypot(...subv(b3, a3)), lab = (p) => K.tissue === 'ivc' ? (S.thorax ? S.thorax.labelAt(p[0], p[1], p[2]) : 255) : vol.labelAt(it.phaseIdx, p[0], p[1], p[2]);
    const isIn = K.tissue === 'cavity' ? isCavity : (l) => l === 29;
    let nin = 0, n = 0; for (let s = 0; s <= 24; s++) { const p = [a3[0] + m[0] * L * s / 24, a3[1] + m[1] * L * s / 24, a3[2] + m[2] * L * s / 24]; n++; if (isIn(lab(p))) nin++; }
    const bA = [a3[0] - m[0] * 3, a3[1] - m[1] * 3, a3[2] - m[2] * 3], bB = [b3[0] + m[0] * 3, b3[1] + m[1] * 3, b3[2] + m[2] * 3];
    if (nin / n < 0.8) { out.valid = false; out.reasons.push(reason('lineTissue', { pct: Math.round(100 * nin / n), tissue: K.tissue === 'cavity' ? 'LV cavity' : 'IVC lumen' }, `only ${(100 * nin / n).toFixed(0)} % of the line lies in the expected ${K.tissue === 'cavity' ? 'LV cavity' : 'IVC lumen'}`)); }
    if (isIn(lab(bA)) || isIn(lab(bB))) { out.valid = false; out.reasons.push(reason('endBorder', {}, 'an end point is not on the outer border (the line continues into the same tissue 3 mm beyond)')); }
    return out;
  }
  function addItem(kind, a, b) {
    const pose = copyPose(curPose()), it = { id: Date.now() + Math.random(), kind, pts: [a, b], phaseIdx: phaseIdxNow(), pose, g: { ...S.geom }, view: { x0: S.conv.x0, y0: S.conv.y0, scale: S.conv.scale }, viewKey: S.viewKey, model: modelKey() };
    it.res = evaluate(it); st.items.push(it); st.sel = st.items.length - 1; return it;
  }
  const modelKey = () => ({ thorax: !!S.useThorax, tx: S.useThorax ? S.thorax : null, view: S.viewKey });
  const sameModel = (a, b) => a && b && a.thorax === b.thorax && a.tx === b.tx;
  const isCurrent = (it) => it.phaseIdx === phaseIdxNow() && sameSig(it.pose, curPose()) && (!it.model || sameModel(it.model, modelKey()));
  function fsInfo() {
    // (review 3) FS needs a CORRESPONDING pair: same plane, same level along the LV long axis, same direction, ED and ES.  The newest valid-looking pair that corresponds is used; otherwise the newest pair is explained.
    const ds = st.items.filter((i) => i.kind === 'LVIDd').reverse(), ss = st.items.filter((i) => i.kind === 'LVIDs').reverse(); if (!ds.length || !ss.length) return { text: tr('fsNeed'), valid: false, reasons: [reason('fsNeed', {}, 'needs both LVIDd (end-diastole) and LVIDs (end-systole)')] };
    const pack = (it) => ({ pose: it.pose, a3: it.res.a3, b3: it.res.b3, level: it.res.level, planeKind: it.res.planeKind, angleToPlaneDeg: it.res.angleToPlaneDeg, res: it.res, phaseIdx: it.phaseIdx });
    const axisAt = (d, s2) => { const A = ventFrame(d.phaseIdx), B = ventFrame(s2.phaseIdx); return A && B ? { d: A.axis, s: B.axis } : null; };
    const corr = (d, s2) => { const c = fsCorrespondence(pack(d), pack(s2), axisAt); if (d.model && s2.model && !sameModel(d.model, s2.model)) { c.ok = false; c.reasons.push(reason('fsModel', {}, 'LVIDd and LVIDs were measured on different thorax models (CT thorax on/off)')); } return c; };
    let best = null; for (const d of ds) for (const s2 of ss) { const c = corr(d, s2); if (c.ok) { best = { d, s: s2, c }; break; } if (!best) best = { d, s: s2, c, first: true }; } if (best && !best.c.ok) { /* keep the newest pair for the explanation */ }
    const d = best.d, s2 = best.s, fs = fractionalShortening(d.res.valueMm, s2.res.valueMm), valid = best.c.ok && Number.isFinite(fs);
    const reasons = [...best.c.reasons]; if (!Number.isFinite(fs)) reasons.push(reason('fsOrder', {}, 'LVIDs is larger than LVIDd: ED and ES may have been swapped'));
    return { fs, valid, text: Number.isFinite(fs) ? `${fs.toFixed(1)} %` : 'NaN', reasons, corr: best.c };
  }

  // ---------------------------------------------------------------- Simpson
  const slotKey = (i) => SLOTS[i][0] + '_' + SLOTS[i][1];
  const LABN = { 0: 'outside', 2: 'RV cavity', 3: 'LA', 4: 'RA', 5: 'LV myocardium', 6: 'wall', 7: 'aorta', 8: 'PA' };
  /** model cut of the scan plane of a snapshot: label of a sector point (heart labels only) */
  const planeLab = (snap) => { const map = new SectorMap(snap.g, snap.view), vol = S.app.vol, pose = snap.pose, idx = snap.phaseIdx; return { map, lab: (x, y) => { const p = map.to3D(pose, x, y); return vol.labelAt(idx, p[0], p[1], p[2]); } }; };
  /** what the plane contains (areas in mm^2): the four chambers / LV+LA only -> anatomical A4C / A2C identification independent of the standard-view button used */
  function planeContent(snap) {
    const { map, lab } = planeLab(snap), g = snap.g, A = { lv: 0, rv: 0, la: 0, ra: 0 }, step = 1.5, xm = g.depth * Math.sin(g.halfDeg * Math.PI / 180);
    for (let y = g.minR; y <= g.depth; y += step) for (let x = -xm; x <= xm; x += step) { if (!map.inSector(x, y)) continue; const l = lab(x, y); if (l === 1 || l === 11) A.lv += step * step; else if (l === 2) A.rv += step * step; else if (l === 3) A.la += step * step; else if (l === 4) A.ra += step * step; }
    return A;
  }
  const SLOT_MIN = { chamber: 250, rightMax: 80, laMin2c: 120 };   // mm^2 of the model cut: every chamber of the A4C >= 250; the A2C has LV >= 250, LA >= 120 and (almost) no right heart
  function buildEnv(pts, snap) {
    const { map, lab } = planeLab(snap), idx = snap.phaseIdx, F = ventFrame(idx), pose = snap.pose, g = snap.g; if (!F) return null;
    const R = mitralAt(idx), ringPts = R.ring.map((q) => ({ x: dotv(subv(q, pose.p), pose.e1), y: dotv(subv(q, pose.p), pose.d), dn: Math.abs(dotv(subv(q, pose.p), pose.n)) })).filter((q) => q.dn < 4 && map.inSector(q.x, q.y));
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const xm = g.depth * Math.sin(g.halfDeg * Math.PI / 180), bbox = { x0: -xm, x1: xm, y0: Math.max(0, g.minR || 0), y1: g.depth };   // the WHOLE sector: the model's LV cavity in this plane is the reference, independent of where the user drew (recall denominator must not depend on the trace)
    const apical = (x, y) => { const p = map.to3D(pose, x, y); return dotv(subv(p, F.mitralC), F.mitralN) > 0; };
    const mc = { x: dotv(subv(F.mitralC, pose.p), pose.e1), y: dotv(subv(F.mitralC, pose.p), pose.d) }, pk = planeKind(pose, F.axis, 25);
    return { isCav: (x, y) => { const l = lab(x, y); return l === 1 || l === 11; }, apical, planeDist: (x, y) => { const p = map.to3D(pose, x, y); return dotv(subv(p, F.mitralC), F.mitralN); }, bbox, ringPts, mid: ringPts.length >= 2 ? { x: ringPts.reduce((a, q) => a + q.x, 0) / ringPts.length, y: ringPts.reduce((a, q) => a + q.y, 0) / ringPts.length } : mc, len3dMm: F.length, axisAngleDeg: pk.angleToPlaneDeg, labelAt: (x, y) => lab(x, y), pk };
  }
  /** full evaluation of one trace (review 4, 5, 7): returns { errors[], warns[], metrics, runs } ; nothing is corrected */
  function evalTrace(pts, snap, slot) {
    const map = new SectorMap(snap.g, snap.view), scan = snap.scan === undefined ? S.lastScan : snap.scan, errors = [], warns = []; ensureFacts();
    const seen = new Set(), add = (r, arr = errors) => { const k = (r.code || '') + '|' + String(r); if (!seen.has(k)) { seen.add(k); arr.push(r); } };
    for (const r of traceProblems(pts, map, scan)) add(r);
    for (const r of pathValidity(map, scan, pts, { what: 'trace' }).reasons) add(r);
    if (pts.length >= 6) { const ro = regionObservable(map, scan, pts); for (const r of ro.reasons) add(r); for (const r of ro.warns) add(r, warns); }
    const rr = checkPhaseRole(facts.lv.ml, snap.phaseIdx, SLOTS[slot][1]); if (!rr.ok) add(rr.reason);
    let metrics = null, runs = [], content = null;
    const env = buildEnv(pts, snap);
    if (env) {
      // anatomy of the plane, not the name of the standard-view button (review 5)
      content = planeContent(snap); snap.content = content; const kind = SLOTS[slot][0], C = content;
      if (kind === 'A4C' && !(C.lv >= SLOT_MIN.chamber && C.rv >= SLOT_MIN.chamber && C.la >= SLOT_MIN.chamber && C.ra >= SLOT_MIN.chamber)) add(reason('slot4c', { lv: Math.round(C.lv), rv: Math.round(C.rv), la: Math.round(C.la), ra: Math.round(C.ra) }, `an A4C needs all four chambers in the plane (model cut: LV ${C.lv.toFixed(0)}, RV ${C.rv.toFixed(0)}, LA ${C.la.toFixed(0)}, RA ${C.ra.toFixed(0)} mm²)`));
      if (kind === 'A2C' && !(C.lv >= SLOT_MIN.chamber && C.la >= SLOT_MIN.laMin2c && C.rv < SLOT_MIN.rightMax && C.ra < SLOT_MIN.rightMax)) add(reason('slot2c', { lv: Math.round(C.lv), rv: Math.round(C.rv), la: Math.round(C.la), ra: Math.round(C.ra) }, `an A2C needs LV and LA only (model cut: LV ${C.lv.toFixed(0)}, LA ${C.la.toFixed(0)}; right heart RV ${C.rv.toFixed(0)}, RA ${C.ra.toFixed(0)} mm² must be ~0)`));
      if (pts.length >= 6) { const ev = endocardialEval(pts, env); metrics = ev.metrics; runs = ev.runs; for (const r of ev.errors) add(r); for (const r of ev.warns) add(r, warns); }
      else if (env.axisAngleDeg > 20) add(reason('slotAxis', { deg: Math.round(env.axisAngleDeg), tol: 20 }, `the LV long axis makes ${env.axisAngleDeg.toFixed(0)}° with the scan plane (tolerance 20°)`));
    }
    return { errors, warns, metrics, runs, content };
  }
  function finishTrace() {
    if (st.trace.length < 2) return; const L = st.lock; if (!L || stateChange(L)) { abortPending(stateChange(L) || 'probe'); return; } const i = st.slot;
    const snap = { pose: copyPose(L.pose), phaseIdx: L.idx, g: { ...S.geom }, view: { x0: S.conv.x0, y0: S.conv.y0, scale: S.conv.scale }, viewKey: S.viewKey, kind: 'manual', model: modelKey() };
    snap.pts = st.trace.map((p) => ({ ...p })); const ev = evalTrace(snap.pts, snap, i); snap.problems = ev.errors; snap.warns = ev.warns; snap.metrics = ev.metrics; snap.runs = ev.runs; st.traces[slotKey(i)] = snap; st.trace = []; st.lock = null; buildPanel(); markDirty();
  }
  function simpsonResult() {
    const g = (k) => st.traces[k]; const a = g('A4C_ED'), b = g('A2C_ED'), c = g('A4C_ES'), d = g('A2C_ES'); if (!(a && b && c && d)) return null;
    const ed = simpsonBiplane(a.pts, b.pts), es = simpsonBiplane(c.pts, d.pts), pairErr = [], pairWarn = [];
    const nph = S.app.vol.nphase, dph = (p, q) => { const x = Math.abs(p - q) % nph; return Math.min(x, nph - x); };
    const nang = (p, q) => Math.acos(Math.min(1, Math.abs(dotv(p.pose.n, q.pose.n)))) * 180 / Math.PI;
    for (const [p, q, nm] of [[a, c, 'A4C'], [b, d, 'A2C']]) { const ang = nang(p, q); if (ang > 10) pairErr.push(reason('slotPair', { a: nm + ' ED', b: nm + ' ES', deg: Math.round(ang), tol: 10 }, `${nm} ED and ES planes differ by ${ang.toFixed(0)}° (the same plane must be used at ED and ES; tolerance 10°)`)); }
    if (dph(a.phaseIdx, b.phaseIdx) > 1) pairErr.push(reason('slotPhase', { a: 'A4C ED Φ' + (a.phaseIdx + 1), b: 'A2C ED Φ' + (b.phaseIdx + 1), tol: 1 }, `the A4C and A2C end-diastolic frames are not the same cardiac phase (Φ${a.phaseIdx + 1} vs Φ${b.phaseIdx + 1})`));
    if (dph(c.phaseIdx, d.phaseIdx) > 1) pairErr.push(reason('slotPhase', { a: 'A4C ES Φ' + (c.phaseIdx + 1), b: 'A2C ES Φ' + (d.phaseIdx + 1), tol: 1 }, `the A4C and A2C end-systolic frames are not the same cardiac phase (Φ${c.phaseIdx + 1} vs Φ${d.phaseIdx + 1})`));
    for (const [e, nm] of [[ed, 'ED'], [es, 'ES']]) if (e.ok) { if (e.lenMismatchPct > 20) pairErr.push(reason('slotLen', { pct: Math.round(e.lenMismatchPct), tol: 20 }, `A4C and A2C long-axis lengths differ by ${e.lenMismatchPct.toFixed(0)} % at ${nm} (tolerance 20 %)`)); else if (e.lenMismatchPct > 10) pairWarn.push(reason('slotLenWarn', { pct: Math.round(e.lenMismatchPct) }, `A4C and A2C long-axis lengths differ by ${e.lenMismatchPct.toFixed(0)} % at ${nm} (> 10 %)`)); }
    // same scan-plane POSITION at ED and ES (parallel shift), same inter-plane angle at ED and ES, and one thorax model for all four traces
    for (const [p, q, nm] of [[a, c, 'A4C'], [b, d, 'A2C']]) { const off = Math.abs(dotv(p.pose.n, subv(q.pose.p, p.pose.p))); if (off > FSTOL.planeOffsetMm) pairErr.push(reason('slotPos', { a: nm + ' ED', b: nm + ' ES', mm: +off.toFixed(1), tol: FSTOL.planeOffsetMm }, `${nm} ED and ES scan planes are ${off.toFixed(1)} mm apart (parallel shift; tolerance ${FSTOL.planeOffsetMm} mm)`)); }
    const angAt = (p, q) => Math.acos(Math.min(1, Math.abs(dotv(p.pose.n, q.pose.n)))) * 180 / Math.PI, angEd = angAt(a, b), angEs = angAt(c, d);
    if (Math.abs(angEd - angEs) > 10) pairErr.push(reason('slotAngle2', { ed: Math.round(angEd), es: Math.round(angEs), tol: 10 }, `the A4C-A2C plane angle differs between ED (${angEd.toFixed(0)}°) and ES (${angEs.toFixed(0)}°) (tolerance 10°)`));
    for (const [ang, nm] of [[angEs, 'ES']]) if (ang < 35 || ang > 90.01) pairErr.push(reason('slotAngle', { deg: Math.round(ang) }, `A4C and A2C planes differ by ${ang.toFixed(0)}° at ${nm} (expected 35-90°)`));
    if ([b, c, d].some((t) => t.model && a.model && !sameModel(a.model, t.model))) pairErr.push(reason('slotModel', {}, 'the four traces were taken on different thorax models (CT thorax on/off)'));
    const bad = [a, b, c, d].some((t) => t.problems.length) || pairErr.length > 0;
    const res = { ed, es, valid: !bad && ed.ok && es.ok, edv: ed.ok ? ed.volumeMl : NaN, esv: es.ok ? es.volumeMl : NaN, pairErrors: pairErr, pairWarns: pairWarn };
    res.ef = ejectionFraction(res.edv, res.esv); if (!Number.isFinite(res.ef)) res.valid = false;
    const rEd = lvRef(a.phaseIdx), rEs = lvRef(c.phaseIdx); res.ref = { edv: rEd.volumeMl, esv: rEs.volumeMl, ef: ejectionFraction(rEd.volumeMl, rEs.volumeMl), edLen: rEd.lengthMm, esLen: rEs.lengthMm };
    const planes = a.pose && b.pose ? Math.acos(Math.min(1, Math.abs(dotv(a.pose.n, b.pose.n)))) * 180 / Math.PI : null; res.interPlaneDeg = planes; if (planes !== null && (planes < 35 || planes > 90.01)) { res.valid = false; res.planeWarn = reason('slotAngle', { deg: Math.round(planes) }, `A4C and A2C planes differ by ${planes.toFixed(0)}° (expected 35-90°)`); }
    res.sources = [a, b, c, d].map((t) => t.kind); return res;
  }
  /** automatic reference contour (ground-truth label 1 of the 3-D model cut by the current plane), used only as a reference / teaching aid.
   *  Slices perpendicular to the long axis (mitral annulus midpoint -> farthest cavity point) are scanned for the cavity chord, so the contour is monotone and never self-crossing. */
  function referenceTrace(src = 'render') {   // src 'render': the displayed (rendered) labels;  src 'model': the 3-D model cut directly by the scan plane (ideal contour)
    const pose = curPose(), scan = S.lastScan; if (!pose || !scan) return null; const g = S.geom, map = curMap(), idx = phaseIdxNow(), ref = lvRef(idx); if (!ref.centroid) return null;
    const PL = src === 'model' ? planeLab({ g, view: { x0: S.conv.x0, y0: S.conv.y0, scale: S.conv.scale }, pose, phaseIdx: idx }) : null, lab = src === 'model' ? (x, y) => (map.inSector(x, y) ? PL.lab(x, y) : 255) : (x, y) => { const q = map.sampleIndex(x, y); return q ? scan.lab[q.k] : 255; }, cav = (x, y) => { const l = lab(x, y); return l === 1 || l === 11; };
    const R = mitralAt(idx), ring = R.ring.map((q) => ({ x: dotv(subv(q, pose.p), pose.e1), y: dotv(subv(q, pose.p), pose.d), d: Math.abs(dotv(subv(q, pose.p), pose.n)) })).filter((q) => q.d < 4 && map.inSector(q.x, q.y)); if (ring.length < 2) return null;
    let A1 = ring[0], A2 = ring[1], best = 0; for (const p of ring) for (const q of ring) { const dd = dist2(p, q); if (dd > best) { best = dd; A1 = p; A2 = q; } }
    const M = { x: (A1.x + A2.x) / 2, y: (A1.y + A2.y) / 2 };
    let apex = null, bd = 0; { const xm = g.depth * Math.sin(g.halfDeg * Math.PI / 180); for (let y = g.minR; y <= g.depth; y += 1.5) for (let x = -xm; x <= xm; x += 1.5) if (cav(x, y)) { const dd = dist2({ x, y }, M); if (dd > bd) { bd = dd; apex = { x, y }; } } }
    if (!apex || bd < 30) return null; const u = { x: (apex.x - M.x) / bd, y: (apex.y - M.y) / bd }, w = { x: -u.y, y: u.x }, L = [], Rr = [];
    for (let s = 2; s <= bd + 1; s += 1.5) {
      let cx = M.x + u.x * s, cy = M.y + u.y * s, off = 0; if (!cav(cx, cy)) { let f = false; for (let t = 1; t <= 14 && !f; t++) for (const sg of [1, -1]) if (cav(cx + w.x * t * sg, cy + w.y * t * sg)) { off = t * sg; f = true; break; } if (!f) { if (s > 0.5 * bd) break; continue; } }
      const bx = cx + w.x * off, by = cy + w.y * off; let a = 0, b = 0; while (a < 60 && cav(bx - w.x * (a + 0.5), by - w.y * (a + 0.5))) a += 0.5; while (b < 60 && cav(bx + w.x * (b + 0.5), by + w.y * (b + 0.5))) b += 0.5;
      L.push({ x: bx - w.x * a, y: by - w.y * a }); Rr.push({ x: bx + w.x * b, y: by + w.y * b }); }
    if (L.length < 8) return null;
    // the annulus line of the trace = the first full-width chord near the mitral ring (within ~12 mm); chords before it belong to the valve / outflow region
    const wd = L.map((p, k) => dist2(p, Rr[k])), med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1]; let k0 = 0; for (; k0 < Math.min(8, wd.length - 6); k0++) if (wd[k0] >= 0.75 * med(wd.slice(k0, k0 + 7))) break;
    let left = L.slice(k0), right = Rr.slice(k0); const tip = { x: M.x + u.x * (bd + 0.5), y: M.y + u.y * (bd + 0.5) };
    const build = () => [...left, tip, ...right.slice().reverse()].map((p) => ({ x: p.x, y: p.y })); let poly = build();
    for (let k = 0; k < 8 && selfIntersects(poly) && left.length > 8; k++) { left = left.slice(0, -1); right = right.slice(0, -1); poly = build(); }   // jagged label edges near the apex can make the two sides cross
    return poly;
  }

  // ---------------------------------------------------------------- pointer
  // ---------------------------------------------------------------- state lock (review 6): the image a measurement was started on is frozen
  const lockNow = () => { const pose = curPose(); return pose ? { pose: copyPose(pose), idx: phaseIdxNow(), model: modelKey() } : null; };
  function stateChange(L) {
    if (S.stopped || !curPose()) return 'stopped'; if (S.clock.playing) return 'phase'; const pose = curPose(); if (!sameSig(L.pose, pose)) return 'probe'; if (L.idx !== phaseIdxNow()) return 'phase'; if (!sameModel(L.model, modelKey()) || L.model.view !== S.viewKey) return 'model';
    for (const p of [...(st.pending ? st.pending.pts : []), ...st.trace]) if (classifyPoint(curMap(), S.lastScan, p) !== 'ok') return 'range';   // zoom / depth changes are fine unless a point leaves the observable image
    return null;
  }
  function abortPending(why) { st.pending = null; st.trace = []; st.drag = null; st.lock = null; st.msg = tr('abort_' + why); buildPanel(); markDirty(); }
  function guard() { if ((st.pending || st.trace.length) && st.lock) { const ch = stateChange(st.lock); if (ch) { abortPending(ch); return true; } } return false; }
  const toMm = (e) => { const c = $('cEcho'), r = c.getBoundingClientRect(), px = (e.clientX - r.left) * c.width / r.width, py = (e.clientY - r.top) * c.height / r.height; return { px, py, ...curMap().toMm(px, py) }; };
  function onDown(e) {
    if (e.altKey || e.button !== 0 || st.tool === 'free' || !curPose() || !S.conv) return; const q = toMm(e);
    if (st.tool === 'mmode') { st.dragM = true; setMAngle(q); e.preventDefault(); return; }
    if (S.stopped) { st.msg = tr('stopped'); buildPanel(); return; } if (S.clock.playing) pause(); S.dirty = true; if (!st.pending && !st.trace.length) st.lock = null; else if (guard()) return;
    if (st.tool === 'measure') {
      const hit = findEndpoint(q); if (hit && !st.pending) { st.drag = hit; st.sel = hit.i; e.preventDefault(); return; }
      if (!st.pendingKind) { st.msg = tr('clickTwo'); buildPanel(); return; }
      const why = checkPoint(q); if (why) { st.msg = tr('rejected') + why; buildPanel(); return; }
      if (!st.pending) { st.pending = { kind: st.pendingKind, pts: [{ x: q.x, y: q.y }] }; st.lock = lockNow(); st.msg = tr('placing'); } else { addItem(st.pending.kind, st.pending.pts[0], { x: q.x, y: q.y }); st.pending = null; st.lock = null; st.msg = ''; }
      buildPanel(); markDirty(); e.preventDefault();
    } else if (st.tool === 'simpson') {
      const why = checkPoint(q); if (why) { st.msg = tr('rejected') + why; buildPanel(); return; } if (!st.trace.length) st.lock = lockNow(); st.trace.push({ x: q.x, y: q.y }); st.msg = ''; buildPanel(); markDirty(); e.preventDefault();
    }
  }
  function onMove(e) {
    if (st.dragM) { setMAngle(toMm(e)); return; } if (!st.drag || !curPose()) return; const q = toMm(e), it = st.items[st.drag.i]; if (!it || !isCurrent(it)) return;
    if (checkPoint(q)) return; it.pts[st.drag.k] = { x: q.x, y: q.y }; it.res = evaluate(it); buildPanel(); markDirty();
  }
  function onUp() { st.drag = null; st.dragM = false; }
  function findEndpoint(q) { const map = curMap(); for (let i = st.items.length - 1; i >= 0; i--) { const it = st.items[i]; if (!isCurrent(it)) continue; for (let k = 0; k < 2; k++) { const p = map.toPx(it.pts[k].x, it.pts[k].y); if (Math.hypot(p.px - q.px, p.py - q.py) < 9) return { i, k }; } } return null; }
  function setMAngle(q) { const lim = S.geom.halfDeg - 0.5; let a = Math.atan2(q.x, q.y) * 180 / Math.PI; if (!Number.isFinite(a)) return; st.mAng = Math.max(-lim, Math.min(lim, a)); mmDirty = true; markDirty(); }
  stackEcho.addEventListener('pointerdown', onDown); window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp);
  window.addEventListener('keydown', (e) => { if ((e.key === 'Delete' || e.key === 'Backspace') && st.tool === 'measure' && st.sel >= 0 && !/INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || '')) { st.items.splice(st.sel, 1); st.sel = -1; buildPanel(); markDirty(); e.preventDefault(); } });
  $('chkEcg').onchange = (e) => { st.ecgOn = e.target.checked; $('ecgWrap').querySelector('.stack').style.display = st.ecgOn ? '' : 'none'; };

  // ---------------------------------------------------------------- panel
  const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : 'NaN');
  function buildPanel() {
    if (st.tool === 'measure') {
      const kinds = Object.keys(KINDS); let h = `<h2>${tr('measure')}</h2><div class="chips">${kinds.map((k) => `<button data-kind="${k}" class="${st.pendingKind === k ? 'on' : ''}">${tr(KINDS[k].key)}</button>`).join('')}<button id="p5DelAll">${tr('delAll')}</button></div>
        <div class="row"><button id="p5Ed">${tr('edBtn')}</button><button id="p5Es">${tr('esBtn')}</button><span class="hint">${tr('ivcNote')}</span></div><div class="hint" id="p5Msg">${st.msg || tr('clickTwo')}</div><h2 style="margin-top:8px">${tr('res')}</h2>`;
      if (!st.items.length) h += `<div class="hint">${tr('none')}</div>`;
      h += st.items.map((it, i) => `<div class="row" data-i="${i}" style="margin:2px 0;${i === st.sel ? 'background:#1c2a3a;' : ''}"><b>${tr(KINDS[it.kind].key)}</b> <span class="val" style="min-width:5em">${fmt(it.res.valueMm)} mm</span> <span style="color:${it.res.valid ? '#7fdc9a' : '#ffb04d'}">${it.res.valid ? '✓ ' + tr('valid') : '⚠ ' + tr('invalid')}</span> <span class="hint">${it.pts.length === 2 ? `Φ${it.phaseIdx + 1}` : ''}${isCurrent(it) ? '' : ' · ' + tr('stale')}</span> <button data-del="${i}">${tr('del')}</button>${it.res.reasons.length ? `<div class="hint" style="width:100%;color:#ffb04d">${it.res.reasons.map((r) => '• ' + rtext(r, lang())).join('<br>')}</div>` : ''}</div>`).join('');
      const f = fsInfo(); h += `<div class="row" style="margin-top:6px"><b>${tr('fs')}</b> <span class="val" style="min-width:6em;${f.valid ? '' : 'text-decoration:line-through;opacity:.6'}">${f.valid || f.fs === undefined ? f.text : f.text}</span>${f.fs !== undefined ? `<span style="color:${f.valid ? '#7fdc9a' : '#ffb04d'}">${f.valid ? '✓' : '⚠ ' + tr('invalid')}</span>` : ''}</div>${f.valid || !f.reasons || !f.reasons.length || f.reasons[0].code === 'fsNeed' ? '' : `<div class="hint" style="color:#ffb04d">${tr('fsWhy')}:<br>${f.reasons.map((r) => '• ' + rtext(r, lang())).join('<br>')}</div>`}`;
      panel.innerHTML = h;
      panel.querySelectorAll('[data-kind]').forEach((b) => { b.onclick = () => { st.pendingKind = st.pendingKind === b.dataset.kind ? null : b.dataset.kind; st.pending = null; st.msg = ''; buildPanel(); }; });
      panel.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => { st.items.splice(+b.dataset.del, 1); st.sel = -1; buildPanel(); markDirty(); }; });
      $('p5DelAll').onclick = () => { st.items = []; st.sel = -1; st.pending = null; buildPanel(); markDirty(); };
      $('p5Ed').onclick = () => goRole('ED'); $('p5Es').onclick = () => goRole('ES');
    } else if (st.tool === 'simpson') {
      ensureFacts(); const res = simpsonResult(); let h = `<h2>${tr('simpson')}</h2><div class="hint">${tr('sHelp')}</div><div class="row"><button id="p5Ed">${tr('edBtn')}</button><button id="p5Es">${tr('esBtn')}</button></div>
        <div class="row"><label>${tr('sSlot')}</label>${SLOTS.map((s, i) => `<button data-slot="${i}" class="${st.slot === i ? 'on' : ''}">${tr(s[2])} <span class="hint">${st.traces[slotKey(i)] ? '✓ ' + tr('sDone') + (st.traces[slotKey(i)].problems.length ? ' ⚠' : '') : tr('sEmpty')}</span></button>`).join('')}</div>
        <div class="row"><span class="hint">${st.trace.length} ${tr('sPts')}</span><button id="p5Fin">${tr('sFinish')}</button><button id="p5Clr">${tr('sClear')}</button><button id="p5UseRef">${tr('sUseRef')}</button><button id="p5UseIdeal">${tr('sIdeal')}</button><label><input type="checkbox" id="p5ShowRef" ${st.showRef ? 'checked' : ''}> ${tr('sRef')}</label></div> <div class="hint" id="p5Msg">${st.msg}</div><div class="hint">${tr('autoNote')}</div>`;
      h += `<div class="hint">${tr('lockNote')}</div>`;
      for (let i = 0; i < 4; i++) { const t = st.traces[slotKey(i)]; if (!t) continue; const m = t.metrics;
        h += `<div class="hint" style="margin-top:4px"><b>${tr(SLOTS[i][2])}</b> [${tr(t.kind)}] ${t.problems.length ? '' : '<span style="color:#7fdc9a">' + tr('sOk') + '</span>'}</div>`;
        if (m && Number.isFinite(m.meanMm)) h += `<div class="hint">${tr('sMetrics').replace('{mean}', m.meanMm.toFixed(1)).replace('{p95}', m.p95Mm.toFixed(1)).replace('{max}', m.maxMm.toFixed(1)).replace('{recall}', (100 * m.recall).toFixed(0)).replace('{leak}', (100 * m.leak).toFixed(0))}</div>`;
        if (m && m.included && m.includedN) h += `<div class="hint">${tr('sInc').replace('{t}', Object.entries(m.included).sort((a, b) => b[1] - a[1]).map(([l, n]) => `${LABN[l] || 'label ' + l} ${(100 * n / m.includedN).toFixed(0)}%`).join(', '))}</div>`;
        if (t.problems.length) h += `<div class="hint" style="color:#ffb04d">${t.problems.map((r) => '• ' + rtext(r, lang())).join('<br>')}</div>`;
        if (t.warns && t.warns.length) h += `<div class="hint" style="color:#e0c060">${tr('sWarn')}: ${t.warns.map((r) => rtext(r, lang())).join(' ')}</div>`; }
      if (Object.keys(st.traces).length) h += `<div class="hint">${tr('sTolNote')}</div>`;
      h += `<h2 style="margin-top:8px">${tr('sResult')}</h2>`;
      if (!res) h += `<div class="hint">${tr('sNeed')}</div>`; else {
        const pct = (a, b) => (Number.isFinite(a) && b ? `${(100 * (a - b) / b).toFixed(0)} %` : '–');
        h += `<table style="border-collapse:collapse;font-size:12px"><tr><th></th><th style="padding:2px 8px">2D (${res.sources.includes('auto') ? tr('auto') : tr('manual')})</th><th style="padding:2px 8px">${tr('ref3d')}</th><th style="padding:2px 8px">${tr('diff')}</th></tr>
          <tr><td>${tr('edv')}</td><td>${fmt(res.edv)} ${tr('mL')}</td><td>${fmt(res.ref.edv)} ${tr('mL')}</td><td>${pct(res.edv, res.ref.edv)}</td></tr><tr><td>${tr('esv')}</td><td>${fmt(res.esv)} ${tr('mL')}</td><td>${fmt(res.ref.esv)} ${tr('mL')}</td><td>${pct(res.esv, res.ref.esv)}</td></tr>
          <tr><td>${tr('ef')}</td><td><b>${fmt(res.ef)} %</b> <span style="color:${res.valid ? '#7fdc9a' : '#ffb04d'}">${res.valid ? '✓' : '⚠ ' + tr('invalid')}</span></td><td>${fmt(res.ref.ef)} %</td><td>${Number.isFinite(res.ef) ? (res.ef - res.ref.ef).toFixed(1) + ' pt' : '–'}</td></tr></table>
          <div class="hint">${tr('sLen')}: ED A4C ${fmt(res.ed.lenA, 0)} / A2C ${fmt(res.ed.lenB, 0)} mm · ${tr('sLen3d')}: ${fmt(res.ref.edLen, 0)} mm (${tr('sShort')} ${Number.isFinite(res.ed.lenA) && res.ref.edLen ? (100 * (1 - Math.max(res.ed.lenA, res.ed.lenB) / res.ref.edLen)).toFixed(0) : '–'} %) · ${tr('sMism')} ${fmt(res.ed.lenMismatchPct, 0)} %${res.interPlaneDeg !== null ? ` · A4C/A2C ${fmt(res.interPlaneDeg, 0)}°` : ''}</div>
          ${res.planeWarn ? `<div class="hint" style="color:#ffb04d">• ${rtext(res.planeWarn, lang())}</div>` : ''}${res.pairErrors.length ? `<div class="hint" style="color:#ffb04d">${res.pairErrors.map((r) => '• ' + rtext(r, lang())).join('<br>')}</div>` : ''}${res.pairWarns.length ? `<div class="hint" style="color:#e0c060">${res.pairWarns.map((r) => rtext(r, lang())).join(' ')}</div>` : ''}<div class="hint">${tr('sFore')}</div><div class="hint">${tr('sNoForce')}</div>`; }
      panel.innerHTML = h;
      panel.querySelectorAll('[data-slot]').forEach((b) => { b.onclick = () => { st.slot = +b.dataset.slot; st.trace = []; buildPanel(); markDirty(); }; });
      $('p5Fin').onclick = finishTrace; $('p5Clr').onclick = () => { delete st.traces[slotKey(st.slot)]; st.trace = []; buildPanel(); markDirty(); };
      const insertRef = (src) => { const rt = referenceTrace(src); if (!rt) { st.msg = tr('stopped'); buildPanel(); return; } if (S.stopped) { st.msg = tr('stopped'); buildPanel(); return; } if (S.clock.playing) pause(); const pose = curPose(), i = st.slot, snap = { pose: copyPose(pose), phaseIdx: phaseIdxNow(), g: { ...S.geom }, view: { x0: S.conv.x0, y0: S.conv.y0, scale: S.conv.scale }, viewKey: S.viewKey, kind: src === 'model' ? 'ideal' : 'auto', pts: rt, model: modelKey() }; const ev = evalTrace(rt, snap, i); snap.problems = ev.errors; snap.warns = ev.warns; snap.metrics = ev.metrics; snap.runs = ev.runs; st.traces[slotKey(i)] = snap; st.trace = []; st.lock = null; buildPanel(); markDirty(); };
      $('p5UseRef').onclick = () => insertRef('render'); $('p5UseIdeal').onclick = () => insertRef('model');
      $('p5ShowRef').onchange = (e) => { st.showRef = e.target.checked; markDirty(); };
      $('p5Ed').onclick = () => goRole('ED'); $('p5Es').onclick = () => goRole('ES');
    }
  }
  function goRole(role) {   // educational helpers: ED = R wave (cycle start), ES = end of the T wave (aortic closure + 20 ms) -- the standard ECG-based definitions, NOT read from the 3-D model
    ensureFacts(); S.clock.playing = false; if (role === 'ED') S.clock.setPhase(0); else { const rr = S.clock.rr, T = ecgTimes(rr, S.clock.inv(facts.events.aortic_close), S.clock.mode); S.clock.setPhase(S.clock.fwd(Math.min(rr * 0.95, T.tEnd))); } markDirty(); buildPanel();
  }

  // ---------------------------------------------------------------- per-frame drawing
  function frame(scan, pose, idx) {
    guard(); const ov = $('oEcho'), ctx = ov.getContext('2d'); if (!scan || !pose || !S.conv) return; const map = curMap();
    const dot = (x, y, col) => { const p = map.toPx(x, y); ctx.fillStyle = col; ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p.px, p.py, 4, 0, 7); ctx.fill(); ctx.stroke(); return p; };
    ctx.font = '12px system-ui'; ctx.lineWidth = 1.5;
    if (st.tool === 'mmode') {
      const a = st.mAng * Math.PI / 180, g = S.geom, p0 = map.toPx(g.minR * Math.sin(a), g.minR * Math.cos(a)), p1 = map.toPx(g.depth * Math.sin(a), g.depth * Math.cos(a)); ctx.setLineDash([6, 5]); ctx.strokeStyle = '#ffd24d'; ctx.beginPath(); ctx.moveTo(p0.px, p0.py); ctx.lineTo(p1.px, p1.py); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#ffd24d'; ctx.fillText(`${tr('mline')} ${st.mAng.toFixed(1)}°`, p1.px + 4, Math.min(ov.height - 6, p1.py));
    }
    if (st.tool === 'measure') {
      for (const [i, it] of st.items.entries()) { if (!isCurrent(it)) continue; const a = map.toPx(it.pts[0].x, it.pts[0].y), b = map.toPx(it.pts[1].x, it.pts[1].y), col = it.res.valid ? '#7fdc9a' : '#ffb04d'; ctx.strokeStyle = col; ctx.lineWidth = i === st.sel ? 2.4 : 1.5; ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(b.px, b.py); ctx.stroke();
        dot(it.pts[0].x, it.pts[0].y, col); dot(it.pts[1].x, it.pts[1].y, col); const t = `${it.kind === 'caliper' ? '' : it.kind + ' '}${it.res.valueMm.toFixed(1)} mm${it.res.valid ? '' : ' ⚠'}`, w = ctx.measureText(t).width + 8; ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect((a.px + b.px) / 2 + 4, (a.py + b.py) / 2 - 8, w, 16); ctx.fillStyle = col; ctx.fillText(t, (a.px + b.px) / 2 + 8, (a.py + b.py) / 2 + 4); }
      if (st.pending) { const p = dot(st.pending.pts[0].x, st.pending.pts[0].y, '#4dd2ff'); }
    }
    if (st.tool === 'simpson') {
      if (st.showRef) { const rt = referenceTrace(); if (rt) { ctx.strokeStyle = 'rgba(255,90,200,.9)'; ctx.setLineDash([4, 3]); ctx.beginPath(); rt.forEach((p, k) => { const q = map.toPx(p.x, p.y); if (k) ctx.lineTo(q.px, q.py); else ctx.moveTo(q.px, q.py); }); ctx.closePath(); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = '#ff5ac8'; ctx.fillText(tr('auto'), 10, 18); } }
      const tr0 = st.traces[slotKey(st.slot)]; const draw = (pts, col, closed) => { if (!pts.length) return; ctx.strokeStyle = col; ctx.lineWidth = 1.8; ctx.beginPath(); pts.forEach((p, k) => { const q = map.toPx(p.x, p.y); if (k) ctx.lineTo(q.px, q.py); else ctx.moveTo(q.px, q.py); }); if (closed) ctx.closePath(); ctx.stroke(); pts.forEach((p) => dot(p.x, p.y, col)); };
      if (tr0 && tr0.phaseIdx === idx && sameSig(tr0.pose, pose)) { draw(tr0.pts, tr0.problems.length ? '#ffb04d' : '#7fdc9a', true); for (const r of tr0.runs || []) { ctx.strokeStyle = r.kind === 'outside' ? '#ff4d4d' : '#c04dff'; ctx.lineWidth = 4; ctx.beginPath(); r.pts.forEach((p, k) => { const q = map.toPx(p.x, p.y); if (k) ctx.lineTo(q.px, q.py); else ctx.moveTo(q.px, q.py); }); ctx.stroke(); ctx.lineWidth = 1.5; } const d = diskWidths(tr0.pts); if (d.ok) { ctx.strokeStyle = 'rgba(77,210,255,.8)'; ctx.setLineDash([2, 3]); const a = map.toPx(d.M.x, d.M.y), b = map.toPx(d.apex.x, d.apex.y); ctx.beginPath(); ctx.moveTo(a.px, a.py); ctx.lineTo(b.px, b.py); ctx.stroke(); ctx.setLineDash([]); } }
      draw(st.trace, '#4dd2ff', false);
    }
    // keep panel text current when the phase / pose moves on (stale flags)
    const sig = st.items.map((it) => (it.phaseIdx === idx && sameSig(it.pose, pose) ? 1 : 0)).join('') + '|' + st.items.length; if (sig !== st._sig && (st.tool === 'measure')) { st._sig = sig; buildPanel(); }
  }

  function tick(prevPhase) {
    guard();
    if (S.clock.phase < prevPhase - 0.5) st.beatNo = (st.beatNo + 1) % st.nBeats;
    const rr = S.clock.rr, tau = S.clock.tau; ensureFacts();
    if (st.ecgOn) {
      const T = ecgTimes(rr, S.clock.inv(facts.events.aortic_close), S.clock.mode); { const ov = rr + T.pOn < T.tEnd, w = document.getElementById('ecgWarn'); if (w) { const tx = ov ? tr('ecgOverlap') : ''; if (w.textContent !== tx) w.textContent = tx; } } const e = facts.events, ev = [['mitral_close', 'MVC', '#ffcc66', true], ['aortic_open', 'AVO', '#66ccff'], ['aortic_close', 'AVC', '#66ccff'], ['mitral_open', 'MVO', '#ffcc66']].map(([k, l, c, wrap]) => { let t = S.clock.inv(e[k]); if (wrap && t > rr * 0.6) t -= rr; return { t, label: l, color: c }; });
      drawEcgStrip(eX, eC.width, eC.height, { T, rr, tau, beatNo: st.beatNo, nBeats: st.nBeats, events: ev, lang: lang(), playing: S.clock.playing, hr: S.clock.hr, modeNote: S.clock.mode === 'percent' ? '[R-R %]' : '[physio]' });
    }
    if (st.tool === 'mmode') {
      const pose = curPose(); if (pose && S.conv) {
        mm.ensure(pose, S.geom, st.mAng, S.clock, { thorax: S.useThorax ? S.thorax : null, speckle: S.speckle, bg: S.bg, structs: getMmStructs() }, 300);
        if (!mm.complete) { mm.step(10); mmDirty = true; }
        const sig = `${mm.done}|${S.gain}|${S.dr}`; if (mmDirty || sig !== mmLast) { drawMMode(mX, mC.width, mC.height, mm, { nBeats: st.nBeats, gainDb: -4 + S.gain, dr: S.dr, lang: lang() }); mmLast = sig; mmDirty = false; }
        drawMMCursor(mOX, mO.width, mO.height, rr, { nBeats: st.nBeats, beatNo: st.beatNo, tau, playing: S.clock.playing });
        if (!mm.complete) S.dirty = S.dirty || false;
      }
    }
  }
  function onViewChange() { const had = !!(st.pending || st.trace.length); st.items = []; st.pending = null; st.lock = null; if (had) st.msg = tr('abort_model'); st.sel = -1; st.mAng = 0; st.trace = []; mmDirty = true; if (!panel.hidden) buildPanel(); }
  function applyLang() { buildModes(); buildPanel(); }
  buildModes();
  const api = { state: st, mm, frame, tick, applyLang, setTool, onViewChange, evaluate, addItem, simpsonResult, referenceTrace, finishTrace, goRole, lvRef, facts: ensureFacts, buildPanel, map: curMap, TX, evalTrace, planeContent, ventFrame, stateChange, guard, abortPending, lockNow, fsInfo, rtext, planeLab, buildEnv };
  return api;
}
