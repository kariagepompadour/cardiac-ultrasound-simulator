// Phone-as-probe: the phone's orientation sensor drives rotate / tilt / fan on the PC page.
// Ported from the abdominal ultrasound simulator (same author): same relative-orientation math, same blind-pad touch zones,
// same pairing (QR + 6-digit confirmation code approved on the PC). The relay is app/relay.py (needs app/serve.py).
// NOT checked on a real phone yet: axis directions may be reversed (the PC dialog has "reverse" switches for that).

import { motionGuideHtml, setLiveAngles } from './motionguide.js';

const TXT = {
  ja: {
    btn: 'スマホ連携', btnOn: '✅ スマホ接続中', title: '📱 スマホをプローブとして使う',
    desc: 'スマホでQRを読み取り、スマホに出る6桁の確認番号がこの画面の番号と一致したら「承認」を押してください。QRだけでは操作は始まりません。',
    needHttps: 'スマホ連携は公開HTTPS（Renderなど）でのみ使えます。この画面はHTTPのパソコン用です。',
    localOnly: 'localhost は、スマホからは開けません（動作確認用）。',
    noRelay: 'このサーバーではスマホ連携は使えません（中継機能つきの serve.py で動かしている場合だけ使えます）。',
    preparing: '準備しています…', paired: 'スマホは接続済みです。別のスマホに替えるときは「接続を解除」を押してください。',
    request: 'スマホから接続申請が届きました。', approve: '承認', reject: '拒否してQRを更新', code: '確認番号',
    approved: 'スマホを承認しました。スマホ側で「センサー開始」を押してください。', rejected: '申請を拒否し、QRを更新しました。',
    expired: '確認の期限が切れました。スマホでQRを読み取り直してください。', reset: '接続を解除', closeBtn: '閉じる',
    lost: 'スマホとの接続が切れました。', connected: 'スマホから姿勢を受信中',
    invert: '向きが逆のとき：', invRot: '回転を反転', invTilt: 'チルトを反転', invFan: 'ファンを反転',
    how: '使い方：スマホ上半分タップ＝基準にして開始／もう一度タップ＝基準に戻す。下半分タップ＝拍動の停止／再開。基準からの動き：上端を手前／奥に倒す＝チルト、画面の縦軸まわりに画面を左右へ向ける＝回転、画面に垂直な軸でハンドルのように回す＝ファン。',
    note: '実機のスマホでの動作は未確認です（向きが逆なら上の反転スイッチを使ってください）。',
    mTitle: '📱 ブラインドプローブ', mWait: '接続待機', mStart: 'センサー ＆ 操作音を有効にして開始',
    mCode: 'この番号をPCで確認して承認してください', mApproved: '✅ PCで承認されました', mFail: '承認できませんでした。PCの新しいQRを読み取ってください。',
    mReq: '接続申請を送れませんでした。PCのQRを確認してください。', mRestored: '前回の接続を復元しました', mNoQR: '接続用QRをPCから読み取り直してください',
    mSend: '✅ PCへ送信中', mDead: '接続が切れました。PCの新しいQRを読み取ってください。', mPerm: 'センサー許可が必要です',
    zTop: '🎯 上半分タップ：基準にして開始／基準に戻す', zTopSub: '1回目で今の姿勢を0°にして操作開始。2回目で基準画像に戻る',
    zBot: '⏸ 下半分タップ：拍動の停止／再開', zBotSub: 'タップのたびに停止と再開が切り替わります',
    zNoSensor: 'センサー開始待ち', zTemp: 'タップで基準を決めて開始', zRef: '操作中（基準からの相対角）',
    tele: '基準から',
    guideSum: '📖 スマホの動かし方（図）を見る',
    liveTitle: '📱 スマホの動き（リアルタイム）※タイトルをつかんで移動できます',
    mGuide: '📖 動かし方の図を見る', mGuideClose: '閉じる',
  },
  en: {
    btn: 'Phone probe', btnOn: '✅ Phone connected', title: '📱 Use your phone as the probe',
    desc: 'Scan the QR with your phone. When the 6-digit code on the phone matches the one shown here, press "Approve". The QR alone cannot start control.',
    needHttps: 'Phone pairing needs a public HTTPS URL (e.g. Render). This page is plain HTTP for PC use.',
    localOnly: 'localhost cannot be opened from a phone (for testing only).',
    noRelay: 'Phone pairing is not available on this server (it works only when run with the relay-enabled serve.py).',
    preparing: 'Preparing…', paired: 'A phone is paired. Press "Disconnect" before pairing another phone.',
    request: 'A phone requested access.', approve: 'Approve', reject: 'Reject and renew QR', code: 'Code',
    approved: 'Phone approved. Press "Start sensors" on the phone.', rejected: 'Request rejected and QR renewed.',
    expired: 'Approval expired. Scan the QR again.', reset: 'Disconnect', closeBtn: 'Close',
    lost: 'The phone connection ended.', connected: 'Receiving orientation from the phone',
    invert: 'If a direction is reversed:', invRot: 'Reverse rotate', invTilt: 'Reverse tilt', invFan: 'Reverse fan',
    how: 'How: tap the top half of the phone = set the reference and start / tap again = back to the reference. Tap the bottom half = pause / resume the beat. Moves from the reference: tip the top edge toward/away from you = tilt, turn the screen left/right about its vertical axis = rotate, spin it like a steering wheel (about the axis through the screen) = fan.',
    note: 'Not checked on a real phone yet (use the reverse switches above if a direction is wrong).',
    mTitle: '📱 BLIND PROBE', mWait: 'Waiting', mStart: 'Enable sensors & sounds and start',
    mCode: 'Compare this code and approve on the PC', mApproved: '✅ Approved on the PC', mFail: 'Pairing failed. Scan a new QR on the PC.',
    mReq: 'Could not request access. Check the QR on the PC.', mRestored: 'Previous connection restored', mNoQR: 'Scan a new pairing QR on the PC',
    mSend: '✅ Streaming to the PC', mDead: 'Connection ended. Scan the new QR on the PC.', mPerm: 'Sensor permission required',
    zTop: '🎯 Top half tap: set reference & start / back to reference', zTopSub: 'First tap sets the current pose as 0° and starts. Second tap returns to the reference image',
    zBot: '⏸ Bottom half tap: pause / resume the beat', zBotSub: 'Each tap toggles pause and resume',
    zNoSensor: 'Waiting for sensors', zTemp: 'Tap to set the reference and start', zRef: 'Active (relative to the reference)',
    tele: 'From reference',
    guideSum: '📖 How to move the phone (diagrams)',
    liveTitle: '📱 Phone motion (live) — drag this title to move',
    mGuide: '📖 Show the motion diagrams', mGuideClose: 'Close',
  },
};

