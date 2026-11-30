// 3-D anatomy view: WebGL2 ray-marching of the SAME 4D label volume that the echo engine samples.
// The scan plane (with the live B-mode / anatomy image) is composited into the volume at its true position.
// Coordinates are RAS mm (+x Right, +y Anterior, +z Superior). Camera orbits the heart centre, +z up;
// the default camera looks from the front so that the patient's Left is on the screen right.
import { LABEL_RGB, v3 } from './engine.js';
import { THORAX_RGB } from './thorax.js';
import { STRUCT_CODE_RGB } from './structures.js';

const VS = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos,0.0,1.0); }`;

const FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D;
in vec2 vUv; out vec4 outColor;
uniform sampler3D uVol; uniform sampler2D uImg;
uniform vec3 uDim; uniform vec3 uOrg; uniform float uH;
uniform vec3 uCam, uRight, uUp, uFwd; uniform vec2 uTan;
uniform vec3 uCol[36]; uniform float uAlpha[36];
uniform sampler3D uTh; uniform vec3 uThDim, uThOrg; uniform float uThH, uHasTh;
uniform vec3 uP0, uE1, uD; uniform float uDepth, uHalf, uMinR; uniform vec4 uImgMap; // x0,y0,scale, (W)
uniform vec2 uImgWH; uniform float uShowPlane; uniform float uStep;
uniform float uDim3;
int labH(vec3 p){
  vec3 g = (p-uOrg)/uH; ivec3 i = ivec3(floor(g+0.5));
  ivec3 d = ivec3(uDim);
  if(any(lessThan(i,ivec3(0))) || any(greaterThanEqual(i,d))) return 0;
  return int(texelFetch(uVol,i,0).r*255.0+0.5);
}
int labT(vec3 p){
  if(uHasTh<0.5) return 0;
  vec3 g = (p-uThOrg)/uThH; ivec3 i = ivec3(floor(g+0.5));
  if(any(lessThan(i,ivec3(0))) || any(greaterThanEqual(i,ivec3(uThDim)))) return 0;
  return int(texelFetch(uTh,i,0).r*255.0+0.5);
}
// composite label: heart chambers/vessels (1-8) have priority; elsewhere the static thorax (20-33)
int lab(vec3 p){ int h=labH(p); if(h>=1&&h<=8) return h; return labT(p); }
float vis(vec3 p,int L){ int l=lab(p); return (l==L)?1.0:0.0; }
void main(){
  vec2 ndc = vUv*2.0-1.0;
  vec3 rd = normalize(uFwd + ndc.x*uTan.x*uRight + ndc.y*uTan.y*uUp);
  vec3 ro = uCam;
  vec3 bmin = uOrg-0.5*uH, bmax = uOrg+uDim*uH-0.5*uH;
  if(uHasTh>0.5){ bmin = uThOrg-0.5*uThH; bmax = uThOrg+uThDim*uThH-0.5*uThH; }
  vec3 inv = 1.0/rd; vec3 t0=(bmin-ro)*inv, t1=(bmax-ro)*inv;
  vec3 tmn=min(t0,t1), tmx=max(t0,t1);
  float tn=max(max(tmn.x,tmn.y),max(tmn.z,0.0)), tf=min(min(tmx.x,tmx.y),tmx.z);
  vec3 acc=vec3(0.0); float A=0.0;
  vec3 bg = mix(vec3(0.10,0.11,0.14), vec3(0.04,0.04,0.06), vUv.y);
  // scan-plane intersection
  vec3 pn = normalize(cross(uE1,uD)); float denom=dot(rd,pn); float tpl=-1.0;
  if(abs(denom)>1e-5) tpl=dot(uP0-ro,pn)/denom;
  bool planeDone = (uShowPlane<0.5) || tpl<0.0;
  int prev=0; float sideCam = sign(dot(ro-uP0,pn));
  if(tf>tn){
    float t=tn; vec3 L0=normalize(vec3(0.4,0.5,0.8));
    for(int s=0;s<520;s++){
      if(t>tf||A>0.97) break;
      vec3 p=ro+rd*t;
      if(!planeDone && t>=tpl){
        vec3 q=ro+rd*tpl-uP0; float X=dot(q,uE1), Y=dot(q,uD); float r=length(vec2(X,Y)); float th=atan(X,Y);
        if(r>uMinR && r<uDepth && abs(th)<uHalf){
          vec2 uv=vec2((uImgMap.x+X*uImgMap.z)/uImgWH.x,(uImgMap.y+Y*uImgMap.z)/uImgWH.y);
          vec3 c=texture(uImg,uv).rgb; float a=0.92; acc+=(1.0-A)*a*c; A+=(1.0-A)*a;
        }
        planeDone=true;
      }
      int l=lab(p);
      if(uShowPlane>0.5 && dot(p-uP0,pn)*sideCam>0.0) l=0; // cut away the camera-side half so the scan plane is visible
      if(l!=prev && ((l>=1 && l<=8) || (l>=20 && l<=33))){
        float a=uAlpha[l];
        if(a>0.001){
          float e=(l>=20)?2.0:1.2;
          float gx=vis(p+vec3(e,0,0),l)-vis(p-vec3(e,0,0),l);
          float gy=vis(p+vec3(0,e,0),l)-vis(p-vec3(0,e,0),l);
          float gz=vis(p+vec3(0,0,e),l)-vis(p-vec3(0,0,e),l);
          vec3 n=vec3(gx,gy,gz); float nl=length(n);
          float sh=0.55; if(nl>0.01){ n=-n/nl; sh=0.35+0.65*abs(dot(n,L0)); }
          acc+=(1.0-A)*a*uCol[l]*sh; A+=(1.0-A)*a;
        }
      }
      prev=l; t+=uStep;
    }
  }
  if(!planeDone && tpl>0.0){
    vec3 q=ro+rd*tpl-uP0; float X=dot(q,uE1), Y=dot(q,uD); float r=length(vec2(X,Y)); float th=atan(X,Y);
    if(r>uMinR && r<uDepth && abs(th)<uHalf){
      vec2 uv=vec2((uImgMap.x+X*uImgMap.z)/uImgWH.x,(uImgMap.y+Y*uImgMap.z)/uImgWH.y);
      vec3 c=texture(uImg,uv).rgb; float a=0.92; acc+=(1.0-A)*a*c; A+=(1.0-A)*a;
    }
  }
  outColor=vec4(acc+(1.0-A)*bg,1.0);
}`;

