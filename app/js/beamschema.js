// Beam-axis schematic, relative to the reference pose (same idea as the "relative tilt and beam axis" diagram of the
// abdominal ultrasound simulator, same author): the pose at the start of a view (the standard view, offsets = 0) is the 0 deg
// reference, drawn with the beam pointing DOWN. Rotate / tilt / fan / slide then move the fan away from that reference.
// It is NOT an absolute direction on the patient. The diagram follows the live pose, so mouse, keys, sliders and the phone
// probe all move it.
// Frame of the drawing = the reference pose:  X = lateral (image right), Y = elevation (out-of-plane, drawn receding up-right),
// Z = beam / depth (drawn downwards).
// Schematic only: the probe is drawn at a fixed scale and is not the real transducer.

const TXT = {
  ja: {
    title: '🧭 ビーム軸（基準姿勢からの相対・模式図）', marker: '赤い辺＝エコー画像の左側', dotLbl: '●赤い点＝スマホ画面の左下', front: 'スマホ正面', beamDown: 'ビーム', ref: '点線＝基準（0°）',
    note: 'スマホを立てて持ち、下の辺からビームが出るイメージです。標準断面の姿勢を0°（ビームは下向き）として、そこからのずれを描いた模式図です。患者に対する絶対的な向きではありません。実物の大きさでもありません。',
    stepsTitle: '📱 スマホで操作する手順（スマホ画面にも出ます）',
    steps: ['スマホを立てて、画面を見ながら持ちます。下の辺からビームが下へ出るつもりで構えます。', '上半分をタップします。そのときの向きが基準（0°）になります。', 'そのまま動かすと、PC側のビーム軸の図で、扇がついてくるので動作を確認してください。', 'もう一度上半分をタップすると、基準に戻るので、自分の当てるべきプローブの角度にスマホを持ち替えて、もう一度上半分をタップして操作を開始してください。'],
    lat: '横', dep: '深さ', ele: '仰角', rot: '回転', tilt: 'チルト', fan: 'ファン',
  },
  en: {
    title: '🧭 Beam axis (relative to the reference pose, schematic)', marker: 'red edge = left side of the echo image', dotLbl: '● red dot = bottom-left of the phone screen', front: 'phone front', beamDown: 'beam', ref: 'dotted = reference (0°)',
    note: 'The phone is held upright and the beam leaves its bottom edge. Drawn relative to the standard-view pose (0°, beam pointing down). Not an absolute direction on the patient, not to scale.',
    stepsTitle: '📱 How to operate with the phone (also shown on the phone)',
    steps: ['Hold the phone upright, facing you, as if the beam left its bottom edge.', 'Tap the top half. This pose becomes the reference (0°).', 'Move the phone: the fan in the beam-axis diagram follows, so check the motion.', 'Tap the top half again to return to the reference. Then re-hold the phone at the probe angle you want to use and tap the top half once more to start controlling.'],
    lat: 'lateral', dep: 'depth', ele: 'elevation', rot: 'Rotate', tilt: 'Tilt', fan: 'Fan',
  },
};

