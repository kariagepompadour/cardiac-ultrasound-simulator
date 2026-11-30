// Beam-axis schematic: where the probe is and which way its scan plane points, drawn in patient axes (R/L, S/I, A/P).
// Same idea as the "relative tilt and beam axis" diagram of the abdominal ultrasound simulator (same author): the diagram
// follows the live probe pose, so mouse, keys, sliders and the phone probe all move it.
// Schematic only: the probe is drawn at a fixed scale and is not the real transducer. Patient axes of this model:
//   +x = patient right (R), +y = anterior (A), +z = superior (S)   (the same labels as the 3-D anatomy view).

const TXT = {
  ja: { title: '🧭 ビーム軸（模式図）', marker: '●赤＝画面の左側', note: '現在の姿勢を患者の軸の中に描いた模式図です（実物の大きさではありません）。', R: 'R(右)', L: 'L(左)', S: 'S(頭)', I: 'I(尾)', A: 'A(前)', P: 'P(後)', rot: '回転', tilt: 'チルト', fan: 'ファン' },
  en: { title: '🧭 Beam axis (schematic)', marker: '●red = left side of the image', note: 'The current pose drawn in patient axes (schematic, not to scale).', R: 'R', L: 'L', S: 'S', I: 'I', A: 'A', P: 'P', rot: 'Rotate', tilt: 'Tilt', fan: 'Fan' },
};