/** Stand-in used when WebGL2 is unavailable or 3D init fails: every 3D hook is a no-op so the 2D echo UI keeps working. */
export class NullView3D {
  constructor(reason = '') { this.ok = false; this.reason = reason; this.alpha = new Array(36).fill(0); this.setThorax = () => {}; this.showPlane = false; this.showRings = false; this.showNames = false; this.showValves = false; this.structs = null; this.scale = 1; this.cssW = 0; this.cssH = 0; }
  setSize() {} orbit() {} zoom() {} draw() {}
}

export class View3D {
  constructor(canvas, overlay, vol, manifest) {
    this.canvas = canvas; this.ov = overlay; this.vol = vol; this.m = manifest;
    this.gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
    this.ok = !!this.gl;
    if (!this.ok) throw new Error('WebGL2 not available');
    this.az = 25; this.el = 12; this.dist = 330;        // degrees / mm
    this.scale = 0.75;                                  // render-resolution scale
    this.center = [vol.ox + vol.nx * vol.h / 2, vol.oy + vol.ny * vol.h / 2, vol.oz + vol.nz * vol.h / 2]; this.distHeart = 330;
    this.alpha = new Array(36).fill(0); [0, 0.55, 0.55, 0.55, 0.55, 0.35, 0.12, 0.8, 0.8].forEach((a, i) => { this.alpha[i] = a; });
    this.thorax = null; this.thoraxOn = true; this.heartAlpha = [0, 0.55, 0.55, 0.55, 0.55, 0.35, 0.12, 0.8, 0.8]; this.layerAlpha = { body: 0.18, bone: 0.9, lung: 0.22, liver: 0.45, vessel: 0.7 };
    this.showPlane = true; this.showRings = true; this.showNames = true;
    this.lastPhase = -1; this.cent = null; this.structs = null; this.showValves = true;
    if (!this.ok) return;
    const gl = this.gl;
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const pr = gl.createProgram(); gl.attachShader(pr, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    this.pr = pr; gl.useProgram(pr);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'aPos'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = (n) => gl.getUniformLocation(pr, n);
    // volume texture (one phase at a time)
    this.tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, this.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, vol.nx, vol.ny, vol.nz, 0, gl.RED, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    this.img = gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.imgSize = [0, 0];
  }
  /** Upload the static thorax labelmap (once). */
  setThorax(th) {
    const gl = this.gl; this.thorax = th; if (!th) return;
    this.thTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, this.thTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, th.nx, th.ny, th.nz, 0, gl.RED, gl.UNSIGNED_BYTE, th.data);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    this.setLayer('body', false); this.setLayer('bone', false); this.setLayer('lung', false); this.setLayer('liver', false); this.setLayer('vessel', false);
  }
  /** thorax layer toggle: body surface (skin) / bone (rib, cartilage, sternum, spine) / lung / liver+diaphragm / vessels outside the heart */
  setLayer(name, on) {
    const A = this.layerAlpha, sets = { body: [20], bone: [23, 24, 25, 31], lung: [26], liver: [27, 28], vessel: [29, 30] };
    for (const l of sets[name]) this.alpha[l] = on ? (l === 28 ? 0.25 : A[name]) : 0;
  }
  setHeartVisible(on) { this.heartOn = on; for (let l = 1; l <= 8; l++) this.alpha[l] = on ? this.heartAlpha[l] : 0; }
  layerOn(name) { const sets = { body: 20, bone: 23, lung: 26, liver: 27, vessel: 29 }; return this.alpha[sets[name]] > 0; }
  /** Fraction of light surviving the enabled volume layers between the camera and P (same front-to-back compositing and camera-side cut-away as the shader). Used to hide valve triangles behind opaque layers. */
  transmittance(phase, c, P, pose) {
    const vol = this.vol, th = this.thoraxOn !== false ? this.thorax : null, pn = v3.unit(v3.cross(pose.e1, pose.d)), side = Math.sign(v3.dot(v3.sub(c.cam, pose.p), pn)), cut = this.showPlane;
    const dx = P[0] - c.cam[0], dy = P[1] - c.cam[1], dz = P[2] - c.cam[2], L = Math.hypot(dx, dy, dz), n = Math.max(2, Math.ceil(L / 2.5)); let T = 1, prev = 0;
    for (let k = 1; k < n; k++) {
      const t = k / n, x = c.cam[0] + dx * t, y = c.cam[1] + dy * t, z = c.cam[2] + dz * t;
      let l = vol.labelAt(phase, x, y, z); if (!(l >= 1 && l <= 8)) { l = th ? th.labelAt(x, y, z) : 0; if (l === 255) l = 0; }
      if (cut && ((x - pose.p[0]) * pn[0] + (y - pose.p[1]) * pn[1] + (z - pose.p[2]) * pn[2]) * side > 0) l = 0;
      if (l !== prev && ((l >= 1 && l <= 8) || (l >= 20 && l <= 33))) { const a = this.alpha[l] || 0; if (a > 0.001) T *= (1 - a); if (T < 0.03) return T; }
      prev = l;
    }
    return T;
  }
  setSize(w, h) {
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.ov.style.width = w + 'px'; this.ov.style.height = h + 'px';
    this.cssW = w; this.cssH = h;
    this.canvas.width = Math.max(64, Math.round(w * this.scale)); this.canvas.height = Math.max(64, Math.round(h * this.scale));
    this.ov.width = w; this.ov.height = h;
  }
  camera() {
    const az = this.az * Math.PI / 180, el = this.el * Math.PI / 180;
    // az=0: camera in front (+y) looking posterior; positive az swings towards patient's Left (-x)
    const dir = [-Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)];
    const cam = v3.add(this.center, v3.mul(dir, this.dist));
    const fwd = v3.mul(dir, -1);
    const right = v3.unit(v3.cross(fwd, [0, 0, 1]));
    const up = v3.cross(right, fwd);
    return { cam, fwd, right, up, tanY: Math.tan(18 * Math.PI / 180), };
  }
  project(P, c, W, H) {
    const q = v3.sub(P, c.cam); const z = v3.dot(q, c.fwd); if (z <= 1) return null;
    const tx = c.tanY * (W / H);
    return [W * (0.5 + 0.5 * v3.dot(q, c.right) / (z * tx)), H * (0.5 - 0.5 * v3.dot(q, c.up) / (z * c.tanY)), z];
  }
  orbit(dAz, dEl) { this.az += dAz; this.el = Math.max(-85, Math.min(85, this.el + dEl)); }
  zoom(f) { this.dist = Math.max(120, Math.min(700, this.dist * f)); }
  /** pose: {p,e1,d}; scanInfo: {depth,halfDeg,minR, canvasW, canvasH, x0, y0, scale}; imgCanvas: 2D canvas with the current image. */
  draw(phase, pose, scanInfo, imgCanvas) {
    if (!this.ok) return;
    const gl = this.gl, vol = this.vol, u = this.u;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, this.tex);
    if (phase !== this.lastPhase) {
      gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, vol.nx, vol.ny, vol.nz, gl.RED, gl.UNSIGNED_BYTE, vol.data.subarray(phase * vol.stride, (phase + 1) * vol.stride));
      this.lastPhase = phase;
    }
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.img);
    if (imgCanvas) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, imgCanvas);
    }
    const c = this.camera(), W = this.canvas.width, H = this.canvas.height;
    gl.uniform1i(u('uVol'), 0); gl.uniform1i(u('uImg'), 1);
    gl.uniform3f(u('uDim'), vol.nx, vol.ny, vol.nz); gl.uniform3f(u('uOrg'), vol.ox, vol.oy, vol.oz); gl.uniform1f(u('uH'), vol.h);
    gl.uniform3fv(u('uCam'), c.cam); gl.uniform3fv(u('uRight'), c.right); gl.uniform3fv(u('uUp'), c.up); gl.uniform3fv(u('uFwd'), c.fwd);
    gl.uniform2f(u('uTan'), c.tanY * W / H, c.tanY);
    const cols = new Float32Array(108), al = new Float32Array(36);
    for (let l = 0; l < 36; l++) { const rgb = l < 9 ? LABEL_RGB[l] : (THORAX_RGB[l] || [128, 128, 128]); cols[3 * l] = rgb[0] / 255; cols[3 * l + 1] = rgb[1] / 255; cols[3 * l + 2] = rgb[2] / 255; al[l] = this.alpha[l] || 0; }
    const th = this.thoraxOn !== false ? this.thorax : null; gl.activeTexture(gl.TEXTURE2); if (th) gl.bindTexture(gl.TEXTURE_3D, this.thTex); gl.uniform1i(u('uTh'), 2); gl.uniform1f(u('uHasTh'), th ? 1 : 0);
    if (th) { gl.uniform3f(u('uThDim'), th.nx, th.ny, th.nz); gl.uniform3f(u('uThOrg'), th.ox, th.oy, th.oz); gl.uniform1f(u('uThH'), th.h); }
    else { gl.uniform3f(u('uThDim'), 1, 1, 1); gl.uniform3f(u('uThOrg'), 0, 0, 0); gl.uniform1f(u('uThH'), 1); }
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform3fv(u('uCol'), cols); gl.uniform1fv(u('uAlpha'), al);
    gl.uniform3fv(u('uP0'), pose.p); gl.uniform3fv(u('uE1'), pose.e1); gl.uniform3fv(u('uD'), pose.d);
    gl.uniform1f(u('uDepth'), scanInfo.depth); gl.uniform1f(u('uHalf'), scanInfo.halfDeg * Math.PI / 180); gl.uniform1f(u('uMinR'), scanInfo.minR);
    gl.uniform4f(u('uImgMap'), scanInfo.x0, scanInfo.y0, scanInfo.scale, 0); gl.uniform2f(u('uImgWH'), scanInfo.canvasW, scanInfo.canvasH);
    gl.uniform1f(u('uShowPlane'), this.showPlane ? 1 : 0); gl.uniform1f(u('uStep'), th ? 1.4 : 1.0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.drawOverlay(phase, pose, scanInfo);
  }
  centroids(phase) {
    if (!this.cent) this.cent = new Array(this.vol.nphase).fill(null);
    if (!this.cent[phase]) { const o = {}; for (let l = 1; l <= 8; l++) o[l] = this.vol.centroid(phase, l); this.cent[phase] = o; }
    return this.cent[phase];
  }
  drawStructs(ctx, c, W, H, pose, phase = 0) {
    // Valve leaflets + chordae: the SAME Structures object the echo renderer rasterises (thin.js).  Hidden-surface handling against the volume layers:
    // every triangle / chorda is tested with a camera ray through the enabled layers (transmittance(): same front-to-back compositing and cut-away as the shader);
    // a triangle behind an opaque layer fades with that transmittance.  Triangles among themselves are depth-sorted (painter's order).
    const st = this.structs; if (!st || !st.ok || !this.showValves) return;
    const tris = [], q3 = (V, i) => [V[i * 3], V[i * 3 + 1], V[i * 3 + 2]]; this.stats = { tris: 0, hidden: 0 };
    for (const sf of st.surfaces) {
      const rgb = STRUCT_CODE_RGB[sf.code], V = sf.verts;
      for (const t of sf.tris) {
        const P0 = q3(V, t[0]), P1 = q3(V, t[1]), P2 = q3(V, t[2]);
        const a = this.project(P0, c, W, H), b = this.project(P1, c, W, H), d = this.project(P2, c, W, H);
        if (!(a && b && d)) continue;
        const T = this.transmittance(phase, c, [(P0[0] + P1[0] + P2[0]) / 3, (P0[1] + P1[1] + P2[1]) / 3, (P0[2] + P1[2] + P2[2]) / 3], pose);
        this.stats.tris++; if (T < 0.15) { this.stats.hidden++; continue; }
        tris.push([a, b, d, (a[2] + b[2] + d[2]) / 3, rgb, T]);
      }
    }
    tris.sort((p, q) => q[3] - p[3]);
    for (const [a, b, d, , rgb, T] of tris) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(d[0], d[1]); ctx.closePath(); ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.55 * T).toFixed(3)})`; ctx.fill(); ctx.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.35 * T).toFixed(3)})`; ctx.lineWidth = 0.5; ctx.stroke(); }
    const C = st.segments;
    if (C) for (const [i0, i1] of C.segs) {
      const P = q3(C.verts, i0), Q = q3(C.verts, i1), A = this.project(P, c, W, H), B = this.project(Q, c, W, H); if (!(A && B)) continue;
      const T = this.transmittance(phase, c, [(P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2, (P[2] + Q[2]) / 2], pose); if (T < 0.15) continue;
      ctx.strokeStyle = `rgba(255,235,120,${(0.9 * T).toFixed(3)})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
    }
  }
  drawOverlay(phase, pose, si) {
    const ctx = this.ov.getContext('2d'), W = this.ov.width, H = this.ov.height, c = this.camera();
    ctx.clearRect(0, 0, W, H);
    this.drawStructs(ctx, c, W, H, pose, phase);
    const line = (pts, col, lw = 1.5, close = false) => {
      ctx.beginPath(); let st = false;
      for (const P of pts) { const q = this.project(P, c, W, H); if (!q) continue; if (!st) { ctx.moveTo(q[0], q[1]); st = true; } else ctx.lineTo(q[0], q[1]); }
      if (close) ctx.closePath(); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke();
    };
    // sector outline + probe body
    const arc = []; const n = 40;
    for (let i = 0; i <= n; i++) { const th = (-si.halfDeg + 2 * si.halfDeg * i / n) * Math.PI / 180; arc.push(v3.add(pose.p, v3.mul(v3.add(v3.mul(pose.d, Math.cos(th)), v3.mul(pose.e1, Math.sin(th))), si.depth))); }
    const edgeL = [pose.p, arc[0]], edgeR = [pose.p, arc[n]];
    line(arc, 'rgba(255,255,255,0.8)'); line(edgeL, 'rgba(255,255,255,0.8)'); line(edgeR, 'rgba(255,255,255,0.8)');
    const w = 12, t = 8;  // probe footprint
    const a = v3.add(pose.p, v3.add(v3.mul(pose.e1, -w), v3.mul(pose.n, -t))), b = v3.add(pose.p, v3.add(v3.mul(pose.e1, w), v3.mul(pose.n, -t)));
    const cc = v3.add(pose.p, v3.add(v3.mul(pose.e1, w), v3.mul(pose.n, t))), dd = v3.add(pose.p, v3.add(v3.mul(pose.e1, -w), v3.mul(pose.n, t)));
    const back = v3.mul(pose.d, -45);
    line([a, b, cc, dd], '#ffd34d', 2, true); line([v3.add(a, back), v3.add(b, back), v3.add(cc, back), v3.add(dd, back)], 'rgba(255,211,77,0.7)', 1.5, true);
    for (const [P, Q] of [[a, v3.add(a, back)], [b, v3.add(b, back)], [cc, v3.add(cc, back)], [dd, v3.add(dd, back)]]) line([P, Q], 'rgba(255,211,77,0.7)', 1.2);
    // probe marker (image-right side) so that orientation is visible
    const mk = this.project(v3.add(pose.p, v3.add(v3.mul(pose.e1, w + 4), v3.mul(back, 0.1))), c, W, H);
    if (mk) { ctx.fillStyle = '#4dd2ff'; ctx.beginPath(); ctx.arc(mk[0], mk[1], 5, 0, 7); ctx.fill(); }
    // valve annulus rings (3-D polylines, tracked per phase)
    if (this.showRings) {
      const cols = { mitral: '#ffffff', aortic: '#00e5ff', tricuspid: '#ffa726', pulmonic: '#ce93d8' };
      for (const [k, v] of Object.entries(this.m.valves)) {
        const ring = v.interpolated.ring[phase]; line(ring, cols[k], 2.2, true);
        const cen = v.interpolated.centroid[phase], nrm = v.interpolated.normal[phase];
        line([cen, v3.add(cen, v3.mul(nrm, 18))], cols[k], 1.5);
      }
    }
    if (this.showNames) {
      const cen = this.centroids(phase); ctx.font = '12px system-ui, sans-serif'; ctx.textAlign = 'center';
      for (const l of [1, 2, 3, 4, 7, 8]) {
        if (!(this.alpha[l] > 0) || !cen[l]) continue;
        const q = this.project(cen[l], c, W, H); if (!q) continue;
        const nm = this.names ? this.names[l] : String(l);
        ctx.fillStyle = 'rgba(0,0,0,0.55)'; const tw = ctx.measureText(nm).width + 6; ctx.fillRect(q[0] - tw / 2, q[1] - 11, tw, 15);
        ctx.fillStyle = '#fff'; ctx.fillText(nm, q[0], q[1]);
      }
    }
    // orientation cube-ish labels
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = '11px system-ui'; ctx.textAlign = 'left';
    for (const [txt, dir] of [['S', [0, 0, 1]], ['I', [0, 0, -1]], ['R', [1, 0, 0]], ['L', [-1, 0, 0]], ['A', [0, 1, 0]], ['P', [0, -1, 0]]]) {
      const q = this.project(v3.add(this.center, v3.mul(dir, 95)), c, W, H); if (q) ctx.fillText(txt, q[0], q[1]);
    }
  }
}