export function initBeamSchema({ S, $, getLang }) {
  const tx = (k) => TXT[getLang()][k] ?? k;
  const host = $('colProbe');
  const card = document.createElement('div'); card.className = 'card'; card.id = 'beamCard';
  const h2 = document.createElement('h2');
  const cv = document.createElement('canvas'); cv.id = 'beamSchema'; cv.width = 290; cv.height = 200;
  cv.style.cssText = 'width:100%;max-width:380px;height:auto;display:block;margin:2px auto 0;background:#090c10;border:1px solid #21262d;border-radius:4px';
  const angEl = document.createElement('div'); angEl.className = 'hint'; angEl.style.cssText = 'font:11px ui-monospace,Menlo,monospace;color:#58a6ff;margin-top:4px';
  const note = document.createElement('div'); note.className = 'hint'; note.style.marginTop = '4px';
  const stepsH = document.createElement('div'); stepsH.style.cssText = 'margin-top:8px;font-weight:700;font-size:12px';
  const stepsOl = document.createElement('ol'); stepsOl.style.cssText = 'margin:4px 0 0;padding-left:20px;font-size:12px;line-height:1.55;color:var(--txt)';
  card.append(h2, cv, angEl, note, stepsH, stepsOl);
  const firstCard = host.querySelector('.card'); if (firstCard) firstCard.after(card); else host.append(card);   // right under the probe sliders
  let last = null;
  const mirrors = [];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  function labels() {
    h2.textContent = tx('title'); note.textContent = tx('note'); stepsH.textContent = tx('stepsTitle');
    stepsOl.innerHTML = ''; for (const t of TXT[getLang()].steps) { const li = document.createElement('li'); li.textContent = t; li.style.marginBottom = '3px'; stepsOl.append(li); }
  }

  function draw(pose, depth, halfDeg) {
    last = [pose, depth, halfDeg];
    drawOn(cv, pose, depth, halfDeg);
    for (const m of mirrors) drawOn(m, pose, depth, halfDeg);
    const off = S.off || {};
    angEl.textContent = pose && S.base ? `${tx('rot')}:${Math.round(off.rot || 0)}°  ${tx('tilt')}:${Math.round(off.tilt || 0)}°  ${tx('fan')}:${Math.round(off.fan || 0)}°` : '';
  }

  function drawOn(cv, pose, depth, halfDeg) {
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    const B = S.base;
    if (!pose || !B) return;
    const hr = (halfDeg || 45) * Math.PI / 180, D = depth || 160;
    const PH = 130, PW = 64;   // the probe body is drawn as an upright phone (mm, schematic)
    const k = Math.min((W - 60) / (2 * D * Math.sin(hr) + 40), (H - 44) / (PH + D * 1.08));
    const cx = W / 2, cy = 30 + PH * k;
    // reference frame -> screen: X right, Z down, Y (elevation) receding up-right
    const scr = (X, Y, Z) => ({ sx: cx + (X + 0.45 * Y) * k, sy: cy + (Z - 0.30 * Y) * k });
    const dp = [pose.p[0] - B.p[0], pose.p[1] - B.p[1], pose.p[2] - B.p[2]];
    // a point given in the CURRENT probe frame (a: lateral, b: elevation, c: beam), expressed in the reference frame
    const at = (a, b, c) => {
      const w = [dp[0] + a * pose.e1[0] + b * pose.n[0] + c * pose.d[0], dp[1] + a * pose.e1[1] + b * pose.n[1] + c * pose.d[1], dp[2] + a * pose.e1[2] + b * pose.n[2] + c * pose.d[2]];
      return scr(dot(w, B.e1), dot(w, B.n), dot(w, B.d));
    };
    const ref = (a, b, c) => scr(a, b, c);

    // reference axes
    const O = ref(0, 0, 0);
    ctx.strokeStyle = '#484f58'; ctx.lineWidth = 1; ctx.setLineDash([2, 2]); ctx.beginPath();
    const a1 = ref(-80, 0, 0), a2 = ref(80, 0, 0), c2 = ref(0, 0, D * 1.08);
    ctx.moveTo(a1.sx, a1.sy); ctx.lineTo(a2.sx, a2.sy); ctx.moveTo(O.sx, O.sy); ctx.lineTo(c2.sx, c2.sy); ctx.stroke(); ctx.setLineDash([]);
    ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
    const lab = (t, p, col, dx = 0, dy = 0) => { ctx.fillStyle = col; ctx.fillText(t, p.sx + dx, p.sy + dy); };
    lab(tx('lat'), a2, '#8b949e', 16, 3); lab(tx('dep'), c2, '#3fb950', 0, 12);

    // reference fan (dotted outline)
    const rArc = []; for (let i = 0; i <= 14; i++) { const t = -hr + (2 * hr * i) / 14; rArc.push(ref(D * Math.sin(t), 0, D * Math.cos(t))); }
    ctx.strokeStyle = 'rgba(200,210,230,.55)'; ctx.lineWidth = 1.2; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(O.sx, O.sy);
    for (const q of rArc) ctx.lineTo(q.sx, q.sy); ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);

    // current scan sector
    const o2 = at(0, 0, 0);
    const edgeL = at(-D * Math.sin(hr), 0, D * Math.cos(hr)), edgeR = at(D * Math.sin(hr), 0, D * Math.cos(hr));
    const arc = []; for (let i = 0; i <= 14; i++) { const t = -hr + (2 * hr * i) / 14; arc.push(at(D * Math.sin(t), 0, D * Math.cos(t))); }
    ctx.fillStyle = 'rgba(56,189,248,.24)'; ctx.beginPath(); ctx.moveTo(o2.sx, o2.sy);
    for (const q of arc) ctx.lineTo(q.sx, q.sy); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#ff3b30'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(o2.sx, o2.sy); ctx.lineTo(edgeL.sx, edgeL.sy); ctx.stroke();
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(o2.sx, o2.sy); ctx.lineTo(edgeR.sx, edgeR.sy);
    for (const q of arc.slice().reverse()) ctx.lineTo(q.sx, q.sy); ctx.stroke();
    // beam axis (orange dashed) with an arrow head at the deep end
    const top = at(0, 0, -PH), far = at(0, 0, D * 1.02);
    ctx.strokeStyle = '#f0883e'; ctx.fillStyle = '#f0883e'; ctx.lineWidth = 1.6; ctx.setLineDash([3, 2]); ctx.beginPath(); ctx.moveTo(top.sx, top.sy); ctx.lineTo(far.sx, far.sy); ctx.stroke(); ctx.setLineDash([]);
    const ang = Math.atan2(far.sy - o2.sy, far.sx - o2.sx), ah = 7;
    ctx.beginPath(); ctx.moveTo(far.sx, far.sy); ctx.lineTo(far.sx - ah * Math.cos(ang - 0.4), far.sy - ah * Math.sin(ang - 0.4)); ctx.lineTo(far.sx - ah * Math.cos(ang + 0.4), far.sy - ah * Math.sin(ang + 0.4)); ctx.closePath(); ctx.fill();
    // probe body = the phone held upright, the beam leaves from its bottom edge (screen faces the viewer)
    const quad = (pts, fill, stroke, lw) => { ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q.sx, q.sy) : ctx.moveTo(q.sx, q.sy))); ctx.closePath(); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); } };
    quad([at(-PW / 2, 0, 0), at(PW / 2, 0, 0), at(PW / 2, 0, -PH), at(-PW / 2, 0, -PH)], 'rgba(40,46,58,.95)', '#ffffff', 1.5);
    quad([at(-PW / 2 + 5, 0, -6), at(PW / 2 - 5, 0, -6), at(PW / 2 - 5, 0, -PH + 14), at(-PW / 2 + 5, 0, -PH + 14)], 'rgba(77,210,255,.12)', '#4dd2ff', 1.2);
    const cam = at(0, 0, -PH + 7); ctx.fillStyle = '#8b949e'; ctx.beginPath(); ctx.arc(cam.sx, cam.sy, 2, 0, Math.PI * 2); ctx.fill();
    const mk = at(-PW / 2, 0, -9); ctx.fillStyle = '#ff3b30'; ctx.beginPath(); ctx.arc(mk.sx, mk.sy, 4, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();

    // inset: the phone seen from the front (screen toward you); the red dot is its bottom-left corner, the beam leaves the bottom edge
    { const iw = 32, ih = 58, ix = W - iw - 14, iy = H - ih - 34, r = 5;
      ctx.font = '9px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#c9d1d9'; ctx.fillText(tx('front'), ix + iw / 2, iy - 5);
      ctx.beginPath(); ctx.moveTo(ix + r, iy); ctx.arcTo(ix + iw, iy, ix + iw, iy + ih, r); ctx.arcTo(ix + iw, iy + ih, ix, iy + ih, r); ctx.arcTo(ix, iy + ih, ix, iy, r); ctx.arcTo(ix, iy, ix + iw, iy, r); ctx.closePath();
      ctx.fillStyle = 'rgba(40,46,58,.95)'; ctx.fill(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.3; ctx.stroke();
      ctx.strokeStyle = '#4dd2ff'; ctx.lineWidth = 1; ctx.strokeRect(ix + 4, iy + 8, iw - 8, ih - 14);
      ctx.fillStyle = '#8b949e'; ctx.beginPath(); ctx.arc(ix + iw / 2, iy + 4, 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff3b30'; ctx.beginPath(); ctx.arc(ix + 9, iy + ih - 9, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();
      ctx.strokeStyle = '#f0883e'; ctx.fillStyle = '#f0883e'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(ix + iw / 2, iy + ih + 2); ctx.lineTo(ix + iw / 2, iy + ih + 16); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ix + iw / 2, iy + ih + 21); ctx.lineTo(ix + iw / 2 - 4, iy + ih + 14); ctx.lineTo(ix + iw / 2 + 4, iy + ih + 14); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f0883e'; ctx.fillText(tx('beamDown'), ix + iw / 2, iy + ih + 31); }
    ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#ff7b72'; ctx.fillText(tx('dotLbl'), 8, 13); ctx.fillText(tx('marker'), 8, 26);
    ctx.fillStyle = 'rgba(200,210,230,.8)'; ctx.fillText(tx('ref'), 8, 39);
  }

  labels();
  return { draw, addMirror(c) { mirrors.push(c); if (last) drawOn(c, ...last); }, refresh() { labels(); if (last) draw(...last); } };
}