// ---- orientation math (same as the abdominal simulator) -----------------------------------------------------------
function getRotationMatrix(alphaDeg, betaDeg, gammaDeg) {
  const d = Math.PI / 180, a = alphaDeg * d, b = betaDeg * d, g = gammaDeg * d;
  const cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
  return [
    [cA * cG - sA * sB * sG, -sA * cB, cA * sG + sA * sB * cG],
    [sA * cG + cA * sB * sG, cA * cB, sA * sG - cA * sB * cG],
    [-cB * sG, sB, cB * cG],
  ];
}
function multiplyTranspose(R0, R) {
  const out = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[i][j] = R0[0][i] * R[0][j] + R0[1][i] * R[1][j] + R0[2][i] * R[2][j];
  return out;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Relative yaw / pitch / roll (deg) of the current orientation against the reference orientation. */
export function relativeAngles(R0, R) {
  const Rrel = multiplyTranspose(R0, R);
  const yaw = clamp(Math.atan2(Rrel[2][0], Rrel[0][0]) * 180 / Math.PI, -90, 90);
  const lim = (v) => clamp(Math.asin(clamp(v, -0.707, 0.707)) * 180 / Math.PI, -45, 45);
  return { yaw, pitch: lim(Rrel[2][1]), roll: lim(Rrel[0][1]) };
}
export { getRotationMatrix };

const el = (tag, attrs = {}, kids = []) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'style') e.style.cssText = v; else if (k === 'text') e.textContent = v; else e[k] = v; } for (const c of kids) e.append(c); return e; };

