// Motion guide for the phone probe: "phone" and "probe" drawn side by side, three motions, with the direction of each
// move and which way the PC slider goes. Used on the PC pairing dialog and on the phone page.
// The sign table below was checked numerically against relativeAngles() in phoneprobe.js (axis rotations of 20 deg):
//   top edge toward you  -> pitch +  -> tilt slider +        screen turned to your right -> yaw -  -> rotate slider -
//   screen turned left   -> yaw +    -> rotate slider +      clockwise (seen from you)    -> roll + -> fan slider +
// The picture is a design analogy (phone = probe: long edge = probe long axis, screen normal = scan-plane normal);
// it is NOT confirmed on a real phone yet.

const TXT = {
  ja: {
    title: 'スマホの動かし方（スマホ＝プローブに見立てます。上半分をタップした姿勢が基準です）',
    phone: 'スマホ', probe: 'プローブ',
    tilt: 'チルト', rot: '回転', fan: 'ファン',
    viewSide: '横から見た図（右が画面の向いている側）', viewTop: '真上から見た図（下が画面の向いている側）', viewFront: '正面から見た図',
    near: '画面側', far: '裏側', left: '左縁側を向く', right: '右縁側を向く', cw: '時計まわり', ccw: '反時計まわり', cwS: '時計', ccwS: '反時計',
    tiltTxt: ['スマホの上端を、画面の向いている側（', '画面側', '）へ倒す → チルトのスライダーが右（＋）へ。', '裏側', 'へ倒す → 左（－）へ。'],
    rotTxt: ['画面の向きを、スマホの', '左', 'の縁のほうへ振る → 回転のスライダーが右（＋）へ。', '右', 'の縁のほうへ振る → 左（－）へ。'],
    fanTxt: ['画面を見ている向きのまま、ハンドルのように', '時計まわり', 'に回す → ファンのスライダーが右（＋）へ。', '反時計まわり', 'に回す → 左（－）へ。'],
    note: 'スマホの画面の左下にも赤い点を出してあります。PC側の図の赤い点と同じ位置です。持ち方は自由です（上半分をタップした姿勢が0°）。左右・画面側は、スマホ自身の向きで決まります。この図は「スマホの長い辺＝プローブの軸、画面の向き＝走査面の向き」と見立てた設計です。実機のスマホでの動きは未確認です。画像の動く向きが直感と逆なら、PC画面の「反転」スイッチで入れ替えられます。',
  },
  en: {
    title: 'How to move the phone (the phone stands in for the probe)',
    phone: 'Phone', probe: 'Probe',
    tilt: 'Tilt', rot: 'Rotate', fan: 'Fan',
    viewSide: 'Side view (you are on the right)', viewTop: 'View from above (you are at the bottom)', viewFront: 'Front view',
    near: 'near', far: 'away', left: 'faces left', right: 'faces right', cw: 'clockwise', ccw: 'counter-cw', cwS: 'cw', ccwS: 'ccw',
    tiltTxt: ['Tip the top edge of the phone ', 'toward you', ' → the tilt slider goes right (+). Tip it ', 'away', ' → left (−).'],
    rotTxt: ['Hold the phone upright and turn the screen to the ', 'left', ' → the rotate slider goes right (+). Turn it to the ', 'right', ' → left (−).'],
    fanTxt: ['Keep the screen facing you and spin it like a steering wheel ', 'clockwise', ' → the fan slider goes right (+). ', 'counter-clockwise', ' → left (−).'],
    note: 'This picture is a design analogy (phone long edge = probe axis, screen direction = scan-plane direction). Not checked on a real phone yet. If the image moves the wrong way for you, use the "reverse" switches on the PC.',
  },
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ACC = 'var(--acc)', DIM = 'var(--dim)', WARN = 'var(--warn)', PANEL = 'var(--panel)';
let uid = 0;

function motionSvg(kind, L) {
  const id = `mgah${++uid}`;
  const defs = `<defs><marker id="${id}" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" fill="${WARN}"/></marker></defs>`;
  const text = (x, y, s, a = 'middle', c = DIM) => `<text x="${x}" y="${y}" fill="${c}" font-size="10" text-anchor="${a}">${esc(s)}</text>`;
  const arrowPath = (d) => `<path d="${d}" fill="none" stroke="${WARN}" stroke-width="2" marker-start="url(#${id})" marker-end="url(#${id})"/>`;
  // ghosts (dashed, faint) at the two extreme angles, then the neutral pose on top
  const pose = (draw, cx, cy, angs, main) => angs.map((a) => `<g opacity=".55" transform="rotate(${a} ${cx} ${cy})">${draw(cx, cy, true)}</g>`).join('') + `<g data-mg="${kind}-${cx === 85 ? 'phone' : 'probe'}" data-cx="${cx}" data-cy="${cy}" transform="rotate(${main} ${cx} ${cy})">${draw(cx, cy, false)}</g>`;
  const normalArrow = (cx, y0) => `<line x1="${cx}" y1="${y0}" x2="${cx}" y2="${y0 + 26}" stroke="${WARN}" stroke-width="2" marker-end="url(#${id})"/>`;
  let inner = '';
  const P = 85, Q = 275;   // x centres of the phone / probe halves
  if (kind === 'tilt') {
    const phone = (cx, cy) => `<rect x="${cx - 5}" y="${cy - 42}" width="10" height="84" rx="3" fill="${PANEL}" stroke="${DIM}" stroke-width="1.5"/><line x1="${cx + 5}" y1="${cy - 40}" x2="${cx + 5}" y2="${cy + 40}" stroke="${ACC}" stroke-width="3"/>`;
    const probe = (cx, cy) => `<rect x="${cx - 8}" y="${cy - 72}" width="16" height="56" rx="4" fill="${PANEL}" stroke="${DIM}" stroke-width="1.5"/><rect x="${cx - 14}" y="${cy - 16}" width="28" height="16" rx="3" fill="${PANEL}" stroke="${DIM}" stroke-width="1.5"/><line x1="${cx + 8}" y1="${cy - 70}" x2="${cx + 8}" y2="${cy - 18}" stroke="${ACC}" stroke-width="3"/><line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy + 34}" stroke="${ACC}" stroke-width="1.5" stroke-dasharray="4 3"/>`;
    inner = pose(phone, P, 80, [-18, 18], 0) + `<line x1="${Q - 55}" y1="112" x2="${Q + 55}" y2="112" stroke="${DIM}" stroke-width="1.5"/>` + pose(probe, Q, 112, [-18, 18], 0) +
      arrowPath(`M${P - 34},26 Q${P},6 ${P + 34},26`) + arrowPath(`M${Q - 34},26 Q${Q},6 ${Q + 34},26`) +
      text(P - 44, 36, `${L.far} −`, 'end') + text(P + 44, 36, `${L.near} ＋`, 'start') + text(Q - 44, 36, `${L.far} −`, 'end') + text(Q + 44, 36, `${L.near} ＋`, 'start') + text(180, 146, L.viewSide);
  } else if (kind === 'rot') {
    const phone = (cx, cy, ghost) => `<rect x="${cx - 36}" y="${cy - 5}" width="72" height="10" rx="3" fill="${PANEL}" stroke="${DIM}" stroke-width="1.5"/><line x1="${cx - 34}" y1="${cy + 5}" x2="${cx + 34}" y2="${cy + 5}" stroke="${ACC}" stroke-width="3"/>${normalArrow(cx, cy + 8)}`;
    const probe = (cx, cy, ghost) => `<ellipse cx="${cx}" cy="${cy}" rx="36" ry="12" fill="${PANEL}" stroke="${DIM}" stroke-width="1.5"/><line x1="${cx - 36}" y1="${cy}" x2="${cx + 36}" y2="${cy}" stroke="${ACC}" stroke-width="1.5" stroke-dasharray="4 3"/><path d="M${cx - 34},${cy + 4} A36,12 0 0 0 ${cx + 34},${cy + 4}" fill="none" stroke="${ACC}" stroke-width="3"/>${normalArrow(cx, cy + 14)}`;
    inner = pose(phone, P, 52, [-22, 22], 0) + pose(probe, Q, 52, [-22, 22], 0) +
      text(P - 42, 118, `${L.left} ＋`) + text(P + 42, 118, `${L.right} −`) + text(Q - 42, 118, `${L.left} ＋`) + text(Q + 42, 118, `${L.right} −`) + text(180, 146, L.viewTop);
  } else {
    const phone = (cx, cy) => `<rect x="${cx - 24}" y="${cy - 40}" width="48" height="80" rx="6" fill="${PANEL}" stroke="${DIM}" stroke-width="1.5"/><rect x="${cx - 19}" y="${cy - 32}" width="38" height="62" rx="2" fill="none" stroke="${ACC}" stroke-width="1.5"/><circle cx="${cx}" cy="${cy - 36}" r="1.8" fill="${DIM}"/>`;
    const probe = (cx, cy) => `<rect x="${cx - 8}" y="${cy - 66}" width="16" height="50" rx="4" fill="${PANEL}" stroke="${DIM}" stroke-width="1.5"/><rect x="${cx - 14}" y="${cy - 16}" width="28" height="16" rx="3" fill="${PANEL}" stroke="${DIM}" stroke-width="1.5"/><path d="M${cx},${cy} L${cx - 30},${cy + 38} A48,48 0 0 0 ${cx + 30},${cy + 38} Z" fill="rgba(77,210,255,.15)" stroke="${ACC}" stroke-width="1.5"/>`;
    inner = pose(phone, P, 78, [-18, 18], 0) + pose(probe, Q, 96, [-18, 18], 0) +
      arrowPath(`M${P - 40},24 Q${P},4 ${P + 40},24`) + arrowPath(`M${Q - 40},24 Q${Q},4 ${Q + 40},24`) +
      text(P - 46, 30, `${L.ccwS} −`, 'end') + text(P + 46, 30, `${L.cwS} ＋`, 'start') + text(Q - 46, 30, `${L.ccwS} −`, 'end') + text(Q + 46, 30, `${L.cwS} ＋`, 'start') + text(180, 146, L.viewFront);
  }
  const label = (x, s) => `<text x="${x}" y="12" fill="var(--txt)" font-size="11" font-weight="700">${esc(s)}</text>`;
  return `<svg viewBox="0 0 360 150" width="100%" style="max-width:380px;display:block;margin:0 auto" role="img" aria-label="${esc(L[kind])}">${defs}${label(14, L.phone)}${label(204, L.probe)}<text x="180" y="82" fill="${DIM}" font-size="18" text-anchor="middle">＝</text>${inner}</svg>`;
}

/** HTML of the whole guide (three cards). `lang` is 'ja' or 'en'. Colours come from CSS variables --acc --dim --warn --panel --txt. */
export function motionGuideHtml(lang) {
  const L = TXT[lang === 'en' ? 'en' : 'ja'];
  const sent = (a) => `${esc(a[0])}<b style="color:var(--warn)">${esc(a[1])}</b>${esc(a[2])}<b style="color:var(--warn)">${esc(a[3])}</b>${esc(a[4])}`;
  const card = (kind, arr) => `<div style="border:1px solid var(--line);border-radius:10px;padding:8px 10px;margin:8px 0"><div style="font-weight:700;margin-bottom:2px">${esc(L[kind])}</div>${motionSvg(kind, L)}<div style="font-size:13px;line-height:1.5;margin-top:4px">${sent(arr)}</div></div>`;
  return `<div style="font-size:13px"><div style="font-weight:700;margin:6px 0">${esc(L.title)}</div>${card('tilt', L.tiltTxt)}${card('rot', L.rotTxt)}${card('fan', L.fanTxt)}<div class="hint" style="font-size:11.5px;line-height:1.5;color:var(--dim)">${esc(L.note)}</div></div>`;
}

/** Live update: rotate the neutral-pose drawings. `a.phone` = real phone angles (deg), `a.probe` = what the PC probe does (slider values, deg).
 *  Each is { rot, tilt, fan }. Positive values rotate the drawing the same way as the "+" labels of the guide. */
export function setLiveAngles(a, root = document) {
  for (const g of root.querySelectorAll('[data-mg]')) {
    const [kind, who] = g.dataset.mg.split('-');
    const v = (a[who] || {})[kind] || 0, lim = kind === 'rot' ? 90 : 60;
    g.setAttribute('transform', `rotate(${Math.max(-lim, Math.min(lim, v))} ${g.dataset.cx} ${g.dataset.cy})`);
  }
  for (const t of root.querySelectorAll('[data-mgdeg]')) {
    const k = t.dataset.mgdeg, v = (a.probe || {})[k] || 0;
    t.textContent = `${t.dataset.label} ${v > 0 ? '+' : ''}${Math.round(v)}°`;
  }
}

/** Compact live panel: the three drawings in one row, each with its current angle. */
export function motionPanelHtml(lang) {
  const L = TXT[lang === 'en' ? 'en' : 'ja'];
  const one = (k) => `<div style="flex:1;min-width:0;text-align:center">${motionSvg(k, L).replace(/<text[^>]*font-size="10"[^>]*>[^<]*<\/text>/g, '')}<div data-mgdeg="${k}" data-label="${esc(L[k])}" style="font:12px ui-monospace,Menlo,monospace;color:var(--warn)">${esc(L[k])} 0°</div></div>`;
  return `<div style="display:flex;gap:6px">${one('tilt')}${one('rot')}${one('fan')}</div>`;
}
