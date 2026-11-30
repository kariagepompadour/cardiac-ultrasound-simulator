const { chromium } = await import('/home/claude/work/ref/Echosim/node_modules/playwright/index.mjs');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1500, height: 1200 } }); p.setDefaultTimeout(15000);
await p.goto('http://127.0.0.1:8000/?no3d=1&lang=en&view=A4C'); await p.waitForFunction(() => window.__sim?.ready,null,{timeout:90000}); await p.waitForTimeout(1500);
await p.click('#p5Modes button[data-tool="simpson"]');
const slider=(id,v)=>p.evaluate(([id,v])=>{const e=document.getElementById(id); e.value=v; e.dispatchEvent(new Event('input',{bubbles:true}));},[id,v]);


const out={};
for (const [view,slot,role] of [['A4C',0,'ED'],['A4C',1,'ES'],['A2C',2,'ED'],['A2C',3,'ES']]) { await p.evaluate((v)=>window.__sim.setView(v),view); await p.waitForTimeout(350); await p.waitForTimeout(250); await p.evaluate((s)=>{window.__sim.S.p5.state.slot=s; window.__sim.S.p5.buildPanel();},slot); await p.click(role==='ED'?'#p5Ed':'#p5Es'); await p.waitForTimeout(450); await p.click('#p5UseIdeal'); await p.waitForTimeout(300); }
out.r=await p.evaluate(() => { const S=window.__sim.S,P=S.p5,vol=S.app.vol,T=P.state.traces; const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]], dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], nrm=(a)=>{const n=Math.hypot(...a);return a.map(v=>v/n);};
 const res={};
 for (const role of ['ED','ES']) { const t4=T['A4C_'+role], t2=T['A2C_'+role], idx=t4.phaseIdx, F=P.ventFrame(idx), ax=F.axis; const cav=(l)=>l===1||l===11, cav1=(l)=>l===1;
  const w1=nrm(cross(t4.pose.n,ax)), w2=nrm(cross(t2.pose.n,ax)), u=nrm(cross(ax,w1)); // u: perpendicular to ax and w1
  const lab=(q)=>vol.labelAt(idx,q[0],q[1],q[2]); const at=(c,d,t)=>[c[0]+d[0]*t,c[1]+d[1]*t,c[2]+d[2]*t];
  // axis extent: from mitral plane to the farthest cavity point along the axis (apical side), 1 mm steps along the true axis line from mitral centre
  let Lax=0; for(let s=0;s<140;s+=0.5){ const q=at(F.mitralC,ax,s); if(cav(lab(q))) Lax=s; }
  // alternative: farthest cavity voxel (any lateral position) apical of the mitral plane
  const N=20; let Vtrue=0,Vtrue1=0,Vell=0,Vcirc=0,Vslices=0; const dz=Lax/N;
  for(let k=0;k<N;k++){ const c=at(F.mitralC,ax,(k+0.5)*dz); let area=0,area1=0; for(let a=-45;a<=45;a+=1) for(let bb=-45;bb<=45;bb+=1){ const q=at(at(c,w1,a),u,bb); const l=lab(q); if(cav(l)) area++; if(cav1(l)) area1++; }
   const width=(d)=>{ let lo=0,hi=0; for(let t=0;t>-60;t-=0.5){ if(cav(lab(at(c,d,t)))) lo=t; else break; } for(let t=0;t<60;t+=0.5){ if(cav(lab(at(c,d,t)))) hi=t; else break; } return hi-lo+0.5; };
   const d1=width(w1), d2=width(w2); Vtrue+=area*dz; Vtrue1+=area1*dz; Vell+=Math.PI/4*d1*d2*dz; Vcirc+=Math.PI/4*((d1+d2)/2)**2*dz; }
  const planeAng=Math.acos(Math.min(1,Math.abs(dot(t4.pose.n,t2.pose.n))))*180/Math.PI;
  res[role]={Lax:+Lax.toFixed(1), len3d:+F.length.toFixed(1), lenA4C:+t4.metrics.lenMm.toFixed(1), lenA2C:+t2.metrics.lenMm.toFixed(1), planeAng:+planeAng.toFixed(0), V_slices_true_ml:+(Vtrue/1000).toFixed(1), V_slices_label1_ml:+(Vtrue1/1000).toFixed(1), V_ellipse_2diam_ml:+(Vell/1000).toFixed(1), V_circle_meandiam_ml:+(Vcirc/1000).toFixed(1)}; }
 const r=P.simpsonResult(); res.simpson={edv:+r.edv.toFixed(1),esv:+r.esv.toFixed(1),ef:+r.ef.toFixed(1),ref:{edv:+r.ref.edv.toFixed(1),esv:+r.ref.esv.toFixed(1),ef:+r.ref.ef.toFixed(1)}}; return res; });
console.log(JSON.stringify(out,null,1)); await b.close();
