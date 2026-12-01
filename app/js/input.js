// Input handling: keyboard, mouse / trackpad, touch (pointer events) and the on-screen controls guide.
// The wheel scaling and the inertia filter follow the abdominal ultrasound simulator (same author), tuned on a Mac trackpad.
// Touch behaviour has been checked only with emulated touch in a desktop browser, NOT on a real phone.

// ------------------------------------------------------------------ wheel tuning (same constants as the abdominal simulator)
const WHEEL_DEG_PER_PX = 0.15;     // degrees per pixel of wheel movement
const WHEEL_MAX_DEG = 3;           // upper limit per wheel event
const INERTIA_MIN_PEAK_PX = 120;   // a swipe faster than this (px per event) can be followed by inertia

// ------------------------------------------------------------------ guide text
const HELP = {
  ja: {
    btn: '操作', title: '操作ガイド（マウス・キーボード・タッチ）', close: '閉じる',
    cols: ['できること', 'マウス／トラックパッド', 'キーボード', 'タッチ（スマホ・タブレット）'],
    rows: [
      ['チルト（面を手前／奥へ傾ける）', 'Alt(Option)＋上下ドラッグ ／ Alt＋スクロール', '↑ ↓', '走査像を1本指で上下にドラッグ'],
      ['ファン（面内で扇を左右に振る）', 'Alt(Option)＋左右ドラッグ ／ Shift＋スクロール', '← →', '走査像を1本指で左右にドラッグ'],
      ['回転（ビーム軸まわり）', 'スライダー', 'Q / E', '2本指でひねる'],
      ['横・仰角方向へ移動', 'スライダー', 'Shift＋矢印', '2本指で同じ向きにドラッグ'],
      ['ビーム方向へ移動', 'スライダー', 'Shift＋[ ]', 'スライダー'],
      ['深さ', 'スライダー', '—', '2本指でピンチ（開く＝浅く）'],
      ['基準姿勢に戻す', '「基準姿勢に戻す」ボタン', 'R', '走査像をダブルタップ'],
      ['標準断面へ移動', '上部のボタン', '1〜9 ／ 0 ／ −', '上部のボタン'],
      ['拍動の停止／再開', '❚❚ ボタン', 'Space', '❚❚ ボタン'],
      ['位相のコマ送り（停止中）', '位相スライダー', ', ／ .', '位相スライダー'],
      ['3D解剖の視点', 'ドラッグ：回転 ／ ホイール：拡大縮小', '—', '1本指：回転 ／ 2本指ピンチ：拡大縮小'],
    ],
    schemaTitle: '走査面の動かし方（模式図）',
    sch: { rot: '回転', rotD: 'ビーム軸まわりに面を回す', tilt: 'チルト', tiltD: '面を手前／奥へ傾ける（面に垂直な方向）', fan: 'ファン', fanD: '面の中で扇を左右に振る', probe: 'プローブ', skin: '体表' },
    notes: [
      'Mac のトラックパッドは、スクロール量に応じて角度が変わります（1イベント最大3°。指を離したあとの慣性は無視します）。',
      'タッチ操作は、パソコン上のタッチ模擬でしか確認していません。実機の感触は未確認です。',
      'この画面は教育用の試作です。診断には使えません。心エコー専門医・循環器医による検証は受けていません。',
    ],
  },
  en: {
    btn: 'Controls', title: 'Controls (mouse, keyboard, touch)', close: 'Close',
    cols: ['Action', 'Mouse / trackpad', 'Keyboard', 'Touch (phone / tablet)'],
    rows: [
      ['Tilt (rock the plane front/back)', 'Alt(Option) + vertical drag / Alt + scroll', '↑ ↓', 'One-finger vertical drag on the scan image'],
      ['Fan (sweep the beam within the plane)', 'Alt(Option) + horizontal drag / Shift + scroll', '← →', 'One-finger horizontal drag on the scan image'],
      ['Rotate (about the beam axis)', 'Slider', 'Q / E', 'Two-finger twist'],
      ['Slide laterally / in elevation', 'Sliders', 'Shift + arrows', 'Two-finger drag'],
      ['Slide along the beam', 'Slider', 'Shift + [ ]', 'Slider'],
      ['Depth', 'Slider', '—', 'Two-finger pinch (spread = shallower)'],
      ['Reset to the standard pose', '"Reset pose" button', 'R', 'Double-tap the scan image'],
      ['Jump to a standard view', 'Buttons at the top', '1-9 / 0 / −', 'Buttons at the top'],
      ['Pause / resume the beat', '❚❚ button', 'Space', '❚❚ button'],
      ['Step the phase (while paused)', 'Phase slider', ', / .', 'Phase slider'],
      ['3D anatomy view', 'Drag: orbit / Wheel: zoom', '—', 'One finger: orbit / Two-finger pinch: zoom'],
    ],
    schemaTitle: 'How the scan plane moves (schematic)',
    sch: { rot: 'Rotate', rotD: 'Turn the plane about the beam axis', tilt: 'Tilt', tiltD: 'Rock the plane forward/back (out of the plane)', fan: 'Fan', fanD: 'Sweep the beam left/right within the plane', probe: 'Probe', skin: 'Skin' },
    notes: [
      'On a Mac trackpad the angle follows how far you scroll (max 3° per event; inertia after lifting the fingers is ignored).',
      'Touch controls have only been checked with emulated touch on a desktop browser, not on a real phone.',
      'This is an educational prototype, not for diagnosis. It has NOT been validated by echocardiographers or cardiologists.',
    ],
  },
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Three small schematic drawings (not anatomically exact): rotate / tilt / fan.
function schemaSvg(L) {
  const st = 'fill="none" stroke="var(--acc)" stroke-width="2"';
  const dim = 'fill="none" stroke="var(--dim)" stroke-width="1.5"';
  const sec = 'fill="rgba(77,210,255,.15)" stroke="var(--acc)" stroke-width="1.5"';
  const arrow = (id) => `<marker id="${id}" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" fill="var(--warn)"/></marker>`;
  const sub = (x, y, s) => `<text x="${x}" y="${y}" fill="var(--dim)" font-size="10" text-anchor="middle">${esc(s)}</text>`;
  const W = 190, H = 130;
  const wrap = (inner, a) => `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(a)}"><defs>${arrow('ah')}</defs>${inner}</svg>`;
  const cap = (t, d) => `<div style="text-align:center;margin-top:2px"><b>${esc(t)}</b><br><span class="hint">${esc(d)}</span></div>`;
  const box = (svg, t, d) => `<div style="width:200px">${svg}${cap(t, d)}</div>`;
  // rotate: view down the beam axis. Probe footprint (ellipse) with the scan-plane line; curved arrows around it
  const rot = wrap(`<ellipse cx="95" cy="62" rx="34" ry="20" ${dim}/><line x1="61" y1="62" x2="129" y2="62" ${st}/>` +
    `<path d="M150,40 A62,38 0 0 1 150,86" fill="none" stroke="var(--warn)" stroke-width="2" marker-end="url(#ah)"/>` +
    `<path d="M40,84 A62,38 0 0 1 40,38" fill="none" stroke="var(--warn)" stroke-width="2" marker-end="url(#ah)"/>`, L.rot);
  // tilt: side view. Skin line, probe above, scan plane seen edge-on as a line, rocking arrow
  const tilt = wrap(`<line x1="20" y1="40" x2="170" y2="40" ${dim}/><rect x="83" y="22" width="24" height="18" rx="3" fill="var(--panel)" stroke="var(--dim)" stroke-width="1.5"/>` +
    `<line x1="95" y1="40" x2="95" y2="100" ${st}/><line x1="95" y1="40" x2="65" y2="96" stroke="var(--acc)" stroke-width="1.5" stroke-dasharray="4 3"/><line x1="95" y1="40" x2="125" y2="96" stroke="var(--acc)" stroke-width="1.5" stroke-dasharray="4 3"/>` +
    `<path d="M58,104 Q95,122 132,104" fill="none" stroke="var(--warn)" stroke-width="2" marker-start="url(#ah)" marker-end="url(#ah)"/>` +
    sub(40, 34, L.skin) + sub(150, 18, L.probe), L.tilt);
  // fan: front view. Probe at the top, sector (in-plane) with its beam axis swinging left/right
  const fan = wrap(`<rect x="83" y="14" width="24" height="12" rx="3" fill="var(--panel)" stroke="var(--dim)" stroke-width="1.5"/>` +
    `<path d="M95,26 L48,96 A62,62 0 0 0 142,96 Z" ${sec}/><line x1="95" y1="26" x2="95" y2="100" stroke="var(--acc)" stroke-width="1.5" stroke-dasharray="4 3"/>` +
    `<path d="M60,112 Q95,124 130,112" fill="none" stroke="var(--warn)" stroke-width="2" marker-start="url(#ah)" marker-end="url(#ah)"/>`, L.fan);
  return `<div style="display:flex;gap:14px;flex-wrap:wrap;justify-content:center">${box(rot, L.rot, L.rotD)}${box(tilt, L.tilt, L.tiltD)}${box(fan, L.fan, L.fanD)}</div>`;
}

function helpHtml(lang) {
  const L = HELP[lang];
  const head = L.cols.map((c) => `<th style="text-align:left;padding:4px 8px;border-bottom:1px solid var(--line);color:var(--dim);font-weight:600">${esc(c)}</th>`).join('');
  const rows = L.rows.map((r) => `<tr>${r.map((c, i) => `<td style="padding:4px 8px;border-bottom:1px solid #262a36;${i === 0 ? 'font-weight:600;white-space:nowrap' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('');
  return `<h3 style="margin:0 0 8px">${esc(L.title)}</h3>` +
    `<div style="overflow:auto"><table style="border-collapse:collapse;font-size:12.5px"><tr>${head}</tr>${rows}</table></div>` +
    `<h3 style="margin:14px 0 6px;font-size:13px">${esc(L.schemaTitle)}</h3>${schemaSvg(L.sch)}` +
    `<ul class="hint" style="margin:10px 0 0;padding-left:18px">${L.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` +
    `<p><button id="helpClose">${esc(L.close)}</button></p>`;
}

// ------------------------------------------------------------------ main entry
export function initInput(ctx) {
  const { S, $, setOff, setView, stepPhase, setDepth, getLang } = ctx;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---- guide dialog
  const helpEl = $('help'), helpBox = $('helpBox');
  function renderHelp() { helpBox.innerHTML = helpHtml(getLang()); $('helpClose').onclick = closeHelp; }
  function openHelp() { renderHelp(); helpEl.style.display = 'flex'; }
  function closeHelp() { helpEl.style.display = 'none'; try { localStorage.setItem('cardiacHelpSeen', '1'); } catch (e) { /* storage may be unavailable */ } }
  helpEl.onclick = (e) => { if (e.target === helpEl) closeHelp(); };
  $('btnHelp').onclick = openHelp;
  try { if (!localStorage.getItem('cardiacHelpSeen')) openHelp(); } catch (e) { /* ignore */ }

  // ---- keyboard
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && helpEl.style.display === 'flex') { closeHelp(); return; }
    const tg = e.target;
    if (tg && ['INPUT', 'SELECT', 'TEXTAREA'].includes(tg.tagName) && tg.type !== 'range' && tg.type !== 'checkbox') return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;               // leave browser / OS shortcuts alone
    const k = e.key, arrow = k.startsWith('Arrow');
    if (arrow && !e.shiftKey && tg && tg.type === 'range') return;  // a focused slider uses the arrows itself
    if (k === ' ') { S.clock.playing = !S.clock.playing; S.dirty = true; e.preventDefault(); }
    else if (k === 'r' || k === 'R') setView(S.viewKey);
    else if (k === 'q' || k === 'Q') setOff('rot', S.off.rot - 5);
    else if (k === 'e' || k === 'E') setOff('rot', S.off.rot + 5);
    else if (e.shiftKey && k === 'ArrowLeft') { setOff('dx', S.off.dx - 5); e.preventDefault(); }
    else if (e.shiftKey && k === 'ArrowRight') { setOff('dx', S.off.dx + 5); e.preventDefault(); }
    else if (e.shiftKey && k === 'ArrowUp') { setOff('dn', S.off.dn + 5); e.preventDefault(); }
    else if (e.shiftKey && k === 'ArrowDown') { setOff('dn', S.off.dn - 5); e.preventDefault(); }
    else if (k === 'ArrowUp') { setOff('tilt', S.off.tilt - 2); e.preventDefault(); }     // same sense as dragging the image up
    else if (k === 'ArrowDown') { setOff('tilt', S.off.tilt + 2); e.preventDefault(); }
    else if (k === 'ArrowLeft') { setOff('fan', S.off.fan - 2); e.preventDefault(); }
    else if (k === 'ArrowRight') { setOff('fan', S.off.fan + 2); e.preventDefault(); }
    else if (e.shiftKey && (k === '{' || k === '[')) setOff('dd', S.off.dd - 5);
    else if (e.shiftKey && (k === '}' || k === ']')) setOff('dd', S.off.dd + 5);
    else if (k >= '1' && k <= '9') { const ks = ['PLAX', 'PSAX_AV', 'PSAX_MV', 'PSAX_PM', 'PSAX_AP', 'A4C', 'A2C', 'A3C', 'SC4C']; setView(ks[+k - 1]); }
    else if (k === '0') setView('IVC_LONG'); else if (k === '-') setView('IVC_RA');
    else if ((k === ',' || k === '.') && !S.clock.playing) stepPhase(k === '.' ? 1 : -1);
  });

  // ---- wheel on the echo / anatomy images (Alt: tilt+fan, Shift: fan), with the abdominal simulator's scaling and inertia filter
  const px = (v, mode, c) => v * (mode === 1 ? 16 : mode === 2 ? (c.clientHeight || 600) : 1);
  let wm = null;
  function isInertia(e, c) {
    const dx = px(e.deltaX, e.deltaMode, c), dy = px(e.deltaY, e.deltaMode, c);
    const mag = Math.max(Math.abs(dx), Math.abs(dy)), vert = Math.abs(dy) >= Math.abs(dx);
    const sign = (vert ? 'y' : 'x') + Math.sign(vert ? dy : dx), now = performance.now();
    if (!wm || now - wm.last > 300 || sign !== wm.sign) { wm = { last: now, sign, prev: mag, peak: mag, dec: 0, inertia: false }; return false; }
    if (mag > wm.prev * 1.3) { if (wm.inertia) wm.peak = mag; wm.inertia = false; wm.dec = 0; }
    else if (mag < wm.prev) wm.dec++;
    else if (mag > wm.prev) wm.dec = 0;
    wm.peak = Math.max(wm.peak, mag);
    if (!wm.inertia && wm.peak >= INERTIA_MIN_PEAK_PX && wm.dec >= 3 && mag <= wm.peak * 0.7) wm.inertia = true;
    wm.prev = mag; wm.last = now;
    return wm.inertia;
  }
  const lim = (v) => clamp(v * WHEEL_DEG_PER_PX, -WHEEL_MAX_DEG, WHEEL_MAX_DEG);

  // ---- scan image: pointer events (mouse needs Alt; touch / pen do not)
  for (const id of ['cEcho', 'cAna']) {
    const c = $(id), ptrs = new Map();
    let g = null, lastTap = null;
    const two = () => { const a = [...ptrs.values()]; return { a, b: a[1] }; };
    const geom = () => { const [p, q] = [...ptrs.values()]; const dx = q.x - p.x, dy = q.y - p.y; return { d: Math.hypot(dx, dy) || 1, ang: Math.atan2(dy, dx) * 180 / Math.PI, mx: (p.x + q.x) / 2, my: (p.y + q.y) / 2 }; };
    function begin() {
      const base = { rot: S.off.rot, depth: S.depth, dx: S.off.dx, dn: S.off.dn };
      if (ptrs.size === 1) { const p = [...ptrs.values()][0]; g = { n: 1, x0: p.x, y0: p.y, tilt: S.off.tilt, fan: S.off.fan, t0: performance.now(), moved: false }; }
      else if (ptrs.size >= 2) { const q = geom(); g = { n: 2, mode: null, q0: q, ...base, moved: true }; }
      else g = null;
    }
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && !(e.altKey && e.button === 0)) return;
      try { c.setPointerCapture(e.pointerId); } catch (err) { /* capture is optional */ }
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
      e.preventDefault(); begin();
    });
    c.addEventListener('pointermove', (e) => {
      const p = ptrs.get(e.pointerId); if (!p || !g) return;
      p.x = e.clientX; p.y = e.clientY;
      if (g.n === 1 && ptrs.size === 1) {
        const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
        if (Math.hypot(dx, dy) > 6) g.moved = true;
        setOff('tilt', g.tilt + dy * 0.3); setOff('fan', g.fan + dx * 0.3);
      } else if (g.n === 2 && ptrs.size >= 2) {
        const q = geom(); let da = q.ang - g.q0.ang; da = ((da + 540) % 360) - 180;
        const ratio = q.d / g.q0.d, sl = Math.hypot(q.mx - g.q0.mx, q.my - g.q0.my);
        if (!g.mode) {                      // lock onto one gesture so that a twist does not also change the depth
          if (Math.abs(da) > 8) g.mode = 'rot'; else if (Math.abs(Math.log(ratio)) > 0.12) g.mode = 'depth'; else if (sl > 14) g.mode = 'slide';
          if (g.mode) { g.q0 = q; g.rot = S.off.rot; g.depth = S.depth; g.dx = S.off.dx; g.dn = S.off.dn; }   // re-baseline so that there is no jump
          return;
        }
        if (g.mode === 'rot') setOff('rot', g.rot + da);
        else if (g.mode === 'depth') setDepth(clamp(Math.round(g.depth / ratio / 5) * 5, 80, 300));
        else if (g.mode === 'slide') { setOff('dx', g.dx + (q.mx - g.q0.mx) * 0.25); setOff('dn', g.dn - (q.my - g.q0.my) * 0.25); }
      }
      e.preventDefault();
    });
    const up = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      const wasSingle = g && g.n === 1 && ptrs.size === 1, tap = wasSingle && !g.moved && performance.now() - g.t0 < 400 && e.type === 'pointerup' && ptrs.get(e.pointerId).type !== 'mouse';
      ptrs.delete(e.pointerId);
      if (tap) {                            // double-tap = reset to the standard pose
        const now = performance.now();
        if (lastTap && now - lastTap.t < 500 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) { setView(S.viewKey); lastTap = null; }
        else lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
      begin();
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('lostpointercapture', up);
    c.addEventListener('wheel', (e) => {
      if (!e.altKey && !e.shiftKey) { wm = null; return; }
      e.preventDefault();
      if (isInertia(e, c)) return;
      let dx = px(e.deltaX, e.deltaMode, c), dy = px(e.deltaY, e.deltaMode, c);
      if (e.shiftKey && !e.altKey) { if (dx === 0) { dx = dy; } setOff('fan', S.off.fan + lim(dx)); return; }
      setOff('tilt', S.off.tilt + lim(dy)); if (dx) setOff('fan', S.off.fan + lim(dx));
    }, { passive: false });
  }

  // ---- 3D view: one pointer orbits, two touch pointers pinch-zoom; wheel zooms
  const c3 = $('c3d'), p3 = new Map(); let pinch = 0;
  c3.style.touchAction = 'none';
  c3.addEventListener('pointerdown', (e) => {
    try { c3.setPointerCapture(e.pointerId); } catch (err) { /* optional */ }
    p3.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (p3.size === 2) { const [a, b] = [...p3.values()]; pinch = Math.hypot(b.x - a.x, b.y - a.y) || 1; }
    e.preventDefault();
  });
  c3.addEventListener('pointermove', (e) => {
    const p = p3.get(e.pointerId); if (!p || !S.app || !S.app.v3d) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (p3.size === 1) S.app.v3d.orbit(-dx * 0.5, dy * 0.4);
    else if (p3.size === 2) { const [a, b] = [...p3.values()]; const d = Math.hypot(b.x - a.x, b.y - a.y) || 1; S.app.v3d.zoom(pinch / d); pinch = d; }
    S.dirty = true; e.preventDefault();
  });
  const up3 = (e) => { p3.delete(e.pointerId); if (p3.size === 2) { const [a, b] = [...p3.values()]; pinch = Math.hypot(b.x - a.x, b.y - a.y) || 1; } };
  c3.addEventListener('pointerup', up3); c3.addEventListener('pointercancel', up3); c3.addEventListener('lostpointercapture', up3);
  c3.addEventListener('wheel', (e) => { e.preventDefault(); S.app.v3d.zoom(e.deltaY > 0 ? 1.08 : 0.92); S.dirty = true; }, { passive: false });

  return { refresh() { if (helpEl.style.display === 'flex') renderHelp(); } };
}