export function initBeamSchema({ S, $, getLang }) {
  const tx = (k) => TXT[getLang()][k] ?? k;
  const host = $('colProbe');
  const card = document.createElement('div'); card.className = 'card'; card.id = 'beamCard';
  const h2 = document.createElement('h2');
  const cv = document.createElement('canvas'); cv.id = 'beamSchema'; cv.width = 290; cv.height = 190;
  cv.style.cssText = 'width:100%;max-width:380px;height:auto;display:block;margin:0 auto;background:#090c10;border:1px solid #21262d;border-radius:4px';
  const note = document.createElement('div'); note.className = 'hint'; note.style.marginTop = '4px';
  card.append(h2, cv, note);
  const firstCard = host.querySelector('.card'); if (firstCard) firstCard.after(card); else host.append(card);   // right under the probe sliders
  let last = null;

  function labels() { h2.textContent = tx('title'); note.textContent = tx('note'); }

  function draw(pose, depth, halfDeg) {
    last = [pose, depth, halfDeg];
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    if (!pose) return;
    const o = pose.p;
    // patient axes -> screen (oblique projection; patient right on the screen left, anterior toward the viewer, posterior up-right)
    const raw = (x, y, z) => { x -= o[0]; y -= o[1]; z -= o[2]; return { sx: -x + (-y) * 0.45, sy: -z + y * 0.30 }; };   // relative to the probe position, 1 px per mm
    const atRaw = (a, b, c) => raw(o[0] + a * pose.e1[0] + b * pose.n[0] + c * pose.d[0], o[1] + a * pose.e1[1] + b * pose.n[1] + c * pose.d[1], o[2] + a * pose.e1[2] + b * pose.n[2] + c * pose.d[2]);
    const hr = (halfDeg || 45) * Math.PI / 180, D = depth || 160;
    // fit: scale and centre so that the probe, the whole fan and the axis stubs stay inside the canvas
    const pts = [atRaw(0, 0, -60), atRaw(0, 0, D * 1.04), atRaw(-D * Math.sin(hr), 0, D * Math.cos(hr)), atRaw(D * Math.sin(hr), 0, D * Math.cos(hr)), raw(o[0] + 100, o[1], o[2]), raw(o[0] - 100, o[1], o[2]), raw(o[0], o[1], o[2] + 100), raw(o[0], o[1], o[2] - 100)];
    const x0 = Math.min(...pts.map((q) => q.sx)), x1 = Math.max(...pts.map((q) => q.sx)), y0 = Math.min(...pts.map((q) => q.sy)), y1 = Math.max(...pts.map((q) => q.sy));
    const k = Math.min(0.6, (W - 44) / Math.max(1, x1 - x0), (H - 52) / Math.max(1, y1 - y0));
    const ox = W / 2 - k * (x0 + x1) / 2, oy = 22 + (H - 40) / 2 - k * (y0 + y1) / 2;
    const pr = (x, y, z) => { const q = raw(x, y, z); return { sx: ox + k * q.sx, sy: oy + k * q.sy }; };
    const at = (a, b, c) => pr(o[0] + a * pose.e1[0] + b * pose.n[0] + c * pose.d[0], o[1] + a * pose.e1[1] + b * pose.n[1] + c * pose.d[1], o[2] + a * pose.e1[2] + b * pose.n[2] + c * pose.d[2]);

    // patient axes through the probe position
    const L = 100, ax = (dx, dy, dz) => pr(o[0] + dx, o[1] + dy, o[2] + dz), O = pr(o[0], o[1], o[2]);
    ctx.strokeStyle = '#484f58'; ctx.lineWidth = 1; ctx.setLineDash([2, 2]); ctx.beginPath();
    for (const [dx, dy, dz] of [[L, 0, 0], [0, L, 0], [0, 0, L]]) { const a = ax(dx, dy, dz), b = ax(-dx, -dy, -dz); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); }
    ctx.stroke(); ctx.setLineDash([]);
    ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
    const lab = (txt, p, col, dx = 0, dy = 0) => { ctx.fillStyle = col; ctx.fillText(txt, p.sx + dx, p.sy + dy); };
    lab(tx('R'), ax(L, 0, 0), '#8b949e', -10, 3); lab(tx('L'), ax(-L, 0, 0), '#8b949e', 10, 3);
    lab(tx('S'), ax(0, 0, L), '#58a6ff', 0, -4); lab(tx('I'), ax(0, 0, -L), '#58a6ff', 0, 11);
    lab(tx('A'), ax(0, L, 0), '#3fb950', -2, 11); lab(tx('P'), ax(0, -L, 0), '#3fb950', 8, -3);

    // scan sector: apex at the probe, fan of +-halfDeg in the (e1, d) plane, down to `depth`
    const edgeL = at(-D * Math.sin(hr), 0, D * Math.cos(hr)), edgeR = at(D * Math.sin(hr), 0, D * Math.cos(hr));
    const arc = []; for (let i = 0; i <= 14; i++) { const a = -hr + (2 * hr * i) / 14; arc.push(at(D * Math.sin(a), 0, D * Math.cos(a))); }
    ctx.fillStyle = 'rgba(56,189,248,.24)'; ctx.beginPath(); ctx.moveTo(O.sx, O.sy);
    for (const q of arc) ctx.lineTo(q.sx, q.sy); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#ff3b30'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(O.sx, O.sy); ctx.lineTo(edgeL.sx, edgeL.sy); ctx.stroke();
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(O.sx, O.sy); ctx.lineTo(edgeR.sx, edgeR.sy);
    for (const q of arc.slice().reverse()) ctx.lineTo(q.sx, q.sy); ctx.stroke();
    // beam axis (orange dashed) from the probe top to the middle of the far arc
    const top = at(0, 0, -56), far = at(0, 0, D * 1.02);
    ctx.strokeStyle = '#f0883e'; ctx.lineWidth = 1.4; ctx.setLineDash([3, 2]); ctx.beginPath(); ctx.moveTo(top.sx, top.sy); ctx.lineTo(far.sx, far.sy); ctx.stroke(); ctx.setLineDash([]);
    // probe body (schematic): footprint at the apex, widening a little toward the handle
    const fL = at(-10, 0, 0), fR = at(10, 0, 0), tR = at(8, 0, -56), tL = at(-8, 0, -56);
    ctx.fillStyle = 'rgba(63,185,80,.85)'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.beginPath();
    ctx.moveTo(fL.sx, fL.sy); ctx.lineTo(fR.sx, fR.sy); ctx.lineTo(tR.sx, tR.sy); ctx.lineTo(tL.sx, tL.sy); ctx.closePath(); ctx.fill(); ctx.stroke();
    const mk = at(-10, 0, -9); ctx.fillStyle = '#ff3b30'; ctx.beginPath(); ctx.arc(mk.sx, mk.sy, 4, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();

    ctx.font = 'bold 10px monospace'; ctx.textAlign = 'left'; ctx.fillStyle = '#ff7b72'; ctx.fillText(tx('marker'), 8, 14);
    const off = S.off || {}; ctx.fillStyle = '#58a6ff';
    ctx.fillText(`${tx('rot')}:${Math.round(off.rot || 0)}° ${tx('tilt')}:${Math.round(off.tilt || 0)}° ${tx('fan')}:${Math.round(off.fan || 0)}°`, 8, 27);
  }

  labels();
  return { draw, refresh() { labels(); if (last) draw(...last); } };
}