// =================================================================================================================
// PC side
// =================================================================================================================
export function initPhoneProbe(ctx) {
  const { S, $, setOff, getLang } = ctx;
  const tx = (k) => TXT[getLang()][k] ?? k;
  let web = null;                         // { sid, token, pairToken, paired, pendingClaimId }
  let relayMissing = false, connected = false, lastSeq = -1, lastTime = 0, polling = false, nextIdle = 0, lastFreeze = 0, wasExploring = false, timer = null;
  const inv = { rot: 1, tilt: 1, fan: 1 };

  // ---- dialog
  const modal = el('div', { id: 'phoneModal', className: 'modal' });
  const box = el('div', { className: 'box', style: 'max-width:520px' });
  modal.append(box); document.body.append(modal);
  const qrEl = el('div', { style: 'background:#fff;padding:12px;border-radius:8px;display:inline-block;margin:6px 0;color:#0d1117;min-width:224px;min-height:60px' });
  const urlEl = el('div', { className: 'hint', style: 'word-break:break-all;font-size:10px;max-height:3.2em;overflow:hidden' });
  const descEl = el('p', { className: 'hint' }), statusEl = el('p', { style: 'color:var(--warn);min-height:1.4em', ariaLive: 'polite' });
  const reqBox = el('div', { style: 'display:none;border:1px solid var(--line);border-radius:8px;padding:8px;margin:6px 0' });
  const codeEl = el('strong', { style: 'font-size:26px;letter-spacing:4px' });
  const btnApprove = el('button', {}), btnReject = el('button', {});
  reqBox.append(el('div', { className: 'hint', id: 'phoneReqTxt' }), codeEl, el('div', { style: 'margin-top:6px;display:flex;gap:8px' }, [btnApprove, btnReject]));
  const btnReset = el('button', { style: 'width:100%;margin-top:6px;display:none' }), btnClose = el('button', { style: 'width:100%;margin-top:6px' });
  const invRow = el('div', { className: 'row', style: 'margin-top:8px' });
  const howEl = el('p', { className: 'hint' }), noteEl = el('p', { className: 'hint' });
  const guideEl = el('details', { style: 'margin:8px 0;border:1px solid var(--line);border-radius:8px;padding:6px 10px' });
  const guideSum = el('summary', { style: 'cursor:pointer;font-weight:700' }), guideBody = el('div', {});
  guideEl.append(guideSum, guideBody);
  const invLabel = el('span', { className: 'hint' });
  const invBoxes = {};
  invRow.append(invLabel);
  for (const k of ['rot', 'tilt', 'fan']) { const cb = el('input', { type: 'checkbox' }); cb.onchange = () => { inv[k] = cb.checked ? -1 : 1; }; invBoxes[k] = { cb, sp: el('span', {}) }; invRow.append(el('label', {}, [cb, ' ', invBoxes[k].sp])); }
  box.append(el('h3', { id: 'phoneTitle', style: 'margin:0 0 6px' }), descEl, qrEl, urlEl, reqBox, statusEl, invRow, guideEl, noteEl, btnReset, btnClose);
  guideEl.append(howEl);
  const btnX = el('button', { text: '✕', style: 'position:absolute;top:8px;right:10px;padding:2px 9px' }); btnX.onclick = () => closeDlg(); box.style.position = 'relative'; box.prepend(btnX);
  modal.onclick = (e) => { if (e.target === modal) closeDlg(); };
  btnClose.onclick = closeDlg;

  // ---- live panel (bottom of the page while a phone is connected): drawings follow the phone in real time
  const live = el('div', { style: 'display:none;position:fixed;right:12px;bottom:8px;z-index:8;width:min(330px,94vw);background:rgba(29,32,41,.94);border:1px solid var(--line);border-radius:10px;padding:6px 10px 4px' });
  const liveTitle = el('div', { className: 'hint', style: 'text-align:left;margin:0 28px 2px 0;font-weight:700;cursor:move;touch-action:none;user-select:none' });
  const liveX = el('button', { text: '✕', style: 'position:absolute;top:4px;right:6px;padding:0 8px' });
  const liveCv = el('canvas', { width: 290, height: 200, style: 'width:100%;display:block;background:#090c10;border:1px solid #21262d;border-radius:4px' });
  const liveBody = el('div', {}, [liveCv]);
  if (S.beam) S.beam.addMirror(liveCv);   // the same beam schematic as in the left column, kept in view while the phone is connected
  live.append(liveTitle, liveX, liveBody); document.body.append(live);
  liveX.onclick = () => { live.style.display = 'none'; };
  // drag the panel by its title so that it never has to cover what the user is looking at
  liveTitle.addEventListener('pointerdown', (e) => {
    const r = live.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top; liveTitle.setPointerCapture(e.pointerId);
    const mv = (m) => { live.style.left = Math.max(0, Math.min(innerWidth - 80, m.clientX - dx)) + 'px'; live.style.top = Math.max(0, Math.min(innerHeight - 40, m.clientY - dy)) + 'px'; live.style.bottom = 'auto'; };
    const up = () => { liveTitle.removeEventListener('pointermove', mv); liveTitle.removeEventListener('pointerup', up); };
    liveTitle.addEventListener('pointermove', mv); liveTitle.addEventListener('pointerup', up);
  });

  const hdrBtn = $('btnPhone');
  function labels() {
    $('phoneTitle').textContent = tx('title'); descEl.textContent = tx('desc'); howEl.textContent = tx('how'); noteEl.textContent = tx('note'); guideSum.textContent = tx('guideSum'); liveTitle.textContent = tx('liveTitle'); guideBody.innerHTML = motionGuideHtml(getLang());
    $('phoneReqTxt').textContent = tx('request'); btnApprove.textContent = tx('approve'); btnReject.textContent = tx('reject');
    btnReset.textContent = tx('reset'); btnClose.textContent = tx('closeBtn'); invLabel.textContent = tx('invert');
    invBoxes.rot.sp.textContent = tx('invRot'); invBoxes.tilt.sp.textContent = tx('invTilt'); invBoxes.fan.sp.textContent = tx('invFan');
    hdrBtn.textContent = connected ? tx('btnOn') : tx('btn');
  }
  function closeDlg() { modal.style.display = 'none'; }
  const relay = (path, opt = {}) => fetch(`/api/web/${path}${path.includes('?') ? '' : '?sid=' + encodeURIComponent(web.sid)}`, { ...opt, headers: { ...opt.headers, 'X-Simulator-Token': web.token } });

  async function ensureSession() {
    if (web || relayMissing) return;
    const r = await fetch('/api/web/session', { method: 'POST', cache: 'no-store' });
    if (r.status === 404 || r.status === 405 || r.status === 501) { relayMissing = true; return; }
    if (!r.ok) throw new Error('session ' + r.status);
    const j = await r.json();
    if (!j.sid || !j.pc_token || !j.pair_token) throw new Error('incomplete session');
    web = { sid: j.sid, token: j.pc_token, pairToken: j.pair_token, paired: false, pendingClaimId: null };
    startPolling();
  }
  function loadQR() {
    if (window.QRCode) return Promise.resolve();
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = './vendor/qrcode.min.js'; s.onload = res; s.onerror = rej; document.head.append(s); });
  }
  async function drawQR() {
    qrEl.removeAttribute('title'); btnReset.style.display = web && web.paired ? 'block' : 'none';
    const host = location.hostname, https = location.protocol === 'https:', local = host === 'localhost' || host === '127.0.0.1';
    if (relayMissing) { qrEl.textContent = tx('noRelay'); urlEl.textContent = ''; return; }
    if (!https && !local) { qrEl.textContent = tx('needHttps'); urlEl.textContent = ''; return; }
    if (!web) { qrEl.textContent = tx('preparing'); urlEl.textContent = ''; return; }
    if (!web.pairToken) { qrEl.textContent = web.paired ? tx('paired') : tx('preparing'); urlEl.textContent = ''; return; }
    const url = `${location.origin}${location.pathname}?probe=local&sid=${encodeURIComponent(web.sid)}&lang=${getLang()}#token=${encodeURIComponent(web.pairToken)}`;
    urlEl.textContent = local && !https ? tx('localOnly') : '';
    qrEl.textContent = '';
    try { await loadQR(); qrEl.innerHTML = ''; new window.QRCode(qrEl, { text: url, width: 200, height: 200, colorDark: '#000000', colorLight: '#ffffff' }); qrEl.removeAttribute('title'); } catch (e) { qrEl.textContent = url; }
    window.__phoneUrl = url;
  }
  async function openDlg() {
    labels(); modal.style.display = 'flex'; await drawQR();
    try { await ensureSession(); } catch (e) { statusEl.textContent = tx('noRelay'); }
    await drawQR();
  }
  hdrBtn.onclick = openDlg;

  function showClaim(p) {
    if (!web || web.paired) return;
    if (!p || !p.claim_id) { if (web.pendingClaimId) { web.pendingClaimId = null; reqBox.style.display = 'none'; statusEl.textContent = tx('expired'); } return; }
    if (web.pendingClaimId === p.claim_id) return;
    web.pendingClaimId = p.claim_id; codeEl.textContent = p.code; reqBox.style.display = 'block'; statusEl.textContent = tx('request');
    labels(); modal.style.display = 'flex';
  }
  async function respond(ok) {
    if (!web || !web.pendingClaimId) return;
    const id = web.pendingClaimId; btnApprove.disabled = btnReject.disabled = true;
    try {
      const r = await relay('pairing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: ok ? 'approve' : 'reject', claim_id: id }) });
      if (!r.ok) throw new Error('pairing');
      const j = await r.json(); web.pendingClaimId = null; reqBox.style.display = 'none';
      if (ok) { web.paired = true; web.pairToken = null; statusEl.textContent = tx('approved'); } else { web.pairToken = j.pair_token; statusEl.textContent = tx('rejected'); }
    } catch (e) { statusEl.textContent = '⚠'; } finally { btnApprove.disabled = btnReject.disabled = false; }
    drawQR();
  }
  btnApprove.onclick = () => respond(true); btnReject.onclick = () => respond(false);
  btnReset.onclick = async () => {
    if (!web) return;
    try {
      const r = await relay('pairing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'reset' }) });
      const j = await r.json(); web.paired = false; web.pairToken = j.pair_token; web.pendingClaimId = null; setConnected(false);
      statusEl.textContent = tx('lost');
    } catch (e) { /* keep the dialog usable */ }
    drawQR();
  };
  function setConnected(on) { connected = on; hdrBtn.textContent = on ? tx('btnOn') : tx('btn'); hdrBtn.classList.toggle('on', on); live.style.display = on ? 'block' : 'none'; if (!on) { wasExploring = false; lastFreeze = 0; lastSeq = -1; } }

  // ---- sensor packets -> probe offsets
  function ingest(d) {
    const exploring = d.exploring === 1;
    if (exploring) { setOff('rot', inv.rot * d.yaw); setOff('tilt', inv.tilt * d.pitch); setOff('fan', inv.fan * d.roll); }
    else if (wasExploring) { setOff('rot', 0); setOff('tilt', 0); setOff('fan', 0); }   // second tap on the phone: back to the reference pose
    wasExploring = exploring;
    setLiveAngles(exploring
      ? { phone: { rot: d.yaw, tilt: d.pitch, fan: d.roll }, probe: { rot: inv.rot * d.yaw, tilt: inv.tilt * d.pitch, fan: inv.fan * d.roll } }
      : { phone: {}, probe: {} });
    if (Number.isSafeInteger(d.freeze_count) && d.freeze_count >= 0) {
      if (d.freeze_count < lastFreeze) lastFreeze = 0;
      if ((d.freeze_count - lastFreeze) % 2 === 1) { S.clock.playing = !S.clock.playing; S.dirty = true; }   // freeze = pause / resume the beat
      lastFreeze = d.freeze_count;
    }
  }
  function startPolling() {
    if (timer) return;
    timer = setInterval(async () => {
      if (polling || !web) return;
      if (!connected) { const n = performance.now(); if (n < nextIdle) return; nextIdle = n + 1000; }
      polling = true;
      try {
        const r = await relay('sensor', { cache: 'no-store' });
        if (r.ok) {
          const d = await r.json(); showClaim(d.pairing);
          if (['yaw', 'pitch', 'roll'].every((k) => Number.isFinite(d[k])) && Number.isSafeInteger(d.seq) && d.seq !== lastSeq) {
            lastSeq = d.seq; lastTime = performance.now();
            if (!connected) { setConnected(true); statusEl.textContent = tx('connected'); closeDlg(); }
            ingest(d);
          }
        } else if (r.status === 403) { web = null; setConnected(false); if (modal.style.display === 'flex') { await ensureSession().catch(() => {}); drawQR(); } }
      } catch (e) { /* network hiccup: the staleness check below decides */ } finally {
        polling = false;
        if (connected && performance.now() - lastTime > 3000) { setConnected(false); statusEl.textContent = tx('lost'); }
      }
    }, 60);
  }

  labels();
  return {
    refresh() { labels(); if (modal.style.display === 'flex') drawQR(); },
    /** Called when the PC resets the pose / changes view: the phone re-zeroes its reference. */
    notifyReset() { if (web && web.paired) relay('zero', { method: 'POST' }).catch(() => {}); },
  };
}

// =================================================================================================================
// Phone side (opened from the QR: ?probe=local&sid=...#token=...)
// =================================================================================================================
export function startMobileProbe() {
  const qp = new URLSearchParams(location.search);
  const lang = qp.get('lang') === 'en' ? 'en' : 'ja', tx = (k) => TXT[lang][k] ?? k;
  document.documentElement.lang = lang;
  document.body.innerHTML = '';
  document.body.style.cssText = 'margin:0;background:#090c10;color:#e8eaf0;font:15px system-ui,-apple-system,sans-serif;touch-action:none;overscroll-behavior:none';
  const web = { sid: qp.get('sid') || '', token: new URLSearchParams(location.hash.slice(1)).get('token') || '' };
  const zone = (bg, bd) => `flex:1;border-radius:16px;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:16px;background:${bg};border:3px solid ${bd};transition:transform .06s,background .1s`;
  const statusEl = el('span', { text: tx('mWait'), style: 'color:#8b949e;font-size:13px' });
  const startBtn = el('button', { text: tx('mStart'), style: 'padding:14px;font-size:16px;border-radius:10px;border:1px solid #388bfd;background:#1f6feb;color:#fff' });
  const codeEl = el('div', { style: 'display:none;text-align:center;font-size:40px;letter-spacing:8px;font-weight:700;color:#e3b341' });
  const zTop = el('div', { style: zone('rgba(31,111,235,.22)', '#388bfd') }, [el('div', { text: tx('zTop'), style: 'font-size:18px;font-weight:700' }), el('div', { text: tx('zTopSub'), style: 'font-size:13px;color:#9aa1b5;margin-top:6px' })]);
  const zBot = el('div', { style: zone('rgba(218,54,51,.20)', '#f85149') }, [el('div', { text: tx('zBot'), style: 'font-size:18px;font-weight:700' }), el('div', { text: tx('zBotSub'), style: 'font-size:13px;color:#9aa1b5;margin-top:6px' })]);
  const zeroEl = el('div', { style: 'text-align:center;font-size:14px;color:#d29922' }), teleEl = el('div', { style: 'text-align:center;font:12px ui-monospace,Menlo,monospace;color:#9aa1b5' });
  const guideBtn = el('button', { text: tx('mGuide'), style: 'padding:9px;font-size:14px;border-radius:10px;border:1px solid #30363d;background:#161b22;color:#e8eaf0' });
  const guideBody = el('div', {});
  const guideClose = el('button', { text: tx('mGuideClose'), style: 'width:100%;padding:12px;font-size:15px;border-radius:10px;border:1px solid #388bfd;background:#1f6feb;color:#fff;margin:8px 0 24px' });
  const guideBox = el('div', { style: 'display:none;position:fixed;inset:0;z-index:10;background:#090c10;overflow:auto;touch-action:pan-y;padding:10px 12px;box-sizing:border-box;--acc:#4dd2ff;--dim:#9aa1b5;--warn:#ffd34d;--panel:#1d2029;--line:#323746;--txt:#e8eaf0' }, [guideBody, guideClose]);
  guideBody.innerHTML = motionGuideHtml(lang);
  guideBtn.onclick = () => { guideBox.style.display = 'block'; guideBox.scrollTop = 0; };
  guideClose.onclick = () => { guideBox.style.display = 'none'; };
  document.body.append(guideBox);
  const root = el('div', { style: 'display:flex;flex-direction:column;height:100dvh;padding:10px 12px calc(14px + env(safe-area-inset-bottom)) 12px;gap:10px;box-sizing:border-box' }, [
    el('div', { style: 'display:flex;justify-content:space-between;align-items:center' }, [el('b', { text: tx('mTitle'), style: 'color:#58a6ff' }), statusEl]),
    startBtn, guideBtn, codeEl, el('div', { style: 'flex:1;display:flex;flex-direction:column;gap:10px' }, [zTop, zBot]), zeroEl, teleEl]);
  document.body.append(root);
  // the red dot of the PC schematic: bottom-left corner of the phone screen (phone held facing you)
  document.body.append(el('div', { style: 'position:fixed;left:6px;bottom:calc(6px + env(safe-area-inset-bottom));width:20px;height:20px;border-radius:50%;background:#ff3b30;border:2px solid #fff;pointer-events:none;z-index:5' }));
  const fail = (msg) => { statusEl.textContent = msg; statusEl.style.color = '#f85149'; };
  if (!web.sid || !web.token) { fail(tx('mNoQR')); startBtn.disabled = true; return; }

  const relay = (path, opt = {}) => fetch(`/api/web/${path}?sid=${encodeURIComponent(web.sid)}`, { ...opt, headers: { ...opt.headers, 'X-Simulator-Token': web.token } });
  const savedKey = `probe-token:${web.sid}:${web.token}`;
  let restored = ''; try { restored = sessionStorage.getItem(savedKey) || ''; } catch (e) { /* ignore */ }
  if (restored) web.token = restored;
  let approved = !!restored, audio = null, rawA = 0, rawB = 90, rawG = 0, R0 = getRotationMatrix(0, 90, 0), hasSample = false, exploring = false;
  let freezeCount = 0, seq = 0, sending = false, dead = false, lastZero = -1;

  if (restored) statusEl.textContent = tx('mRestored');
  else {
    startBtn.disabled = true;
    (async () => {
      try {
        const r = await relay('join', { method: 'POST' }); if (!r.ok) throw new Error('join');
        const c = await r.json(); web.token = c.claim_token; codeEl.textContent = c.code; codeEl.style.display = 'block';
        statusEl.textContent = tx('mCode'); statusEl.style.color = '#8b949e';
        let busy = false;
        const iv = setInterval(async () => {
          if (busy) return; busy = true;
          try {
            const k = await relay('join', { cache: 'no-store' });
            if (k.status === 403) throw new Error('expired');
            if (!k.ok) return;
            const j = await k.json(); if (j.status !== 'approved') return;
            clearInterval(iv); web.token = j.probe_token; try { sessionStorage.setItem(savedKey, j.probe_token); } catch (e) { /* ignore */ }
            approved = true; codeEl.style.display = 'none'; startBtn.disabled = false; statusEl.textContent = tx('mApproved'); statusEl.style.color = '#3fb950';
          } catch (e) { clearInterval(iv); codeEl.style.display = 'none'; fail(tx('mFail')); } finally { busy = false; }
        }, 1000);
      } catch (e) { fail(tx('mReq')); }
    })();
  }

  function tone(freq, ms, delay = 0) {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume();
      const t0 = audio.currentTime + delay / 1000, o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(freq, t0); g.gain.setValueAtTime(0.25, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + ms / 1000);
      o.connect(g); g.connect(audio.destination); o.start(t0); o.stop(t0 + ms / 1000);
    } catch (e) { /* sound is optional */ }
  }
  const setZero = (key) => { zeroEl.dataset.k = key; zeroEl.textContent = tx(key); zeroEl.style.color = key === 'zRef' ? '#3fb950' : '#d29922'; };
  setZero('zNoSensor');
  function resetZero() { if (!hasSample) { setZero('zNoSensor'); return; } R0 = getRotationMatrix(rawA, rawB, rawG); exploring = false; setZero('zTemp'); tone(1046, 110); }

  startBtn.onclick = async () => {
    tone(880, 80);
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      try { if ((await DeviceOrientationEvent.requestPermission()) !== 'granted') return; } catch (e) { fail(tx('mPerm')); return; }
    }
    window.addEventListener('deviceorientation', (e) => {
      if ([e.alpha, e.beta, e.gamma].every(Number.isFinite)) {
        rawA = e.alpha; rawB = e.beta; rawG = e.gamma;
        if (!hasSample) { hasSample = true; R0 = getRotationMatrix(rawA, rawB, rawG); setZero('zTemp'); }
      }
    });
    startBtn.style.display = 'none'; setZero('zNoSensor');
  };

  const nb = { passive: false };
  zTop.addEventListener('touchstart', (e) => { e.preventDefault(); zTop.style.transform = 'scale(.98)'; zTop.style.background = '#1f6feb'; }, nb);
  zTop.addEventListener('touchend', (e) => {
    e.preventDefault(); zTop.style.transform = ''; zTop.style.background = 'rgba(31,111,235,.22)';
    if (!hasSample) { setZero('zNoSensor'); return; }
    if (exploring) resetZero(); else { R0 = getRotationMatrix(rawA, rawB, rawG); exploring = true; setZero('zRef'); tone(880, 80); }
  }, nb);
  zTop.addEventListener('touchcancel', (e) => { e.preventDefault(); zTop.style.transform = ''; zTop.style.background = 'rgba(31,111,235,.22)'; }, nb);
  zBot.addEventListener('touchstart', (e) => { e.preventDefault(); zBot.style.transform = 'scale(.98)'; zBot.style.background = '#da3633'; }, nb);
  const botEnd = (cancel) => (e) => { e.preventDefault(); zBot.style.transform = ''; zBot.style.background = 'rgba(218,54,51,.20)'; if (!cancel) { freezeCount++; tone(784, 70); tone(784, 70, 95); } };
  zBot.addEventListener('touchend', botEnd(false), nb); zBot.addEventListener('touchcancel', botEnd(true), nb);
  // leaving the page (app switch / screen lock) drops the exploring state so that the PC does not keep a stale pose
  const drop = () => { if (exploring) { exploring = false; setZero('zTemp'); } };
  window.addEventListener('blur', drop); document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); });

  setInterval(async () => {
    if (!hasSample || !approved || dead || sending) return;
    const a = relativeAngles(R0, getRotationMatrix(rawA, rawB, rawG));
    const yaw = exploring ? a.yaw : 0, pitch = exploring ? a.pitch : 0, roll = exploring ? a.roll : 0;
    teleEl.textContent = `${tx('tele')}  ROT:${Math.round(yaw)}° | TILT:${Math.round(pitch)}° | FAN:${Math.round(roll)}°`;
    sending = true; seq++;
    try {
      const r = await relay('sensor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seq, yaw, pitch, roll, freeze_count: freezeCount, exploring: exploring ? 1 : 0 }) });
      if (r.status === 403) { dead = true; try { sessionStorage.removeItem(savedKey); } catch (e) { /* ignore */ } fail(tx('mDead')); }
      else if (r.ok) {
        const ack = await r.json();
        if (ack && typeof ack.zero_seq === 'number') { if (lastZero !== -1 && ack.zero_seq !== lastZero) resetZero(); lastZero = ack.zero_seq; }
        statusEl.textContent = tx('mSend'); statusEl.style.color = '#3fb950';
      }
    } catch (e) { statusEl.textContent = 'Error'; statusEl.style.color = '#f85149'; } finally { sending = false; }
  }, 60);
}
