// <SKYSTRIKE_FX_V1>
// ============================================================================
// SKYSTRIKE FX v1 — visual + performance enhancement pack.
// Injected INSIDE the game bundle (same module scope) so it can reuse the
// bundled (minified) THREE.js classes. See fx/inject.py (build) and fx/README.
// Systems: quality tiers + adaptive resolution, Gerstner/erosion ocean,
// planar reflections, atmospheric-scattering sky, volumetric-style clouds,
// PBR-ish material upgrades, emissive bloom, color grading, motion blur,
// screen-space fog/shafts, visibility culling, joystick feel, mobile layout.
// Every subsystem fails soft: on any error the game keeps running vanilla.
// ============================================================================
function SK_AA(){ try{ return !SK_Dev.isMobile; }catch(e){ return false; } }
function SK_clamp(v,a,b){ return v<a?a:(v>b?b:v); }
function SK_lerp(a,b,t){ return a+(b-a)*t; }
function SK_Log(){ try{ if(SK_Store.data.debug) console.log.apply(console,arguments); }catch(e){} }
function SK_Warn(){ try{ console.warn.apply(console,arguments); }catch(e){} }

// ---------- device detection (pure) ----------
const SK_Dev=(function(){
  let ua='', plat='', coarse=false, small=false, mem=0, cores=0, ios=false, android=false;
  try{
    ua=navigator.userAgent||''; plat=navigator.platform||'';
    coarse=window.matchMedia?window.matchMedia('(pointer: coarse)').matches:false;
    small=Math.min(window.screen.width||9999,window.screen.height||9999)<760;
    mem=navigator.deviceMemory||0; cores=navigator.hardwareConcurrency||0;
    ios=/iPad|iPhone|iPod/.test(ua)||(plat==='MacIntel'&&(navigator.maxTouchPoints||0)>1);
    android=/Android/.test(ua);
  }catch(e){}
  const isMobile=/Android|iPhone|iPad|iPod|Mobile/i.test(ua)||(coarse&&small)||ios||android;
  const weak=(mem>0&&mem<=3)||(cores>0&&cores<=4);
  return {ua:ua,isMobile:isMobile,ios:ios,android:android,coarse:coarse,mem:mem,cores:cores,weak:weak};
})();

// ---------- persistent settings (pure) ----------
const SK_STORE_KEY='skystrike-fx-v1';
const SK_DEFAULTS={mode:'auto',bloom:true,reflection:true,motion:true,fog:true,skyClouds:true,
  haptics:true,fps:true,sensitivity:1.15,deadzone:0.07,grade:'cinematic',debug:false,
  bloomOv:null,reflOv:null,fogOv:null,coverOv:null,expOv:null,
  preset:'balanced',pitchSens:1.0,rollSens:1.0,autoRudder:true,yawBtn:true};
const SK_Store={
  data:Object.assign({},SK_DEFAULTS),
  load:function(){
    try{
      const raw=localStorage.getItem(SK_STORE_KEY);
      if(raw){ const p=JSON.parse(raw); for(const k in SK_DEFAULTS){ if(p[k]!==undefined) this.data[k]=p[k]; } }
    }catch(e){}
    // sanitize
    const d=this.data;
    if(['auto','high','medium','low'].indexOf(d.mode)<0) d.mode='auto';
    if(['cinematic','natural','vivid'].indexOf(d.grade)<0) d.grade='cinematic';
    d.sensitivity=SK_clamp(+d.sensitivity||1.15,0.5,2);
    d.deadzone=SK_clamp(+d.deadzone||0,0,0.25);
    if(['smooth','balanced','aggressive'].indexOf(d.preset)<0) d.preset='balanced';
    d.pitchSens=SK_clamp(+d.pitchSens||1,0.5,2);
    d.rollSens=SK_clamp(+d.rollSens||1,0.5,2);
    for(const k of ['bloomOv','reflOv','fogOv','coverOv','expOv']){ if(d[k]!==null&&isNaN(+d[k])) d[k]=null; }
    return this.data;
  },
  save:function(){ try{ localStorage.setItem(SK_STORE_KEY,JSON.stringify(this.data)); }catch(e){} },
  set:function(k,v){ this.data[k]=v; this.save(); }
};
SK_Store.load();

// ---------- quality tiers ----------
const SK_T={
  high:  {dpr:2.0,scaleMin:0.70,target:55,oceanSeg:200,skyOct:4,oceanOct:3,clouds:44,cloudScale:1.0,
    particles:1.0,bloom:true, bloomRes:2, bloomGain:0.70,motion:true, motionMax:0.32,
    reflection:true, reflRes:512,reflEvery:1,fog:true, fogAmt:0.55,sunAmt:0.70,env:true,normal:true,
    spec:true,details:true,nav:true,hudFps:60,hudDpr:2,samples:4,deck:1.0,erode:2.4,cover:0.42},
  medium:{dpr:1.5,scaleMin:0.62,target:45,oceanSeg:140,skyOct:2,oceanOct:2,clouds:24,cloudScale:0.85,
    particles:0.6,bloom:true, bloomRes:4, bloomGain:0.60,motion:true, motionMax:0.22,
    reflection:true, reflRes:256,reflEvery:3,fog:true, fogAmt:0.42,sunAmt:0.50,env:true,normal:true,
    spec:true,details:true,nav:true,hudFps:45,hudDpr:1.5,samples:4,deck:0.5,erode:2.0,cover:0.38},
  low:   {dpr:1.0,scaleMin:0.55,target:30,oceanSeg:96, skyOct:1,oceanOct:1,clouds:12,cloudScale:0.70,
    particles:0.35,bloom:true, bloomRes:4, bloomGain:0.50,motion:true, motionMax:0.15,
    reflection:false,reflRes:128,reflEvery:99,fog:true, fogAmt:0.30,sunAmt:0.30,env:false,normal:false,
    spec:false,details:false,nav:false,hudFps:30,hudDpr:1,samples:0,deck:0.35,erode:1.4,cover:0.25}
};
const SK_GRADES={
  cinematic:{exposure:1.06,sat:1.12,contrast:1.06,vig:0.42},
  natural:  {exposure:1.00,sat:1.00,contrast:1.00,vig:0.25},
  vivid:    {exposure:1.03,sat:1.28,contrast:1.08,vig:0.30}
};
const SK_Q={
  tier:'high',scale:1,ema:1/60,fps:60,t:0,upT:0,_ok:false,postOff:false,
  resolve:function(){
    const m=SK_Store.data.mode;
    if(m==='high'||m==='medium'||m==='low') return m;
    if(SK_Dev.isMobile) return SK_Dev.weak?'low':'medium';
    return 'high';
  },
  ensure:function(){ if(!this._ok){ this.tier=this.resolve(); this._ok=true; } return this.tier; },
  T:function(){ return SK_T[this.tier]||SK_T.high; },
  eff:function(name){
    if((name==='bloom'||name==='motion'||name==='fog')&&this.postOff) return false;
    const T=this.T(); return !!SK_Store.data[name]&&!!T[name];
  },
  postNeeded:function(){ return this.eff('bloom')||this.eff('motion')||this.eff('fog'); },
  setTier:function(t){ this.tier=t; this._ok=true; this.scale=1; this.ema=1/60; this.t=0; this.postOff=false; }
};
// visual effect value: user slider override, else tier default
function SK_EffVal(name){
  try{
    const st=SK_Store.data, T=SK_Q.T();
    if(name==='bloom') return (typeof st.bloomOv==='number')?st.bloomOv:T.bloomGain;
    if(name==='refl') return (typeof st.reflOv==='number')?st.reflOv:0.68;
    if(name==='fog') return (typeof st.fogOv==='number')?st.fogOv:T.fogAmt;
    if(name==='cover') return (typeof st.coverOv==='number')?st.coverOv:T.cover;
    if(name==='exp') return (typeof st.expOv==='number')?st.expOv:1;
  }catch(e){}
  return 0;
}
// performance sampler (called every frame with real dt)
function SK_PerfSample(dt){
  const Q=SK_Q; if(!(dt>0)) return;
  Q.ema+=(Math.min(dt,0.25)-Q.ema)*0.05; Q.t+=dt;
  if(Q.t<2) return; Q.t=0;
  const fps=1/Math.max(Q.ema,1e-4); Q.fps=fps;
  try{ SK_UI.fpsTick(fps); }catch(e){}
  if(SK_Store.data.mode!=='auto') return;
  const g=SK_State.game; if(!g||!g.running||g.paused) return;
  const T=Q.T();
  if(fps<T.target-7){
    Q.upT=0;
    if(Q.scale>T.scaleMin+0.01){ Q.scale=Math.max(T.scaleMin,Q.scale-0.12); SK_Sizes.apply(g); SK_Log('fx: scale down',Q.scale.toFixed(2),fps.toFixed(0)); }
    else if(Q.tier==='high'){ SK_ApplyTier('medium','auto-degrade'); }
    else if(Q.tier==='medium'){ SK_ApplyTier('low','auto-degrade'); }
    else if(!Q.postOff){ Q.postOff=true; SK_Log('fx: post off (last resort)'); }
  }else if(fps>T.target+14&&(Q.scale<1||Q.postOff)){
    if(Q.postOff){ Q.postOff=false; SK_Log('fx: post back on'); }
    Q.upT+=2;
    if(Q.upT>=8){ Q.upT=0; Q.scale=Math.min(1,Q.scale+0.08); SK_Sizes.apply(g); SK_Log('fx: scale up',Q.scale.toFixed(2)); }
  }else Q.upT=0;
}

// ---------- global FX state (per game session) ----------
const SK_State={game:null,post:null,refl:null,flags:{},prevQuat:null,prevMissiles:0,prevFlares:6,prevPhase:'',
  prevDamage:0,gunVibT:0};
function SK_Game(){ return SK_State.game; }

// ---------- procedural textures (canvas) ----------
// NOTE: uses bundled classes: jl=CanvasTexture, lx=CubeTexture, ce=Color
function SK_MakeCanvas(w,h){ const c=document.createElement('canvas'); c.width=w; c.height=h; return c; }
const SK_Tex={
  _normal:null,_spec:null,_env:null,_puff:null,_flat:null,_seeds:0,
  _rand:function(){ // deterministic-ish sequence per texture so builds are stable
    this._seeds=(this._seeds*1664525+1013904223)>>>0; return this._seeds/4294967296; },
  normal:function(){
    if(this._normal) return this._normal;
    const S=256,c=SK_MakeCanvas(S,S),x=c.getContext('2d'),img=x.createImageData(S,S),h=new Float32Array(S*S);
    for(let o=0;o<4;o++){ const g=4<<o,a=1/(1<<o);
      for(let j=0;j<S;j++) for(let i=0;i<S;i++){
        const fx=(i/S*g)%1,fy=(j/S*g)%1,ix=Math.floor(i/S*g)%g,iy=Math.floor(j/S*g)%g;
        const sx=fx*fx*(3-2*fx),sy=fy*fy*(3-2*fy);
        const r1=Math.sin(ix*12.9898+iy*78.233+o*37.7)*43758.5453,r2=Math.sin((ix+1)*12.9898+iy*78.233+o*37.7)*43758.5453;
        const r3=Math.sin(ix*12.9898+(iy+1)*78.233+o*37.7)*43758.5453,r4=Math.sin((ix+1)*12.9898+(iy+1)*78.233+o*37.7)*43758.5453;
        const v1=r1-Math.floor(r1),v2=r2-Math.floor(r2),v3=r3-Math.floor(r3),v4=r4-Math.floor(r4);
        h[j*S+i]+=((v1+(v2-v1)*sx)+((v3+(v4-v3)*sx)-(v1+(v2-v1)*sx))*sy)*a;
      }
    }
    for(let j=0;j<S;j++) for(let i=0;i<S;i++){
      const xm=h[j*S+((i-1+S)%S)],xp=h[j*S+((i+1)%S)],ym=h[((j-1+S)%S)*S+i],yp=h[((j+1)%S)*S+i];
      let nx=(xm-xp)*2.2,ny=(ym-yp)*2.2,nz=1; const il=1/Math.sqrt(nx*nx+ny*ny+nz*nz);
      const k=(j*S+i)*4; img.data[k]=(nx*il*0.5+0.5)*255; img.data[k+1]=(ny*il*0.5+0.5)*255; img.data[k+2]=(nz*il*0.5+0.5)*255; img.data[k+3]=255;
    }
    x.putImageData(img,0,0);
    const t=new jl(c); t.wrapS=t.wrapT=mp; this._normal=t; return t;
  },
  spec:function(){
    if(this._spec) return this._spec;
    const S=256,c=SK_MakeCanvas(S,S),x=c.getContext('2d'),img=x.createImageData(S,S);
    for(let j=0;j<S;j++) for(let i=0;i<S;i++){
      const u=i/S,v=j/S;
      let n=Math.sin(u*40.7)*Math.sin(v*33.3)*0.5+Math.sin(u*13.1+v*21.7)*0.3+Math.sin(u*5.3-v*7.9)*0.2;
      n=0.62+n*0.16+((i*7+j*13)%11)/11*0.06;
      // panel lines
      const px=Math.abs(((u*6)%1)-0.5),py=Math.abs(((v*6)%1)-0.5);
      if(px>0.485||py>0.485) n*=0.55;
      const k=(j*S+i)*4,g=SK_clamp(n,0,1)*255;
      img.data[k]=g*0.9; img.data[k+1]=g*0.95; img.data[k+2]=g; img.data[k+3]=255;
    }
    x.putImageData(img,0,0);
    const t=new jl(c); t.wrapS=t.wrapT=mp; this._spec=t; return t;
  },
  envCube:function(){
    if(this._env) return this._env;
    const S=64,faces=[];
    for(let f=0;f<6;f++){
      const c=SK_MakeCanvas(S,S),x=c.getContext('2d'),g=x.createLinearGradient(0,0,0,S);
      if(f===2){ g.addColorStop(0,'#2f6fd6'); g.addColorStop(1,'#9fc3ee'); }        // +Y sky
      else if(f===3){ g.addColorStop(0,'#0a2f52'); g.addColorStop(1,'#06182b'); }   // -Y sea
      else{ g.addColorStop(0,'#7fa8d8'); g.addColorStop(0.55,'#cfdcea'); g.addColorStop(0.56,'#274e75'); g.addColorStop(1,'#0d2c4b'); }
      x.fillStyle=g; x.fillRect(0,0,S,S);
      if(f!==2&&f!==3){ x.fillStyle='rgba(255,250,235,0.9)'; x.fillRect(S*0.62,S*0.30,3,3); }
      if(f===2){ const r=x.createRadialGradient(S*0.6,S*0.35,1,S*0.6,S*0.35,14);
        r.addColorStop(0,'rgba(255,252,240,1)'); r.addColorStop(1,'rgba(255,252,240,0)');
        x.fillStyle=r; x.fillRect(0,0,S,S); }
      faces.push(c);
    }
    const t=new lx(faces); t.colorSpace=kn; t.needsUpdate=true; this._env=t; return t;
  },
  puff:function(){
    // eroded cloud puff sprite (replaces the plain radial blobs)
    if(this._puff) return this._puff;
    const S=256,c=SK_MakeCanvas(S,S),x=c.getContext('2d');
    x.clearRect(0,0,S,S);
    for(let k=0;k<34;k++){
      const px=128+(this._rand()-0.5)*S*0.62,py=S*0.56+(this._rand()-0.5)*S*0.30,r=S*(0.07+this._rand()*0.13);
      const g=x.createRadialGradient(px,py,0,px,py,r);
      const shade=235+Math.floor(this._rand()*20);
      g.addColorStop(0,'rgba('+shade+','+(shade-4)+',255,0.50)');
      g.addColorStop(0.55,'rgba(240,244,250,0.22)');
      g.addColorStop(1,'rgba(240,244,250,0)');
      x.fillStyle=g; x.fillRect(0,0,S,S);
    }
    // erosion bite (destination-out blotches)
    x.globalCompositeOperation='destination-out';
    for(let k=0;k<26;k++){
      const px=128+(this._rand()-0.5)*S*0.7,py=S*0.55+(this._rand()-0.5)*S*0.36,r=S*(0.03+this._rand()*0.07);
      const g=x.createRadialGradient(px,py,0,px,py,r);
      g.addColorStop(0,'rgba(0,0,0,0.55)'); g.addColorStop(1,'rgba(0,0,0,0)');
      x.fillStyle=g; x.fillRect(0,0,S,S);
    }
    x.globalCompositeOperation='source-over';
    // sun-lit top / shaded bottom
    const lg=x.createLinearGradient(0,S*0.2,0,S*0.85);
    lg.addColorStop(0,'rgba(255,255,255,0.20)'); lg.addColorStop(0.55,'rgba(255,255,255,0)');
    lg.addColorStop(1,'rgba(120,140,165,0.18)');
    x.globalCompositeOperation='source-atop'; x.fillStyle=lg; x.fillRect(0,0,S,S);
    x.globalCompositeOperation='source-over';
    const t=new jl(c); t.colorSpace=kn; this._puff=t; return t;
  },
  flat:function(){
    if(this._flat) return this._flat;
    const c=SK_MakeCanvas(4,4),x=c.getContext('2d');
    x.fillStyle='#9fb8d8'; x.fillRect(0,0,4,4);
    this._flat=new jl(c); return this._flat;
  },
  camo:function(team){
    const key='_camo'+team;
    if(this[key]) return this[key];
    const W=512,H=256,c=SK_MakeCanvas(W,H),x=c.getContext('2d');
    const blue=team!=='red';
    const base=blue?'#8b9bb0':'#7a7f6a', tones=blue?['#6e7f95','#a7b4c6','#57667e']:['#5c6148','#8f9478','#4c4a3a'];
    x.fillStyle=base; x.fillRect(0,0,W,H);
    for(let k=0;k<46;k++){ // disruptive blobs
      const px=this._rand()*W,py=this._rand()*H,rx=20+this._rand()*70,ry=12+this._rand()*36,an=this._rand()*Math.PI;
      x.save(); x.translate(px,py); x.rotate(an);
      x.fillStyle=tones[(this._rand()*tones.length)|0]; x.globalAlpha=0.85;
      x.beginPath(); x.ellipse(0,0,rx,ry,0,0,Math.PI*2); x.fill(); x.restore();
    }
    x.globalAlpha=1;
    x.strokeStyle='rgba(20,26,34,0.35)'; x.lineWidth=1; // panel lines
    for(let i=0;i<=8;i++){ x.beginPath(); x.moveTo(i*W/8,0); x.lineTo(i*W/8,H); x.stroke(); }
    for(let j=0;j<=4;j++){ x.beginPath(); x.moveTo(0,j*H/4); x.lineTo(W,j*H/4); x.stroke(); }
    x.fillStyle='rgba(25,30,38,0.5)'; // rivets
    for(let i=0;i<W;i+=16) for(let j=0;j<H;j+=32){ if(((i+j)>>4)%2) x.fillRect(i,j,1.6,1.6); }
    for(let k=0;k<40;k++){ // exhaust grime streaks toward tail (+x)
      const py=this._rand()*H,px=W*0.55+this._rand()*W*0.4,l=20+this._rand()*60;
      const g=x.createLinearGradient(px,0,px+l,0);
      g.addColorStop(0,'rgba(15,15,18,0.28)'); g.addColorStop(1,'rgba(15,15,18,0)');
      x.fillStyle=g; x.fillRect(px,py-1.5,l,3);
    }
    // tail band + nose art stripe
    x.fillStyle=blue?'rgba(30,60,120,0.85)':'rgba(140,40,30,0.85)';
    x.fillRect(W*0.86,0,W*0.05,H); x.fillRect(0,H*0.44,W*0.10,H*0.12);
    x.fillStyle='rgba(235,238,242,0.9)'; x.font='bold 26px sans-serif'; x.textAlign='center';
    x.fillText(blue?'07':'13',W*0.30,H*0.62);
    const tx=new jl(c); tx.colorSpace=kn; tx.wrapS=tx.wrapT=mp; this[key]=tx; return tx;
  },
  gunmetal:function(){
    if(this._gun) return this._gun;
    const S=256,c=SK_MakeCanvas(S,S),x=c.getContext('2d');
    x.fillStyle='#2b2e33'; x.fillRect(0,0,S,S);
    for(let j=0;j<S;j+=2){ // brushed streaks
      const v=30+Math.sin(j*1.7)*10+((j*37)%13);
      x.fillStyle='rgba('+(v|0)+','+((v+4)|0)+','+((v+9)|0)+',0.55)'; x.fillRect(0,j,S,1);
    }
    x.strokeStyle='rgba(0,0,0,0.5)'; x.lineWidth=2;
    for(let i=0;i<=4;i++){ x.beginPath(); x.moveTo(i*S/4,0); x.lineTo(i*S/4,S); x.stroke(); }
    for(let k=0;k<26;k++){ // heat tint blotches
      const px=this._rand()*S,py=this._rand()*S,r=8+this._rand()*22;
      const g=x.createRadialGradient(px,py,0,px,py,r);
      g.addColorStop(0,'rgba(90,70,120,0.20)'); g.addColorStop(1,'rgba(90,70,120,0)');
      x.fillStyle=g; x.fillRect(px-r,py-r,r*2,r*2);
    }
    const tx=new jl(c); tx.colorSpace=kn; tx.wrapS=tx.wrapT=mp; this._gun=tx; return tx;
  },
  hull:function(){
    if(this._hull) return this._hull;
    const W=512,H=256,c=SK_MakeCanvas(W,H),x=c.getContext('2d');
    x.fillStyle='#7c858f'; x.fillRect(0,0,W,H);
    for(let k=0;k<3000;k++){ // plate noise
      x.fillStyle=this._rand()>0.5?'rgba(255,255,255,0.05)':'rgba(0,0,0,0.07)';
      x.fillRect(this._rand()*W,this._rand()*H,3,3);
    }
    x.strokeStyle='rgba(30,36,42,0.4)'; x.lineWidth=1; // hull plates
    for(let i=0;i<=10;i++){ x.beginPath(); x.moveTo(i*W/10,0); x.lineTo(i*W/10,H); x.stroke(); }
    for(let j=0;j<=4;j++){ x.beginPath(); x.moveTo(0,j*H/4); x.lineTo(W,j*H/4); x.stroke(); }
    for(let k=0;k<34;k++){ // rust streaks bleeding down
      const px=this._rand()*W,py=this._rand()*H*0.5,l=20+this._rand()*90,w=2+this._rand()*5;
      const g=x.createLinearGradient(0,py,0,py+l);
      g.addColorStop(0,'rgba(122,66,32,0.45)'); g.addColorStop(1,'rgba(122,66,32,0)');
      x.fillStyle=g; x.fillRect(px,py,w,l);
    }
    const wg=x.createLinearGradient(0,H*0.78,0,H); // waterline grime
    wg.addColorStop(0,'rgba(20,30,36,0)'); wg.addColorStop(1,'rgba(20,30,36,0.75)');
    x.fillStyle=wg; x.fillRect(0,H*0.78,W,H*0.22);
    const tx=new jl(c); tx.colorSpace=kn; tx.wrapS=tx.wrapT=mp; this._hull=tx; return tx;
  },
  smoke:function(){
    if(this._smoke) return this._smoke;
    const S=128,c=SK_MakeCanvas(S,S),x=c.getContext('2d');
    const g=x.createRadialGradient(S/2,S/2,0,S/2,S/2,S/2);
    g.addColorStop(0,'rgba(255,255,255,0.85)'); g.addColorStop(0.5,'rgba(255,255,255,0.38)');
    g.addColorStop(1,'rgba(255,255,255,0)');
    x.fillStyle=g; x.fillRect(0,0,S,S);
    x.globalCompositeOperation='destination-out'; // erode into cauliflower puffs
    for(let k=0;k<22;k++){
      const px=S/2+(this._rand()-0.5)*S*0.8,py=S/2+(this._rand()-0.5)*S*0.8,r=S*(0.05+this._rand()*0.12);
      const e=x.createRadialGradient(px,py,0,px,py,r);
      e.addColorStop(0,'rgba(0,0,0,0.5)'); e.addColorStop(1,'rgba(0,0,0,0)');
      x.fillStyle=e; x.fillRect(0,0,S,S);
    }
    x.globalCompositeOperation='source-over';
    this._smoke=new jl(c); return this._smoke;
  }
};

// ============================================================================
// GLSL library + replacement shaders (GLSL1 style, converted by three)
// ============================================================================
const SK_GLSL_NOISE=[
'float SK_hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }',
'float SK_noise(vec2 p){',
'  vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);',
'  return mix(mix(SK_hash(i),SK_hash(i+vec2(1.0,0.0)),f.x),',
'             mix(SK_hash(i+vec2(0.0,1.0)),SK_hash(i+vec2(1.0,1.0)),f.x), f.y);',
'}',
'float SK_fbm(vec2 p){',
'  float v = 0.0; float a = 0.5;',
'  for(int i=0;i<__OCT__;i++){ v += a*SK_noise(p); p = p*2.03 + vec2(17.3,9.1); a *= 0.5; }',
'  return v;',
'}'
].join('\n');
function SK_NoiseGLSL(oct){ return SK_GLSL_NOISE.replace(/__OCT__/g,String(Math.max(1,oct|0))); }

// ---------- ocean vertex: original 4 gameplay waves + reflection varying ----------
function SK_OceanVert(){
return [
'uniform float uTime;',
'uniform mat4 uReflMatrix;',
'varying vec3 vWorldPos;',
'varying vec3 vNormal;',
'varying float vHeight;',
'varying vec4 vRefl;',
'#include <fog_pars_vertex>',
'',
'// 4 directional waves (dir.x, dir.y, wavelength, amplitude) — matches y3()',
'const vec4 W0 = vec4(1.0, 0.25, 70.0, 0.75);',
'const vec4 W1 = vec4(-0.6, 0.8, 38.0, 0.45);',
'const vec4 W2 = vec4(0.3, -0.9, 19.0, 0.25);',
'const vec4 W3 = vec4(0.85, 0.55, 9.5, 0.12);',
'',
'void waveSum(vec2 p, float t, out float h, out vec2 grad){',
'  h = 0.0; grad = vec2(0.0);',
'  vec4 ws[4]; ws[0]=W0; ws[1]=W1; ws[2]=W2; ws[3]=W3;',
'  for(int i=0;i<4;i++){',
'    vec2 d = normalize(ws[i].xy);',
'    float k = 6.28318 / ws[i].z;',
'    float w = sqrt(9.81 * k);',
'    float ph = dot(d,p)*k + t*w;',
'    h += ws[i].w * sin(ph);',
'    grad += d * (ws[i].w * k * cos(ph));',
'  }',
'}',
'',
'void main(){',
'  vec4 wp = modelMatrix * vec4(position,1.0);',
'  float h; vec2 g;',
'  waveSum(wp.xz, uTime, h, g);',
'  wp.y += h;',
'  vHeight = h;',
'  vNormal = normalize(vec3(-g.x,1.0,-g.y));',
'  vWorldPos = wp.xyz;',
'  vRefl = uReflMatrix * wp;',
'  vec4 mvPosition = viewMatrix * wp;',
'  gl_Position = projectionMatrix * mvPosition;',
'  #include <fog_vertex>',
'}',
''
].join('\n');
}

// ---------- ocean fragment: erosion normals + planar reflection + glitter ----------
function SK_OceanFrag(oct,erode){
return [
'uniform vec3 uSunDir;',
'uniform vec3 uDeep;',
'uniform vec3 uShallow;',
'uniform vec3 uSky;',
'uniform vec3 uHorizon;',
'uniform float uTime;',
'uniform sampler2D uReflTex;',
'uniform float uReflStrength;',
'uniform float uErode;',
'varying vec3 vWorldPos;',
'varying vec3 vNormal;',
'varying float vHeight;',
'varying vec4 vRefl;',
'#include <fog_pars_fragment>',
'',
SK_NoiseGLSL(oct),
'',
'void main(){',
'  vec3 V = normalize(cameraPosition - vWorldPos);',
'  float dist = length(cameraPosition - vWorldPos);',
'  // erosion-detail normals (fbm gradient), faded with distance',
'  vec2 epp = vWorldPos.xz*0.055 + vec2(uTime*0.05, uTime*0.037);',
'  float e0 = SK_fbm(epp);',
'  float ex = SK_fbm(epp + vec2(0.22,0.0));',
'  float ez = SK_fbm(epp + vec2(0.0,0.22));',
'  float efade = clamp(1.0 - dist/2200.0, 0.0, 1.0);',
'  float sw0 = SK_fbm(vWorldPos.xz*0.006 + vec2(uTime*0.016, -uTime*0.011));',
'  float swx = SK_fbm(vWorldPos.xz*0.006 + vec2(0.22,0.0) + vec2(uTime*0.016, -uTime*0.011));',
'  float swz = SK_fbm(vWorldPos.xz*0.006 + vec2(0.0,0.22) + vec2(uTime*0.016, -uTime*0.011));',
'  vec3 N = normalize(vNormal + vec3((e0-ex)*uErode*efade + (sw0-swx)*1.6, 0.0, (e0-ez)*uErode*efade + (sw0-swz)*1.6));',
'  // fine ripples',
'  float r1 = sin(vWorldPos.x*0.9 + vWorldPos.z*0.4 + uTime*2.1);',
'  float r2 = sin(vWorldPos.x*-0.5 + vWorldPos.z*1.1 + uTime*1.7);',
'  float r3 = sin(vWorldPos.x*2.3 - vWorldPos.z*1.7 + uTime*2.9);',
'  float r4 = sin(vWorldPos.x*-1.9 - vWorldPos.z*2.6 + uTime*2.4);',
'  float detail = clamp(1.0 - dist/1500.0, 0.0, 1.0)*0.08;',
'  N = normalize(N + vec3(r1*detail + r3*detail*0.4, 0.0, r2*detail + r4*detail*0.4));',
'  float ndv = max(dot(N,V),0.0);',
'  float fres = 0.03 + 0.97*pow(1.0-ndv,5.0);',
'  vec3 R = reflect(-V,N);',
'  vec3 skyRefl = mix(uHorizon, uSky, clamp(R.y*1.6,0.0,1.0));',
'  if(uReflStrength > 0.001){',
'    vec2 puv = vRefl.xy / max(vRefl.w, 1e-4);',
'    puv += N.xz*0.06;',
'    puv = clamp(puv, vec2(0.002), vec2(0.998));',
'    vec3 prefl = texture2D(uReflTex, puv).rgb;',
'    float rup = smoothstep(-0.05,0.35,R.y);',
'    skyRefl = mix(skyRefl, prefl, clamp(uReflStrength*rup,0.0,0.85));',
'  }',
'  float crest = clamp(vHeight*0.5+0.5, 0.0, 1.0);',
'  vec3 base = mix(uDeep,uShallow, crest*0.6 + 0.1*SK_noise(vWorldPos.xz*0.02+uTime*0.05));',
'  float sss = pow(max(dot(V,-uSunDir),0.0),3.0)*crest*0.3;',
'  base += uShallow*sss;',
'  vec3 col = mix(base, skyRefl, clamp(fres*0.9,0.0,1.0));',
'  vec3 H = normalize(uSunDir+V);',
'  float ndh = max(dot(N,H),0.0);',
'  float spec = pow(ndh,600.0)*2.5 + pow(ndh,60.0)*0.35;',
'  spec *= 0.7+0.6*e0;',
'  float glitN = SK_hash(floor(vWorldPos.xz*3.0) + floor(uTime*3.0));',
'  float toward = pow(max(dot(normalize(vec3(-V.x,0.0,-V.z)), normalize(vec3(uSunDir.x,0.0,uSunDir.z))),0.0),2.0);',
'  spec += step(0.985,glitN)*pow(ndh,24.0)*3.0*(0.4+0.6*toward)*clamp(1.0-dist/1800.0,0.0,1.0);',
'  col += vec3(1.0,0.96,0.88)*spec;',
'  float foamN = SK_fbm(vWorldPos.xz*0.13 + vec2(uTime*0.22,-uTime*0.13));',
'  float foam = smoothstep(0.55,1.15,vHeight)*smoothstep(0.32,0.75,foamN)*clamp(1.0-dist/2500.0,0.0,1.0);',
'  float streak = SK_noise(vec2(vWorldPos.x*0.05+uTime*0.10, vWorldPos.z*0.45));',
'  foam += smoothstep(0.72,0.95,streak)*0.20*clamp(1.0-dist/2000.0,0.0,1.0);',
'  col = mix(col, vec3(0.92,0.95,0.97), clamp(foam,0.0,1.0)*0.7);',
'  gl_FragColor = vec4(col,1.0);',
'  #include <fog_fragment>',
'  #include <tonemapping_fragment>',
'  #include <colorspace_fragment>',
'}',
''
].join('\n');
}

// ---------- sky fragment: atmospheric scattering + procedural clouds ----------
function SK_SkyFrag(oct){
return [
'uniform vec3 uSunDir;',
'uniform vec3 uZenith;',
'uniform vec3 uHorizon;',
'uniform float uTime;',
'uniform float uCover;',
'uniform float uL2;',
'uniform float uCirrus;',
'varying vec3 vDir;',
'',
SK_NoiseGLSL(Math.max(1,oct|0)),
'',
'void main(){',
'  vec3 d = normalize(vDir);',
'  float y = max(d.y, 0.0);',
'  vec3 col = mix(uHorizon, uZenith, pow(y,0.55));',
'  col = mix(col, vec3(0.93,0.95,0.98), smoothstep(0.08,0.0,abs(d.y))*0.5);',
'  float s = dot(d, uSunDir);',
'  float mie = pow(max(s,0.0),24.0)*0.55 + pow(max(s,0.0),6.0)*0.18;',
'  col += vec3(1.0,0.90,0.75)*mie;',
'  float disc = smoothstep(0.99935,0.99985,s);',
'  col += vec3(1.0,0.95,0.85)*disc*3.5;',
'  if(d.y > 0.015 && uCover > 0.001){',
'    vec2 cuv = d.xz/(d.y+0.18);',
'    float fade = smoothstep(0.015,0.20,d.y);',
'    if(uCirrus > 0.5){',
'      float cir = SK_fbm(vec2(cuv.x*1.8 + uTime*0.020, cuv.y*5.5 - uTime*0.006));',
'      float band = smoothstep(0.10,0.35,d.y)*(1.0-smoothstep(0.50,0.85,d.y));',
'      float cirr = smoothstep(0.58,0.80,cir)*band*fade;',
'      col = mix(col, vec3(0.96,0.97,1.0), cirr*0.40);',
'    }',
'    if(uL2 > 0.5){',
'      vec2 cuv2 = d.xz/(d.y+0.35);',
'      float cl2 = SK_fbm(cuv2*3.0 + vec2(uTime*0.016,-uTime*0.011));',
'      float thin = smoothstep(0.55,0.85,cl2)*fade;',
'      thin *= 0.35 + 0.65*smoothstep(1.0-uCover-0.45, 1.0-uCover+0.45, SK_fbm(cuv*0.7 - vec2(uTime*0.006,0.0)));',
'      col = mix(col, vec3(1.02,1.00,0.97), thin*0.55);',
'    }',
'    float cl = SK_fbm(cuv*1.35 + vec2(uTime*0.008,uTime*0.005));',
'    float cover = smoothstep(1.0-uCover-0.28, 1.0-uCover+0.38, cl);',
'    float shade = SK_fbm(cuv*2.7 + vec2(4.7,1.3) - vec2(uTime*0.010,0.0));',
'    vec3 cloudCol = mix(vec3(0.66,0.69,0.76), vec3(1.08,1.05,1.00), shade);',
'    cloudCol += vec3(1.0,0.90,0.75)*pow(max(s,0.0),8.0)*0.45*cover;',
'    cloudCol += vec3(0.45,0.55,0.70)*(1.0-shade)*cover*0.35;',
'    col = mix(col, cloudCol, cover*fade*0.94);',
'  }',
'  if(d.y < 0.0) col = mix(uHorizon, vec3(0.93,0.95,0.98), 0.45);',
'  col += (SK_hash(gl_FragCoord.xy)-0.5)*0.008;',
'  gl_FragColor = vec4(col,1.0);',
'  #include <tonemapping_fragment>',
'  #include <colorspace_fragment>',
'}',
''
].join('\n');
}

// sky vertex (same as stock: push to far plane)
function SK_SkyVert(){
return [
'varying vec3 vDir;',
'void main(){',
'  vec4 wp = modelMatrix * vec4(position,1.0);',
'  vDir = normalize(wp.xyz - cameraPosition);',
'  vec4 mv = viewMatrix * wp;',
'  gl_Position = projectionMatrix * mv;',
'  gl_Position.z = gl_Position.w * 0.99999;',
'}',
''
].join('\n');
}

// ---------- post-processing shaders ----------
function SK_PostVert(){
return [
'varying vec2 vUv;',
'void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
''
].join('\n');
}
function SK_BrightFrag(){
return [
'uniform sampler2D uTex;',
'uniform float uThresh;',
'uniform float uGain;',
'varying vec2 vUv;',
'void main(){',
'  vec3 c = texture2D(uTex, vUv).rgb;',
'  float l = dot(c, vec3(0.299,0.587,0.114));',
'  float b = smoothstep(uThresh, uThresh+0.35, l);',
'  gl_FragColor = vec4(c*b*uGain, 1.0);',
'}',
''
].join('\n');
}
function SK_BlurFrag(){
return [
'uniform sampler2D uTex;',
'uniform vec2 uDir;',
'varying vec2 vUv;',
'void main(){',
'  vec3 c = texture2D(uTex,vUv).rgb*0.227;',
'  vec2 o1 = uDir*1.384; vec2 o2 = uDir*3.230;',
'  c += texture2D(uTex,vUv+o1).rgb*0.316 + texture2D(uTex,vUv-o1).rgb*0.316;',
'  c += texture2D(uTex,vUv+o2).rgb*0.0703 + texture2D(uTex,vUv-o2).rgb*0.0703;',
'  gl_FragColor = vec4(c,1.0);',
'}',
''
].join('\n');
}
function SK_CompFrag(){
return [
'uniform sampler2D uScene;',
'uniform sampler2D uBloom;',
'uniform float uBloomAmt;',
'uniform sampler2D uPrev;',
'uniform float uMotionAmt;',
'uniform float uFogAmt;',
'uniform vec3 uFogColor;',
'uniform float uHorizon;',
'uniform vec2 uSunUV;',
'uniform float uSunAmt;',
'uniform float uAspect;',
'uniform float uTime;',
'varying vec2 vUv;',
'float SK_hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }',
'float SK_noise(vec2 p){',
'  vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);',
'  return mix(mix(SK_hash(i),SK_hash(i+vec2(1.0,0.0)),f.x),',
'             mix(SK_hash(i+vec2(0.0,1.0)),SK_hash(i+vec2(1.0,1.0)),f.x), f.y);',
'}',
'void main(){',
'  vec3 col = texture2D(uScene, vUv).rgb;',
'  col += texture2D(uBloom, vUv).rgb * uBloomAmt;',
'  if(uMotionAmt > 0.001){',
'    vec3 prv = texture2D(uPrev, vUv).rgb;',
'    col = mix(col, prv, uMotionAmt);',
'  }',
'  if(uFogAmt > 0.001){',
'    float below = 1.0 - smoothstep(uHorizon-0.05, uHorizon+0.35, vUv.y);',
'    float nz = SK_noise(vUv*vec2(160.0,90.0) + vec2(uTime*0.15,uTime*0.11));',
'    float f = clamp(below*0.55 + (1.0-below)*0.08, 0.0, 1.0) * uFogAmt;',
'    f *= 0.75 + 0.5*nz;',
'    col = mix(col, uFogColor, clamp(f,0.0,0.85));',
'    vec2 dd = (vUv - uSunUV)*vec2(uAspect,1.0);',
'    float g = exp(-dot(dd,dd)*9.0) * uSunAmt;',
'    col += uFogColor * g * 0.35;',
'  }',
'  gl_FragColor = vec4(col,1.0);',
'}',
''
].join('\n');
}
function SK_CopyFrag(){
return [
'uniform sampler2D uTex;',
'uniform float uExposure;',
'uniform float uSat;',
'uniform float uContrast;',
'uniform float uVig;',
'uniform float uTime;',
'uniform vec2 uRes;',
'varying vec2 vUv;',
'void main(){',
'  vec3 c = texture2D(uTex, vUv).rgb;',
'  c *= uExposure;',
'  float l = dot(c, vec3(0.299,0.587,0.114));',
'  c = mix(vec3(l), c, uSat);',
'  c = (c-0.5)*uContrast+0.5;',
'  vec2 q = vUv-0.5;',
'  c *= clamp(1.0 - dot(q,q)*uVig, 0.0, 1.0);',
'  float dth = fract(sin(dot(vUv*uRes + uTime*60.0, vec2(12.9898,78.233)))*43758.5453);',
'  c += (dth-0.5)*(1.5/255.0);',
'  gl_FragColor = vec4(c,1.0);',
'  #include <tonemapping_fragment>',
'  #include <colorspace_fragment>',
'}',
''
].join('\n');
}

// ============================================================================
// OCEAN — retile geometry + install erosion/reflection shaders
// ============================================================================
const SK_Ocean={seg:200,oct:3};
function SK_OceanApply(game){
  try{
    SK_Q.ensure();
    const T=SK_Q.T(), oc=game.ocean; if(!oc||!oc.mesh) return;
    const mesh=oc.mesh;
    // 1) geometry density per tier
    if(mesh.geometry){ try{ mesh.geometry.dispose(); }catch(e){} }
    const n=T.oceanSeg;
    const geo=new La(24e3,24e3,n,n); geo.rotateX(-Math.PI/2);
    mesh.geometry=geo;
    const step=24e3/n;
    // 2) shaders + uniforms (keep y3-matched vertex waves)
    const mat=mesh.material;
    try{
      mat.vertexShader=SK_OceanVert();
      mat.fragmentShader=SK_OceanFrag(T.oceanOct,T.erode);
      mat.uniforms.uReflMatrix=mat.uniforms.uReflMatrix||{value:new Re()};
      mat.uniforms.uReflTex=mat.uniforms.uReflTex||{value:SK_Tex.flat()};
      mat.uniforms.uReflStrength=mat.uniforms.uReflStrength||{value:0};
      mat.uniforms.uErode=mat.uniforms.uErode||{value:T.erode};
      mat.uniforms.uReflMatrix.value.identity();
      mat.uniforms.uErode.value=T.erode;
      mat.needsUpdate=true;
    }catch(e){ SK_Warn('fx: ocean shader install failed',e); }
    // 3) follow-camera update with correct snap step
    const uni=mat.uniforms;
    oc.update=function(d,mx,mz){
      try{ uni.uTime.value=d; }catch(e){}
      mesh.position.x=Math.round(mx/step)*step;
      mesh.position.z=Math.round(mz/step)*step;
    };
    SK_State.flags.ocean=true;
  }catch(e){ SK_Warn('fx: ocean upgrade failed',e); }
}

// ============================================================================
// SKY — atmospheric scattering + procedural cloud deck
// ============================================================================
function SK_SkyApply(game){
  try{
    SK_Q.ensure();
    const T=SK_Q.T(); if(!game.sky||!game.sky.material) return;
    const mat=game.sky.material;
    mat.vertexShader=SK_SkyVert();
    mat.fragmentShader=SK_SkyFrag(Math.max(1,T.skyOct));
    mat.uniforms.uTime=mat.uniforms.uTime||{value:0};
    mat.uniforms.uCover=mat.uniforms.uCover||{value:0.4};
    mat.uniforms.uL2=mat.uniforms.uL2||{value:0};
    mat.uniforms.uCirrus=mat.uniforms.uCirrus||{value:0};
    mat.uniforms.uCover.value=SK_Store.data.skyClouds?SK_EffVal('cover'):0;
    mat.uniforms.uL2.value=(T.skyOct>=2&&SK_Store.data.skyClouds)?1:0;
    mat.uniforms.uCirrus.value=(T.skyOct>=4&&SK_Store.data.skyClouds)?1:0;
    mat.needsUpdate=true;
    SK_State.flags.sky=true;
  }catch(e){ SK_Warn('fx: sky upgrade failed',e); }
}

// ============================================================================
// CLOUDS — eroded billboards, tiered counts, distance-culled
// ============================================================================
const SK_Clouds={group:null};
function SK_CloudsMake(count){
  SK_Q.ensure();
  const T=SK_Q.T();
  const group=new wi();
  let texA,texB;
  try{ texA=new Ku({map:SK_Tex.puff(),transparent:true,depthWrite:false,opacity:0.92,fog:true}); }
  catch(e){ texA=new Ku({transparent:true,depthWrite:false,opacity:0.9,fog:true}); }
  try{ texB=new Ku({map:SK_Tex.puff(),transparent:true,depthWrite:false,opacity:0.6,fog:true,color:15266040}); }
  catch(e){ texB=new Ku({transparent:true,depthWrite:false,opacity:0.6,fog:true,color:15266040}); }
  const max=SK_T.high.clouds;
  for(let i=0;i<max;i++){
    const s=new vx(i%3===0?texB:texA);
    const r=1500+Math.random()*9e3, a=Math.random()*Math.PI*2, m=(500+Math.random()*900)*T.cloudScale;
    s.position.set(Math.cos(a)*r, 650+Math.random()*1100, Math.sin(a)*r);
    s.scale.set(m, m*(0.3+Math.random()*0.2), 1);
    s.userData.SK_tierOk=i<T.clouds;
    s.visible=s.userData.SK_tierOk;
    group.add(s);
  }
  try{
    const texH=new Ku({map:SK_Tex.smoke(),transparent:true,depthWrite:false,opacity:0.32,fog:true,color:16640805});
    const wantHi=(SK_Q.tier==='high')?12:0;
    for(let i=0;i<12;i++){
      const s=new vx(texH);
      const r=8000+Math.random()*8000, a=Math.random()*Math.PI*2, m=2600+Math.random()*2600;
      s.position.set(Math.cos(a)*r, 2800+Math.random()*1400, Math.sin(a)*r);
      s.scale.set(m, m*(0.10+Math.random()*0.08), 1);
      s.userData.SK_hi=true;
      s.userData.SK_tierOk=i<wantHi;
      s.visible=s.userData.SK_tierOk;
      group.add(s);
    }
  }catch(e){ SK_Warn('fx: hi clouds skipped',e); }
  SK_Clouds.group=group;
  SK_State.flags.clouds=true;
  return group;
}
function SK_CloudsApplyTier(){
  try{
    SK_Q.ensure();
    const T=SK_Q.T(), g=SK_Clouds.group; if(!g) return;
    for(let i=0;i<g.children.length;i++){
      const s=g.children[i];
      s.userData.SK_tierOk=s.userData.SK_hi?(SK_Q.tier==='high'):i<T.clouds;
      if(!s.userData.SK_tierOk) s.visible=false;
    }
  }catch(e){}
}

// ============================================================================
// JET GEOMETRY — tiered mesh density + extra details (merged, ~zero draw cost)
// Parameterized rebuild of stock e3(): same helpers (dm/Yn/fs/t3), same cache.
// ============================================================================
const SK_JetGeo={
  built:null, Cur:null,
  D:{ high:{lathe:30,sph:[24,16],noz:20,cone:14},
      medium:{lathe:24,sph:[20,12],noz:16,cone:12},
      low:{lathe:20,sph:[16,10],noz:14,cone:10} },
  setFromTier:function(){ SK_Q.ensure(); this.Cur=this.D[SK_Q.tier]||this.D.high; this.built=SK_Q.tier; }
};
function SK_BuildJetGeo(){
  const D=SK_JetGeo.Cur||SK_JetGeo.D.high;
  const s=[],t=[],n=[],a=[],o=[],c=[[0,8.6],[.28,7.6],[.55,6.2],[.85,4.4],[1.05,2.2],[1.12,0],[1.08,-2.5],[.95,-5],[.8,-6.8],[.6,-7.6],[0,-7.7]];
  for(const pair of c) o.push(new Ut(pair[0],pair[1]));
  const u=new dm(o,D.lathe); u.rotateX(-Math.PI/2); u.scale(1.25,.95,1);
  s.push(u); s.push(Yn(new Ne(1,.5,7),[0,.8,2]));
  s.push(Yn(new $i(.035,.035,1.3,6),[0,0,-8.9],[Math.PI/2,0,0])); // pitot tube
  const f=[[.9,-1.2],[6.8,3.2],[6.9,4.2],[3.2,4.8],[.9,5.2]];
  s.push(fs(f,.16,'xz')); s.push(fs(f,.16,'xz',!0));
  const dd=[[5.9,2.55],[6.8,3.2],[6.9,4.2],[5.9,4.3]];
  t.push(Yn(fs(dd,.2,'xz'),[0,.02,0])); t.push(Yn(fs(dd,.2,'xz',!0),[0,.02,0]));
  const mm2=[[.7,4.6],[3.6,6.6],[3.6,7.3],[.7,7.5]];
  s.push(Yn(fs(mm2,.12,'xz'),[0,-.1,0])); s.push(Yn(fs(mm2,.12,'xz',!0),[0,-.1,0]));
  const gg=[[3.6,.5],[5.6,3.4],[6.6,3.4],[7.2,.5]];
  t.push(Yn(fs(gg,.12,'zy'),[1.05,.2,0],[0,0,-.32])); t.push(Yn(fs(gg,.12,'zy'),[-1.05,.2,0],[0,0,.32]));
  const v=new Eo(1,D.sph[0],D.sph[1]); a.push(Yn(v,[0,.72,-3.1],[0,0,0],[.72,.62,2.1]));
  n.push(Yn(new Ne(.9,1,3.6),[1.55,-.25,.4])); n.push(Yn(new Ne(.9,1,3.6),[-1.55,-.25,.4]));
  const yy=new $i(.5,.62,1.4,D.noz,1,!0);
  n.push(Yn(yy.clone(),[.7,-.05,7.6],[Math.PI/2,0,0])); n.push(Yn(yy,[-.7,-.05,7.6],[Math.PI/2,0,0]));
  n.push(Yn(new bo(.3,1,D.cone),[0,0,-8.7],[-Math.PI/2,0,0]));
  n.push(Yn(new Ne(.15,.5,1.6),[3.4,-.35,3.2])); n.push(Yn(new Ne(.15,.5,1.6),[-3.4,-.35,3.2]));
  n.push(Yn(new Ne(.12,.55,1.1),[0,-.95,6.2])); // tailhook
  for(const side of [-1,1]){ // drop tanks + pylons
    n.push(Yn(new Ne(.12,.5,1.0),[2.2*side,-.45,1.2]));
    n.push(Yn(new $i(.3,.3,2.0,10),[2.2*side,-.85,1.2],[Math.PI/2,0,0]));
    n.push(Yn(new bo(.3,.6,10),[2.2*side,-.85,-0.1],[-Math.PI/2,0,0]));
    n.push(Yn(new bo(.3,.6,10),[2.2*side,-.85,2.5],[Math.PI/2,0,0]));
  }
  const x=function(b){
    const T=b.map(function(g){
      const U=g.index?g.toNonIndexed():g, C=new Rn;
      C.setAttribute('position',U.getAttribute('position'));
      C.setAttribute('normal',U.getAttribute('normal'));
      C.setAttribute('uv',U.getAttribute('uv'));
      return C;
    });
    return t3(T,!1);
  };
  const B={body:x(s),accent:x(t),dark:x(n),glass:x(a)};
  qs.body=B.body; qs.accent=B.accent; qs.dark=B.dark; qs.glass=B.glass;
  return qs;
}
function SK_JetGeoSwap(game,old){
  const now={body:qs.body,accent:qs.accent,dark:qs.dark,glass:qs.glass};
  const fix=function(g){
    try{
      const c=g.children; if(!c||c.length<4) return;
      if(c[0].geometry===old.body) c[0].geometry=now.body;
      if(c[1].geometry===old.accent) c[1].geometry=now.accent;
      if(c[2].geometry===old.dark) c[2].geometry=now.dark;
      if(c[3].geometry===old.glass) c[3].geometry=now.glass;
    }catch(e){}
  };
  try{ for(const a of game.aircraft){ if(a.obj) fix(a.obj); } }catch(e){}
  try{
    if(game.carrier&&game.carrier.group){
      game.carrier.group.traverse(function(o){ if(o.isGroup) fix(o); });
    }
  }catch(e){}
  try{ old.body.dispose(); old.accent.dispose(); old.dark.dispose(); old.glass.dispose(); }catch(e){}
}
function SK_JetGeoApply(game){
  try{
    SK_Q.ensure();
    if(SK_JetGeo.built===SK_Q.tier) return;
    if(!qs.body){ SK_JetGeo.setFromTier(); return; } // built on demand by wrapper
    const old={body:qs.body,accent:qs.accent,dark:qs.dark,glass:qs.glass};
    qs.body=qs.accent=qs.dark=qs.glass=null;
    SK_JetGeo.setFromTier();
    SK_BuildJetGeo();
    SK_JetGeoSwap(game,old);
  }catch(e){ SK_Warn('fx: jet geo apply failed',e); }
}

// ============================================================================
// MATERIALS — PBR-style maps (normal/spec/env), deck scaling, emissive boost
// ============================================================================
const SK_Mats={
  upgraded:false,
  collect:function(game){
    const set=new Set();
    const grab=function(root){
      if(!root) return;
      try{
        root.traverse(function(o){
          const m=o.material; if(!m) return;
          if(m.isMeshPhongMaterial||m.isMeshBasicMaterial||m.isSpriteMaterial) set.add(m);
        });
      }catch(e){}
    };
    try{ grab(game.carrier.group); }catch(e){}
    try{ for(const a of game.aircraft) grab(a.obj); }catch(e){}
    return set;
  },
  upgrade:function(game){
    try{
      SK_Q.ensure();
      const T=SK_Q.T();
      const mats=this.collect(game);
      let nTex=null,sTex=null,env=null;
      if(T.normal){ try{ nTex=SK_Tex.normal(); }catch(e){} }
      if(T.spec){ try{ sTex=SK_Tex.spec(); }catch(e){} }
      if(T.env){ try{ env=SK_Tex.envCube(); }catch(e){} }
      mats.forEach(function(m){
        if(!m||m.userData.SK_up) return; m.userData.SK_up=true;
        try{
          if(m.isMeshPhongMaterial){
            // deck map: downscale on lower tiers (saves GPU + bandwidth)
            if(m.map&&m.map.image&&m.map.image.width===1024&&m.map.image.height===4096&&T.deck<1){
              try{
                const dw=Math.max(256,Math.round(1024*T.deck)),dh=Math.max(512,Math.round(4096*T.deck));
                const c=SK_MakeCanvas(dw,dh);
                c.getContext('2d').drawImage(m.map.image,0,0,dw,dh);
                try{ m.map.dispose(); }catch(ex){}
                const nt=new jl(c); nt.colorSpace=kn; nt.anisotropy=4; m.map=nt;
              }catch(ex){ SK_Log('fx: deck downscale skipped'); }
            }
            if(!m.map&&!(m.transparent&&m.opacity<1)){
              try{
                const hx=(m.color&&m.color.getHex)?m.color.getHex():-1;
                if(hx===10134706||hx===2980848){ m.map=SK_Tex.camo('blue'); m.color.setHex(16777215); }
                else if(hx===5922664||hx===14826286){ m.map=SK_Tex.camo('red'); m.color.setHex(16777215); }
                else if(hx===2303531){ m.map=SK_Tex.gunmetal(); m.color.setHex(16777215); }
                else if(hx===8226191||hx===6186350||hx===2763824||hx===8006950){ m.map=SK_Tex.hull(); m.color.setHex(16777215); }
              }catch(ex){}
            }
            if(nTex&&!m.normalMap){
              const isDeck=m.map&&m.map.image&&m.map.image.height>=1024&&m.map.image.width<=1024;
              m.normalMap=nTex;
              try{ m.normalScale=new Ut(isDeck?0.55:0.35,isDeck?0.55:0.35); }catch(ex){}
            }
            if(sTex&&!m.specularMap) m.specularMap=sTex;
            if(env&&m!==null){ m.envMap=env; try{ m.envMapIntensity=0.45; m.reflectivity=0.5; }catch(ex){} }
            if(typeof m.shininess==='number') m.shininess=Math.min(m.shininess*1.15+6,140);
            m.needsUpdate=true;
          }else if(m.isMeshBasicMaterial||m.isSpriteMaterial){
            // emissive boost so afterburners / tracers / glows feed the bloom
            if(m.blending===_s&&m.color&&!m.userData.SK_glow){
              m.userData.SK_glow=true;
              try{ m.color.multiplyScalar(m.isSpriteMaterial?1.8:2.2); }catch(ex){}
            }
          }
        }catch(ex){}
      });
      // fire particles: HDR boost for explosions / missile trails
      try{
        const fm=game.effects&&game.effects.fire&&game.effects.fire.points&&game.effects.fire.points.material;
        if(fm&&!fm.userData.SK_up){
          fm.userData.SK_up=true;
          if(fm.fragmentShader&&fm.fragmentShader.indexOf('uBoost')<0){
            fm.fragmentShader=('uniform float uBoost;\n'+fm.fragmentShader).replace(
              'gl_FragColor = vec4(vColor, t.a * vAlpha);',
              'gl_FragColor = vec4(vColor * uBoost, t.a * vAlpha);');
          }
          fm.uniforms.uBoost=fm.uniforms.uBoost||{value:1.7};
          fm.uniforms.uBoost.value=1.7;
          fm.needsUpdate=true;
        }
      }catch(ex){ SK_Log('fx: fire boost skipped'); }
      try{
        const sm=game.effects&&game.effects.smoke&&game.effects.smoke.points&&game.effects.smoke.points.material;
        if(sm&&sm.uniforms&&sm.uniforms.uMap&&!sm.userData.SK_up){
          sm.userData.SK_up=true;
          sm.uniforms.uMap.value=SK_Tex.smoke();
        }
      }catch(ex){ SK_Log('fx: smoke tex skipped'); }
      this.upgraded=true;
    }catch(e){ SK_Warn('fx: material upgrade failed',e); }
  }
};

// ---------- carrier + jet detail geometry / lights ----------
const SK_Details={group:null,navSprites:[]};
function SK_AddDetails(game){
  try{
    SK_Q.ensure();
    const T=SK_Q.T();
    SK_Details.group=null; SK_Details.navSprites=[];
    const carrier=game.carrier&&game.carrier.group; if(!carrier) return;
    const g=new wi();
    // deck edge lights (emissive sprites, subtle bloom)
    try{
      const lm=new Ku({map:mm(),color:new ce(2.0,1.6,1.1),transparent:true,blending:_s,depthWrite:false,opacity:0.85,fog:true});
      for(let i=0;i<16;i++){
        const s=new vx(lm), side=i%2?1:-1, z=-150+Math.floor(i/2)*(310/7);
        s.position.set(side*38.5,Qe+0.6,z); s.scale.set(1.6,1.6,1); g.add(s);
      }
      const rl=new Ku({map:mm(),color:new ce(2.5,0.3,0.3),transparent:true,blending:_s,depthWrite:false,opacity:0.9,fog:true});
      const r1=new vx(rl); r1.position.set(31,Qe+31,4); r1.scale.set(2,2,1); g.add(r1);
      const r2=new vx(rl); r2.position.set(31,Qe+27,30); r2.scale.set(1.5,1.5,1); g.add(r2);
    }catch(e){}
    // whip antennas + CIWS (cheap boxes/cylinders)
    try{
      const hullM=new yn({color:6186350,specular:2236962,shininess:20});
      const whiteM=new yn({color:15132906,specular:3355443,shininess:30});
      for(const dx of [-2,2]){
        const w=new ee(new $i(0.09,0.14,9,5),hullM);
        w.position.set(31+dx,Qe+34,12); g.add(w);
      }
      const spots=[[36,140],[-36,140],[34,-122],[-30,-128]];
      for(const sp of spots){
        const base=new ee(new $i(0.9,1.1,1.6,8),whiteM);
        base.position.set(sp[0],Qe+0.9,sp[1]); g.add(base);
        const dome=new ee(new Eo(0.9,10,8),whiteM);
        dome.position.set(sp[0],Qe+2.0,sp[1]); g.add(dome);
      }
    }catch(e){}
    // fresnel lens (meatball) + landing-area floods + masthead strobes
    try{
      const darkM=new yn({color:2303531,specular:657930,shininess:12});
      const housing=new ee(new Ne(1.6,2.2,3.0),darkM);
      housing.position.set(-37.6,Qe+1.4,-40); g.add(housing);
      const ballM=new Ku({map:mm(),color:new ce(0.4,2.6,0.9),transparent:true,blending:_s,depthWrite:false,opacity:0.95,fog:true});
      const ball=new vx(ballM); ball.position.set(-37.4,Qe+2.4,-40); ball.scale.set(1.4,1.4,1); g.add(ball);
      const flM=new Ku({map:mm(),color:new ce(1.8,1.9,2.2),transparent:true,blending:_s,depthWrite:false,opacity:0.5,fog:true});
      for(let i=0;i<4;i++){
        const f=new vx(flM);
        f.position.set(i%2?33:-33,Qe+1.2,-70+Math.floor(i/2)*90);
        f.scale.set(2.6,2.6,1); g.add(f);
      }
      const stM=new Ku({map:mm(),color:new ce(3.0,3.0,3.2),transparent:true,blending:_s,depthWrite:false,opacity:0.9,fog:true});
      for(const dx of [-2,2]){
        const st=new vx(stM);
        st.position.set(31+dx,Qe+38.8,12); st.scale.set(1.8,1.8,1); g.add(st);
      }
    }catch(e){}
    // deck tractor + cargo crates (parked props)
    try{
      const tracM=new yn({color:12179392,specular:1118481,shininess:15});
      const cabM=new yn({color:2960685,specular:3355443,shininess:60});
      const tireM=new yn({color:1710618,specular:328965,shininess:8});
      const trac=new wi(); trac.position.set(20,Qe,-100); trac.rotation.y=0.5;
      const tb=new ee(new Ne(2.2,1.1,4.2),tracM); tb.position.y=0.85; trac.add(tb);
      const cb=new ee(new Ne(1.9,1.1,2.0),cabM); cb.position.set(0,1.9,-0.6); trac.add(cb);
      const wg=new $i(0.45,0.45,0.4,8); wg.rotateZ(Math.PI/2);
      for(const wp of [[-1.15,1.3],[1.15,1.3],[-1.15,-1.3],[1.15,-1.3]]){
        const wh=new ee(wg,tireM); wh.position.set(wp[0],0.45,wp[1]); trac.add(wh);
      }
      g.add(trac);
      const crateM=new yn({color:7161646,specular:1118481,shininess:10});
      const crateG=new Ne(2.4,2.4,2.4);
      const cps=[[24,Qe+1.2,60],[26.6,Qe+1.2,60],[25.3,Qe+3.6,60]];
      for(const cp of cps){
        const c=new ee(crateG,crateM);
        c.position.set(cp[0],cp[1],cp[2]); c.rotation.y=0.2; g.add(c);
      }
    }catch(e){}
    g.visible=!!T.details;
    carrier.add(g);
    SK_Details.group=g;
    // jet nav lights (player + AI)
    try{
      const mk=function(r,gg,b){
        return new Ku({map:mm(),color:new ce(r,gg,b),transparent:true,blending:_s,depthWrite:false,opacity:0.95,fog:true});
      };
      const mR=mk(3,0.25,0.25),mG=mk(0.25,3,0.4),mW=mk(2.2,2.2,2.2);
      for(const a of game.aircraft){
        if(!a.obj) continue;
        const l=new vx(mR); l.position.set(-6.9,0.3,3.8); l.scale.set(1.3,1.3,1);
        const r=new vx(mG); r.position.set(6.9,0.3,3.8); r.scale.set(1.3,1.3,1);
        const t=new vx(mW); t.position.set(0,1.3,7.6); t.scale.set(1.1,1.1,1);
        l.visible=r.visible=t.visible=!!T.nav;
        a.obj.add(l); a.obj.add(r); a.obj.add(t);
        SK_Details.navSprites.push(l,r,t);
      }
    }catch(e){}
    SK_State.flags.details=true;
  }catch(e){ SK_Warn('fx: details failed',e); }
}
function SK_DetailsApplyTier(){
  try{
    const T=SK_Q.T();
    if(SK_Details.group) SK_Details.group.visible=!!T.details;
    for(const s of SK_Details.navSprites) s.visible=!!T.nav;
  }catch(e){}
}

// ============================================================================
// INPUT — deadzone + sensitivity + smoothing for stick/gyro (joystick feel)
// ============================================================================
const SK_Input={sP:0,sR:0};
const SK_InputPRE={smooth:{resp:10},balanced:{resp:16},aggressive:{resp:26}};
function SK_dz(v,dz){ const a=Math.abs(v); if(a<dz) return 0; return (v>0?1:-1)*(a-dz)/(1-dz); }
function SK_expo(v,sn){ const e=SK_clamp(2-sn,0.4,1.6); return (v>0?1:-1)*Math.pow(Math.abs(v),e); }
function SK_InputPost(dt){
  try{
    const st=SK_Store.data;
    if(Vt.stickActive||(Vt.gyroEnabled&&Vt.gyroAvailable)){
      const pre=SK_InputPRE[st.preset]||SK_InputPRE.balanced;
      let p=SK_expo(SK_dz(Vt.pitch,st.deadzone),st.sensitivity*st.pitchSens);
      let r=SK_expo(SK_dz(Vt.roll,st.deadzone),st.sensitivity*st.rollSens);
      const k=1-Math.exp(-Math.max(dt,0.001)*pre.resp);
      SK_Input.sP+=(p-SK_Input.sP)*k; SK_Input.sR+=(r-SK_Input.sR)*k;
      Vt.pitch=SK_clamp(SK_Input.sP,-1,1); Vt.roll=SK_clamp(SK_Input.sR,-1,1);
      if(st.autoRudder&&Math.abs(Vt.yaw)<0.05) Vt.yaw=SK_clamp(SK_Input.sR*0.35,-1,1);
    }else{ SK_Input.sP=Vt.pitch; SK_Input.sR=Vt.roll; }
    if(SK_Btn.yawL) Vt.yaw=-1; else if(SK_Btn.yawR) Vt.yaw=1;
  }catch(e){}
}

// ---------- rudder (yaw) touch buttons: hold to yaw ----------
const SK_Btn={yawL:false,yawR:false,made:false,els:[],
  css:function(){
    return ['#skfx-yaw{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(18px + env(safe-area-inset-bottom,0px));',
    ' z-index:40;display:flex;gap:14px;}',
    '#skfx-yaw button{width:58px;height:58px;border-radius:50%;border:1px solid rgba(255,255,255,.30);',
    ' background:rgba(8,18,36,.45);color:#dff0ff;font:700 20px/1 system-ui,sans-serif;',
    ' touch-action:none;user-select:none;-webkit-user-select:none;backdrop-filter:blur(4px);}',
    '#skfx-yaw button.hold{background:rgba(56,150,255,.55);border-color:#7cc4ff;}',
    '@media (max-height:500px){#skfx-yaw{bottom:8px;}#skfx-yaw button{width:48px;height:48px;font-size:16px;}}'
    ].join('\n');
  },
  apply:function(){
    try{
      this.ensure();
      const show=!!(SK_Store.data.yawBtn&&SK_State.game&&SK_Env.coarse);
      for(const el of this.els) el.style.display=show?'':'none';
      const bar=document.getElementById('skfx-yaw');
      if(bar) bar.style.display=show?'flex':'none';
    }catch(e){}
  },
  ensure:function(){
    if(this.made) return; this.made=true;
    try{
      const st=document.createElement('style'); st.id='skfx-btn-css'; st.textContent=this.css();
      document.head.appendChild(st);
      const bar=document.createElement('div'); bar.id='skfx-yaw';
      const mk=function(label,key){
        const b=document.createElement('button'); b.textContent=label;
        const on=function(ev){ try{ev.preventDefault();}catch(e){} SK_Btn[key]=true; b.classList.add('hold');
          try{ if(SK_Store.data.haptics&&navigator.vibrate) navigator.vibrate(8); }catch(e){} };
        const off=function(){ SK_Btn[key]=false; b.classList.remove('hold'); };
        b.addEventListener('pointerdown',on);
        b.addEventListener('pointerup',off); b.addEventListener('pointercancel',off); b.addEventListener('pointerleave',off);
        b.addEventListener('contextmenu',function(ev){ try{ev.preventDefault();}catch(e){} });
        bar.appendChild(b); SK_Btn.els.push(b);
        return b;
      };
      mk('\u25C0','yawL'); mk('\u25B6','yawR');
      document.body.appendChild(bar);
    }catch(e){}
  }
};

// ---------- HUD throttle (frame skipping on lower tiers) ----------
const SK_HUD={frame:0};
function SK_HUDSkip(){
  try{
    const fps=SK_Q.T().hudFps;
    SK_HUD.frame++;
    if(fps<=32) return (SK_HUD.frame%2===0);
    if(fps<=50) return (SK_HUD.frame%3===0);
  }catch(e){}
  return false;
}

// ============================================================================
// SIZES — dynamic resolution (render scale) + HUD backing store
// ============================================================================
const SK_Sizes={
  apply:function(game){
    try{
      if(!game||!game.renderer) return;
      SK_Q.ensure();
      const T=SK_Q.T(), w=window.innerWidth||1, h=window.innerHeight||1;
      const dpr=Math.max(0.4,Math.min(window.devicePixelRatio||1,T.dpr)*SK_Q.scale);
      game.renderer.setPixelRatio(dpr);
      game.renderer.setSize(w,h,false);
      game.camera.aspect=w/h; game.camera.updateProjectionMatrix();
      try{
        const ha=Math.min(window.devicePixelRatio||1,T.hudDpr);
        game.hudCanvas.width=Math.floor(w*ha); game.hudCanvas.height=Math.floor(h*ha);
        game.hudCanvas.style.width=w+'px'; game.hudCanvas.style.height=h+'px';
        game.hudCtx.setTransform(ha,0,0,ha,0,0);
        if(game.hudData){ game.hudData.w=w; game.hudData.h=h; }
      }catch(e){}
      if(SK_State.post) SK_State.post.setSize(game);
      if(SK_State.refl) SK_State.refl.setSize();
    }catch(e){ SK_Warn('fx: sizes failed',e); }
  }
};

// ============================================================================
// PLANAR REFLECTION — mirrored render of the scene into the ocean shader
// ============================================================================
function SK_Reflector(){
  this.rt=null; this.vcam=null; this.texMat=new Re(); this.plane=new Ws(new I(0,1,0),0);
  this.bias=new Re().set(0.5,0,0,0.5, 0,0.5,0,0.5, 0,0,0.5,0.5, 0,0,0,1);
  this.tmpT=new I(); this.tmpN=new I(); this.ok=false;
  const T=SK_Q.T();
  try{
    const s=T.reflRes;
    this.rt=new nr(s,Math.max(1,Math.round(s*0.6)),{minFilter:Qi,magFilter:Qi});
    this.ok=true;
  }catch(e){ SK_Warn('fx: reflection RT failed',e); this.ok=false; }
}
SK_Reflector.prototype.setSize=function(){
  try{
    if(!this.rt) return;
    const T=SK_Q.T(), s=T.reflRes;
    if(this.rt.width!==s) this.rt.setSize(s,Math.max(1,Math.round(s*0.6)));
  }catch(e){}
};
SK_Reflector.prototype.update=function(game){
  if(!this.ok||!this.rt) return;
  try{
    const cam=game.camera, renderer=game.renderer, scene=game.scene;
    if(!this.vcam){
      this.vcam=new di(cam.fov,cam.aspect,cam.near,cam.far);
    }
    const v=this.vcam;
    v.fov=cam.fov; v.aspect=cam.aspect; v.near=cam.near; v.far=cam.far;
    v.updateProjectionMatrix();
    // mirror position/target across y=0 plane
    cam.getWorldDirection(this.tmpT);
    const px=cam.position.x, py=cam.position.y, pz=cam.position.z;
    v.position.set(px,-py,pz);
    v.up.set(0,1,0);
    this.tmpT.set(px+this.tmpT.x*100, -(py+this.tmpT.y*100), pz+this.tmpT.z*100);
    v.lookAt(this.tmpT);
    v.updateMatrixWorld();
    // oblique near-plane clip (Lengyel) against y=0
    this.plane.normal.set(0,1,0); this.plane.constant=0;
    this.plane.applyMatrix4(v.matrixWorldInverse);
    const pe=v.projectionMatrix.elements, pn=this.plane.normal;
    let pc=this.plane.constant;
    const qx=(Math.sign(pn.x)+pe[8])/pe[0], qy=(Math.sign(pn.y)+pe[9])/pe[5];
    const qz=-1.0, qw=(1.0+pe[10])/pe[14];
    const dot=pn.x*qx+pn.y*qy+pn.z*qz+pc*qw;
    if(Math.abs(dot)>1e-6){
      const s=2.0/dot;
      pn.x*=s; pn.y*=s; pn.z*=s; pc*=s;
      pe[2]=pn.x; pe[6]=pn.y; pe[10]=pn.z+1.0; pe[14]=pc;
    }
    // texture matrix: bias * P * V
    this.texMat.copy(this.bias).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    // render mirrored scene (ocean hidden)
    const oceanMesh=game.ocean&&game.ocean.mesh;
    const wasVis=oceanMesh?oceanMesh.visible:true;
    if(oceanMesh) oceanMesh.visible=false;
    const prevRT=renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.render(scene,v);
    renderer.setRenderTarget(prevRT||null);
    if(oceanMesh) oceanMesh.visible=wasVis;
    // push to ocean uniforms
    const uni=oceanMesh&&oceanMesh.material&&oceanMesh.material.uniforms;
    if(uni){
      if(uni.uReflMatrix) uni.uReflMatrix.value.copy(this.texMat);
      if(uni.uReflTex) uni.uReflTex.value=this.rt.texture;
      if(uni.uReflStrength) uni.uReflStrength.value=SK_Q.eff('reflection')?SK_EffVal('refl'):0;
    }
  }catch(e){ this.ok=false; SK_Warn('fx: reflection frame failed, disabled',e); }
};
SK_Reflector.prototype.dispose=function(){
  try{ if(this.rt) this.rt.dispose(); }catch(e){}
  this.rt=null; this.ok=false;
};

// ============================================================================
// POST — bloom + motion blur + fog/shafts + color grading composer
// ============================================================================
function SK_Post(game){
  this.game=game; this.ok=false; this.enabled=true;
  this.scene=new lw(); this.cam=new ux(-1,1,1,-1,0,1);
  this.geo=new La(2,2);
  const mk=function(frag,uni){
    const m=new Vi({vertexShader:SK_PostVert(),fragmentShader:frag,uniforms:uni,
      depthWrite:false,depthTest:false});
    m.toneMapped=false;
    const mesh=new ee(this.geo,m); mesh.frustumCulled=false;
    return mesh;
  }.bind(this);
  this.brightQ=mk(SK_BrightFrag(),{uTex:{value:null},uThresh:{value:0.72},uGain:{value:1.0}});
  this.blurQ=mk(SK_BlurFrag(),{uTex:{value:null},uDir:{value:new Ut(1/256,0)}});
  this.compQ=mk(SK_CompFrag(),{
    uScene:{value:null},uBloom:{value:null},uBloomAmt:{value:0.5},
    uPrev:{value:null},uMotionAmt:{value:0},
    uFogAmt:{value:0},uFogColor:{value:new ce(0.75,0.80,0.86)},uHorizon:{value:0.5},
    uSunUV:{value:new Ut(0.5,0.7)},uSunAmt:{value:0},uAspect:{value:1},uTime:{value:0}});
  this.copyQ=mk(SK_CopyFrag(),{
    uTex:{value:null},uExposure:{value:1.06},uSat:{value:1.12},uContrast:{value:1.06},
    uVig:{value:0.42},uTime:{value:0},uRes:{value:new Ut(1,1)}});
  this.scene.add(this.brightQ); this.scene.add(this.blurQ);
  this.scene.add(this.compQ); this.scene.add(this.copyQ);
  this.brightQ.visible=this.blurQ.visible=this.compQ.visible=this.copyQ.visible=false;
  this.rtScene=null; this.rtB1=null; this.rtB2=null; this.rtA=null; this.rtB=null; this.flip=false;
  this._dbSize=new Ut(1,1);
  try{ this.alloc(game); this.ok=true; }catch(e){ SK_Warn('fx: composer alloc failed',e); this.ok=false; }
}
SK_Post.prototype.newRT=function(w,h,samples){
  const rt=new nr(Math.max(2,w|0),Math.max(2,h|0),{minFilter:Qi,magFilter:Qi,depthBuffer:true});
  try{ if(samples>0) rt.samples=samples; }catch(e){}
  return rt;
};
SK_Post.prototype.alloc=function(game){
  this.dispose();
  const T=SK_Q.T();
  game.renderer.getDrawingBufferSize(this._dbSize);
  const w=Math.max(2,Math.round(this._dbSize.x)),h=Math.max(2,Math.round(this._dbSize.y));
  const br=T.bloomRes||2, bw=Math.max(2,Math.round(w/br)), bh=Math.max(2,Math.round(h/br));
  this.rtScene=this.newRT(w,h,T.samples);
  this.rtB1=this.newRT(bw,bh,0); this.rtB2=this.newRT(bw,bh,0);
  this.rtA=this.newRT(w,h,0); this.rtB=this.newRT(w,h,0);
};
SK_Post.prototype.setSize=function(game){
  try{
    if(!this.ok) return;
    game.renderer.getDrawingBufferSize(this._dbSize);
    const w=Math.max(2,Math.round(this._dbSize.x)),h=Math.max(2,Math.round(this._dbSize.y));
    if(this.rtScene&&(this.rtScene.width!==w||this.rtScene.height!==h)){
      const T=SK_Q.T(), br=T.bloomRes||2;
      this.rtScene.setSize(w,h);
      this.rtB1.setSize(Math.max(2,Math.round(w/br)),Math.max(2,Math.round(h/br)));
      this.rtB2.setSize(Math.max(2,Math.round(w/br)),Math.max(2,Math.round(h/br)));
      this.rtA.setSize(w,h); this.rtB.setSize(w,h);
    }
  }catch(e){}
};
SK_Post.prototype.showOnly=function(q){
  this.brightQ.visible=(q===this.brightQ); this.blurQ.visible=(q===this.blurQ);
  this.compQ.visible=(q===this.compQ); this.copyQ.visible=(q===this.copyQ);
};
SK_Post.prototype.dispose=function(){
  const all=[this.rtScene,this.rtB1,this.rtB2,this.rtA,this.rtB];
  for(const r of all){ try{ if(r) r.dispose(); }catch(e){} }
  this.rtScene=this.rtB1=this.rtB2=this.rtA=this.rtB=null;
};
SK_Post.prototype.render=function(game,origRender,env){
  const r=game.renderer;
  if(!this.ok){ origRender.call(game); return; }
  try{
    const T=SK_Q.T();
    const wantBloom=SK_Q.eff('bloom'), wantMotion=SK_Q.eff('motion'), wantFog=SK_Q.eff('fog');
    // scene -> rtScene
    r.setRenderTarget(this.rtScene);
    r.render(game.scene,game.camera);
    // bloom: bright -> blurH -> blurV
    let bloomTex=this.rtB1.texture;
    if(wantBloom){
      this.showOnly(this.brightQ);
      this.brightQ.material.uniforms.uTex.value=this.rtScene.texture;
      r.setRenderTarget(this.rtB1); r.render(this.scene,this.cam);
      const bw=Math.max(2,this.rtB1.width),bh=Math.max(2,this.rtB1.height);
      this.showOnly(this.blurQ);
      this.blurQ.material.uniforms.uTex.value=this.rtB1.texture;
      this.blurQ.material.uniforms.uDir.value.set(1.6/bw,0);
      r.setRenderTarget(this.rtB2); r.render(this.scene,this.cam);
      this.blurQ.material.uniforms.uTex.value=this.rtB2.texture;
      this.blurQ.material.uniforms.uDir.value.set(0,1.6/bh);
      r.setRenderTarget(this.rtB1); r.render(this.scene,this.cam);
      bloomTex=this.rtB1.texture;
    }
    // composite -> rtA/rtB (ping-pong feedback for motion blur)
    const writeRT=this.flip?this.rtB:this.rtA, readRT=this.flip?this.rtA:this.rtB;
    this.showOnly(this.compQ);
    const cu=this.compQ.material.uniforms;
    cu.uScene.value=this.rtScene.texture;
    cu.uBloom.value=bloomTex;
    cu.uBloomAmt.value=wantBloom?SK_EffVal('bloom'):0;
    cu.uPrev.value=readRT.texture;
    cu.uMotionAmt.value=wantMotion?env.motion:0;
    cu.uFogAmt.value=wantFog?SK_EffVal('fog'):0;
    try{ cu.uFogColor.value.copy(game.scene.fog?game.scene.fog.color:this.compQ.material.uniforms.uFogColor.value); }catch(e){}
    cu.uHorizon.value=env.horizon; cu.uAspect.value=env.aspect;
    cu.uSunUV.value.set(env.sunUV.x,env.sunUV.y); cu.uSunAmt.value=wantFog?T.sunAmt:0;
    cu.uTime.value=game.time||0;
    r.setRenderTarget(writeRT); r.render(this.scene,this.cam);
    // grade + output to screen
    this.showOnly(this.copyQ);
    const gu=this.copyQ.material.uniforms, gr=SK_GRADES[SK_Store.data.grade]||SK_GRADES.cinematic;
    gu.uTex.value=writeRT.texture;
    gu.uExposure.value=gr.exposure*SK_EffVal('exp'); gu.uSat.value=gr.sat; gu.uContrast.value=gr.contrast;
    gu.uVig.value=gr.vig; gu.uTime.value=game.time||0;
    gu.uRes.value.set(writeRT.width,writeRT.height);
    r.setRenderTarget(null); r.render(this.scene,this.cam);
    this.showOnly(null);
    this.flip=!this.flip;
  }catch(e){
    this.ok=false; SK_Warn('fx: composer failed, falling back to direct',e);
    try{ r.setRenderTarget(null); }catch(ex){}
    origRender.call(game);
  }
};

// ============================================================================
// SUN SHAFTS — additive god-ray billboards from the sun (cheap, tiered)
// ============================================================================
const SK_Shafts={ group:null, mat:null, tex:null, N:0,
  makeTex:function(){
    if(this.tex) return this.tex;
    const w=64,h=256,c=document.createElement('canvas'); c.width=w; c.height=h;
    const g=c.getContext('2d'), img=g.createImageData(w,h), d=img.data;
    for(let y=0;y<h;y++){
      const v=y/(h-1), fade=Math.pow(1-v,1.6);
      for(let x=0;x<w;x++){
        const u=Math.abs(x/(w-1)-0.5)*2, edge=Math.max(0,1-u*u);
        const i=(y*w+x)*4, a=Math.max(0,edge*edge*fade-0.02)*255;
        d[i]=238; d[i+1]=236; d[i+2]=225; d[i+3]=a;
      }
    }
    g.putImageData(img,0,0);
    this.tex=new jl(c); this.tex.colorSpace=kn; return this.tex;
  },
  apply:function(game){
    try{
      SK_Q.ensure();
      const T=SK_Q.T(), want=(T.post&&SK_Store.data.sunShafts)?(SK_Q.tier==='high'?5:3):0;
      if(want===0){ if(this.group) this.group.visible=false; return; }
      if(!this.group){
        this.mat=new Dn({ map:this.makeTex(), transparent:true, opacity:0,
          blending:Fn, depthWrite:false, side:ki, fog:false });
        this.group=new I();
        for(let i=0;i<5;i++){
          const m=new ee(new $t(340,5200), this.mat);
          m.position.set(0,2400,0); m.rotation.z=(i/5-0.5)*0.9;
          m.userData.ph=i*1.37;
          this.group.add(m);
        }
        this.group.renderOrder=5;
      }
      if(!this.group.parent&&game.scene) game.scene.add(this.group);
      this.group.visible=true;
      this.N=want;
      for(let i=0;i<5;i++) this.group.children[i].visible=(i<want);
    }catch(e){ SK_Warn('fx: shafts apply failed',e); }
  },
  tick:function(game,t){
    try{
      if(!this.group||!this.group.visible) return;
      const cam=game.camera; if(!cam) return;
      this.group.position.copy(cam.position).add(gm);
      SK_Q.ensure();
      const tgt=SK_Q.tier==='low'?0.05:0.10;
      this.mat.opacity+=(tgt-this.mat.opacity)*0.05;
      const kids=this.group.children;
      for(let i=0;i<kids.length;i++){
        kids[i].rotation.y=t*0.02+kids[i].userData.ph;
        kids[i].lookAt(cam.position);
      }
    }catch(e){}
  }
};

// ============================================================================
// VISIBILITY — "render only what the player sees" (distance + tier culling)
// ============================================================================
const SK_Cull={
  run:function(game){
    try{
      const cam=game.camera.position, R2=10500*10500;
      for(const a of game.aircraft){
        const alive=!!a.alive;
        let vis=alive;
        if(alive){
          const dx=a.pos.x-cam.x,dy=a.pos.y-cam.y,dz=a.pos.z-cam.z;
          if(dx*dx+dy*dy+dz*dz>R2) vis=false;
        }
        try{ if(a.obj.visible!==vis) a.obj.visible=vis; }catch(e){}
        try{ for(const t of a.trails){ if(t.line.visible!==vis) t.line.visible=vis; } }catch(e){}
      }
      const g=SK_Clouds.group;
      if(g){
        for(const s of g.children){
          if(!s.userData.SK_tierOk){ continue; }
          const dx=s.position.x-cam.x,dy=s.position.y-cam.y,dz=s.position.z-cam.z;
          const vis=(dx*dx+dy*dy+dz*dz)<13000*13000;
          if(s.visible!==vis) s.visible=vis;
        }
      }
    }catch(e){}
  }
};

// ---------- haptics (subtle, throttled) ----------
function SK_HapTick(game){
  try{
    if(!SK_Store.data.haptics||!navigator.vibrate) return;
    const p=game.player; if(!p) return;
    const now=performance.now(), S=SK_State;
    if(p.missiles<S.prevMissiles) navigator.vibrate(35);
    if(p.flares<S.prevFlares) navigator.vibrate(15);
    if(S.prevPhase&&game.phase!==S.prevPhase){
      if(game.phase==='catapult') navigator.vibrate(60);
      if(game.phase==='dead') navigator.vibrate([60,40,60]);
    }
    if(game.damageFlash>0.5&&S.prevDamage<=0.5) navigator.vibrate([40,30,40]);
    if(Vt.fireGun&&now-S.gunVibT>140){ S.gunVibT=now; navigator.vibrate(8); }
    S.prevMissiles=p.missiles; S.prevFlares=p.flares;
    S.prevPhase=game.phase; S.prevDamage=game.damageFlash;
  }catch(e){}
}

// ---------- per-frame post environment (motion amount, horizon, sun uv) ----------
const SK_Env={motion:0,horizon:0.5,aspect:1,sunUV:{x:0.5,y:0.7},_v:null};
function SK_EnvTick(game,dt){
  try{
    const T=SK_Q.T(), E=SK_Env;
    if(!E._v){ try{ E._v=new I(); }catch(e){ return; } }
    E.aspect=game.camera.aspect||1;
    // motion blur amount from speed + camera rotation
    let amt=0;
    if(SK_Q.eff('motion')&&game.player){
      const sp=game.player.speed||0;
      amt+=SK_clamp((sp-120)/420,0,1)*0.6;
      try{
        const q=game.camera.quaternion;
        if(SK_State.prevQuat&&dt>0){
          const d=Math.abs(q.x*SK_State.prevQuat.x+q.y*SK_State.prevQuat.y+q.z*SK_State.prevQuat.z+q.w*SK_State.prevQuat.w);
          const ang=2*Math.acos(SK_clamp(d,0,1));
          amt+=SK_clamp((ang/Math.max(dt,1e-3))/6,0,1)*0.7;
        }
        if(!SK_State.prevQuat) SK_State.prevQuat={x:0,y:0,z:0,w:1};
        SK_State.prevQuat.x=q.x; SK_State.prevQuat.y=q.y; SK_State.prevQuat.z=q.z; SK_State.prevQuat.w=q.w;
      }catch(e){}
      amt=SK_clamp(amt,0,1)*T.motionMax;
    }
    E.motion=amt;
    // horizon line in screen uv (from camera forward)
    try{
      game.camera.getWorldDirection(E._v);
      E.horizon=SK_clamp(0.5-E._v.y*1.15,-0.4,1.4);
    }catch(e){ E.horizon=0.5; }
    // sun position in screen uv
    try{
      E._v.copy(gm).multiplyScalar(9000).add(game.camera.position).project(game.camera);
      E.sunUV.x=E._v.x*0.5+0.5; E.sunUV.y=E._v.y*0.5+0.5;
    }catch(e){ E.sunUV.x=0.5; E.sunUV.y=0.7; }
  }catch(e){}
}

// ============================================================================
// GAME HOOK — wrap P3, patch update/render, apply tier, teardown
// ============================================================================
let SK_P3orig=null, SK_updateOrig=null, SK_renderOrig=null, SK_disposeOrig=null;
let SK_reflTick=0;

function SK_OnGame(game){
  try{
    // teardown previous session if any
    try{ if(SK_State.game&&SK_State.game!==game) SK_Teardown(); }catch(e){}
    SK_State.game=game;
    SK_Q.ensure();
    const T=SK_Q.T();
    // camera + fog tuning (far 40km -> 20km keeps sky/ocean, tightens depth)
    try{ game.camera.far=20000; game.camera.updateProjectionMatrix(); }catch(e){}
    try{
      if(game.scene.fog){
        if(SK_Q.tier==='low'){ game.scene.fog.near=1500; game.scene.fog.far=9500; }
        else{ game.scene.fog.near=1800; game.scene.fog.far=11000; }
      }
    }catch(e){}
    // world upgrades (before first frame: no mid-game hitches)
    SK_JetGeoApply(game);
    SK_OceanApply(game);
    SK_SkyApply(game);
    SK_Shafts.apply(game);
    SK_Mats.upgrade(game);
    SK_AddDetails(game);
    // particle density per tier
    try{
      const fx=game.effects;
      if(fx&&fx.fire&&fx.smoke){
        if(!fx.fire.userData) fx.fire.userData={};
        if(!fx.fire.userData.SK_base) fx.fire.userData.SK_base=fx.fire.max;
        if(!fx.smoke.userData) fx.smoke.userData={};
        if(!fx.smoke.userData.SK_base) fx.smoke.userData.SK_base=fx.smoke.max;
        fx.fire.max=Math.round(fx.fire.userData.SK_base*T.particles);
        fx.smoke.max=Math.round(fx.smoke.userData.SK_base*T.particles);
      }
    }catch(e){}
    // reflection + composer (composer only when a post stage is active)
    try{ SK_State.refl=new SK_Reflector(); }catch(e){ SK_State.refl=null; }
    try{ SK_State.post=SK_Q.postNeeded()?new SK_Post(game):null; }catch(e){ SK_State.post=null; }
    SK_ReflToggle();
    // sizes + UI
    SK_Sizes.apply(game);
    try{ SK_UI.attach(); }catch(e){}
    try{ SK_UI.refresh(); }catch(e){}
    SK_Log('fx: game hooked, tier='+SK_Q.tier);
  }catch(e){ SK_Warn('fx: onGame failed',e); }
}
function SK_ReflToggle(){
  try{
    const on=SK_Q.eff('reflection')&&SK_State.refl&&SK_State.refl.ok;
    const g=SK_State.game, uni=g&&g.ocean&&g.ocean.mesh&&g.ocean.mesh.material&&g.ocean.mesh.material.uniforms;
    if(uni&&uni.uReflStrength) uni.uReflStrength.value=on?SK_EffVal('refl'):0;
  }catch(e){}
}
function SK_ApplyTier(tier,why){
  try{
    if(!SK_T[tier]) return;
    SK_Q.setTier(tier);
    const g=SK_State.game; if(!g) return;
    const T=SK_Q.T();
    SK_OceanApply(g);
    SK_SkyApply(g);
    SK_Shafts.apply(g);
    SK_JetGeoApply(g);
    SK_CloudsApplyTier();
    SK_DetailsApplyTier();
    try{
      const fx=g.effects;
      if(fx&&fx.fire&&fx.fire.userData.SK_base){
        fx.fire.max=Math.round(fx.fire.userData.SK_base*T.particles);
        fx.smoke.max=Math.round(fx.smoke.userData.SK_base*T.particles);
      }
    }catch(e){}
    try{
      if(SK_Q.postNeeded()){ if(SK_State.post) SK_State.post.alloc(g); else SK_State.post=new SK_Post(g); }
      else if(SK_State.post){ SK_State.post.dispose(); SK_State.post=null; }
    }catch(e){}
    try{ if(SK_State.refl) SK_State.refl.setSize(); }catch(e){}
    SK_ReflToggle();
    SK_Sizes.apply(g);
    try{ SK_UI.refresh(); }catch(e){}
    SK_Log('fx: tier -> '+tier+(why?' ('+why+')':''));
  }catch(e){ SK_Warn('fx: applyTier failed',e); }
}
function SK_Teardown(){
  // NOTE: SK_Clouds.group is NOT cleared here: on replay the new game's E3()
  // runs inside super() before SK_OnGame()->teardown, and must survive.
  try{ if(SK_State.post){ SK_State.post.dispose(); SK_State.post=null; } }catch(e){}
  try{ if(SK_State.refl){ SK_State.refl.dispose(); SK_State.refl=null; } }catch(e){}
  SK_State.game=null;
  SK_State.prevQuat=null;
}

// frame begin/end injected around the stock update()
function SK_FrameBegin(game,dt){
  try{
    const now=performance.now();
    if(!SK_FrameBegin._last) SK_FrameBegin._last=now;
    let rdt=(now-SK_FrameBegin._last)/1000; SK_FrameBegin._last=now;
    if(!(rdt>0)||rdt>1) rdt=Math.min(Math.max(dt||0.016,0.001),0.1);
    SK_PerfSample(rdt);
  }catch(e){}
}
function SK_FrameEnd(game,dt){
  try{
    SK_Cull.run(game);
    // sky clock
    try{
      const u=game.sky&&game.sky.material&&game.sky.material.uniforms;
      if(u&&u.uTime) u.uTime.value=game.time||0;
    }catch(e){}
    // scheduled planar reflection (before main render)
    try{
      const T=SK_Q.T();
      SK_reflTick++;
      if(SK_Q.eff('reflection')&&SK_State.refl&&SK_State.refl.ok&&(SK_reflTick%Math.max(1,T.reflEvery)===0)){
        SK_State.refl.update(game);
      }
    }catch(e){}
    SK_EnvTick(game,dt);
    SK_HapTick(game);
    SK_Shafts.tick(game,game.time||0);
  }catch(e){}
}

// ============================================================================
// UI — mobile layout fixes, FX gear button + panel, FPS pill
// ============================================================================
const SK_UI={
  attached:false,open:false,gear:null,panel:null,fpsT:0,
  css:function(){
    return [
    '#skfx-gear{position:fixed;top:52px;right:10px;z-index:50;display:flex;align-items:center;gap:6px;',
    ' padding:7px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.22);background:rgba(8,18,36,.55);',
    ' color:#cfe6ff;font:700 11px/1 system-ui,sans-serif;letter-spacing:.08em;backdrop-filter:blur(6px);',
    ' touch-action:manipulation;cursor:pointer;user-select:none;-webkit-user-select:none;}',
    '#skfx-gear:active{transform:scale(.94);}',
    '#skfx-gear .fps{font-family:ui-monospace,monospace;color:#8fe3a8;min-width:20px;text-align:right;}',
    '#skfx-panel{position:fixed;top:96px;right:10px;z-index:60;width:min(300px,86vw);max-height:70vh;overflow-y:auto;',
    ' border-radius:14px;border:1px solid rgba(255,255,255,.14);background:rgba(6,14,28,.92);color:#e8f2ff;',
    ' font:500 12px/1.45 system-ui,sans-serif;padding:12px;box-shadow:0 12px 40px rgba(0,0,0,.5);',
    ' touch-action:pan-y;user-select:none;-webkit-user-select:none;}',
    '#skfx-panel h3{margin:0 0 8px;font-size:11px;letter-spacing:.2em;color:#8fc3ff;}',
    '#skfx-panel .row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:7px 0;}',
    '#skfx-panel .seg{display:flex;gap:4px;flex-wrap:wrap;}',
    '#skfx-panel button{font:700 11px system-ui,sans-serif;letter-spacing:.04em;color:#dceaff;',
    ' background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.16);border-radius:8px;padding:6px 9px;',
    ' touch-action:manipulation;cursor:pointer;}',
    '#skfx-panel button.on{background:rgba(56,150,255,.35);border-color:#7cc4ff;}',
    '#skfx-panel input[type=range]{width:120px;accent-color:#4aa8ff;}',
    '#skfx-panel .st{font-family:ui-monospace,monospace;font-size:10.5px;color:#9fd8ff;background:rgba(255,255,255,.05);',
    ' border-radius:8px;padding:6px 8px;margin-top:8px;white-space:pre-wrap;word-break:break-word;}',
    '#skfx-panel .hint{font-size:10.5px;color:rgba(255,255,255,.55);margin-top:6px;}',
    '@media (pointer:coarse){',
    ' #root div.absolute[style*="safe-area-inset-left"][style*="bottom"]>div{transform:scale(1.12);transform-origin:bottom left;}',
    ' #root div.absolute[style*="safe-area-inset-right"][style*="bottom"] button.rounded-full{min-width:60px;min-height:60px;}',
    ' #root div.absolute[style*="safe-area-inset-right"][style*="bottom"] .w-11{position:relative;}',
    ' #root div.absolute[style*="safe-area-inset-right"][style*="bottom"] .w-11::after{content:"";position:absolute;inset:-14px -18px;}',
    '}',
    '@media (max-height:500px){',
    ' #root div.absolute[style*="safe-area-inset-right"][style*="bottom"]{bottom:8px !important;}',
    ' #root div.absolute[style*="safe-area-inset-left"][style*="bottom"]{bottom:8px !important;}',
    ' #skfx-gear{top:auto;bottom:8px;right:50%;transform:translateX(50%);opacity:.85;}',
    ' #skfx-panel{top:auto;bottom:52px;right:50%;transform:translateX(50%);}',
    '}'
    ].join('\n');
  },
  attach:function(){
    if(this.attached) return; this.attached=true;
    try{
      const st=document.createElement('style'); st.id='skfx-css'; st.textContent=this.css();
      document.head.appendChild(st);
    }catch(e){}
    try{
      const gear=document.createElement('button'); gear.id='skfx-gear';
      gear.innerHTML='FX <span class="fps">--</span>';
      gear.addEventListener('click',function(){ SK_UI.toggle(); });
      document.body.appendChild(gear); this.gear=gear;
      this.fpsTick(SK_Q.fps);
      try{ SK_Btn.apply(); }catch(e){}
    }catch(e){}
  },
  toggle:function(){ try{ this.open?this.close():this.show(); }catch(e){} },
  show:function(){
    try{
      this.close();
      const p=document.createElement('div'); p.id='skfx-panel';
      const d=SK_Store.data, T=SK_Q.T();
      const seg=function(opts,cur,fn){
        return '<div class="seg">'+opts.map(function(o){
          return '<button data-v="'+o.v+'" class="'+(o.v===cur?'on':'')+'">'+o.l+'</button>';
        }).join('')+'</div>';
      };
      const tgl=function(k,label){
        const on=!!d[k];
        return '<div class="row"><span>'+label+'</span><button data-t="'+k+'" class="'+(on?'on':'')+'">'+(on?'ON':'OFF')+'</button></div>';
      };
      p.innerHTML='<h3>SKYSTRIKE FX</h3>'
        +'<div class="row"><span>Quality</span>'+seg([{v:'auto',l:'Auto'},{v:'high',l:'High'},{v:'medium',l:'Med'},{v:'low',l:'Low'}],d.mode,'mode')+'</div>'
        +tgl('bloom','Bloom')+tgl('reflection','Reflections')+tgl('motion','Motion blur')+tgl('fog','Fog + shafts')+tgl('skyClouds','Sky clouds')
        +tgl('sunShafts','Sun shafts')+tgl('haptics','Haptics')+tgl('fps','FPS pill')
        +'<div class="row"><span>Grade</span>'+seg([{v:'cinematic',l:'Cine'},{v:'natural',l:'Nat'},{v:'vivid',l:'Vivid'}],d.grade,'grade')+'</div>'
        +'<div class="row"><span>Feel</span>'+seg([{v:'smooth',l:'Smooth'},{v:'balanced',l:'Balanced'},{v:'aggressive',l:'Agile'}],d.preset,'preset')+'</div>'
        +tgl('autoRudder','Auto-rudder')+tgl('yawBtn','Rudder buttons')
        +'<div class="row"><span>Stick sens '+d.sensitivity.toFixed(2)+'</span><input type="range" data-s="sensitivity" min="0.5" max="2" step="0.05" value="'+d.sensitivity+'"></div>'
        +'<div class="row"><span>Deadzone '+d.deadzone.toFixed(2)+'</span><input type="range" data-s="deadzone" min="0" max="0.25" step="0.01" value="'+d.deadzone+'"></div>'
        +'<div class="row"><span>Pitch '+d.pitchSens.toFixed(2)+'</span><input type="range" data-s="pitchSens" min="0.5" max="2" step="0.05" value="'+d.pitchSens+'"></div>'
        +'<div class="row"><span>Roll '+d.rollSens.toFixed(2)+'</span><input type="range" data-s="rollSens" min="0.5" max="2" step="0.05" value="'+d.rollSens+'"></div>'
        +'<div class="row"><span>Bloom '+(d.bloomOv===null?'auto':(+d.bloomOv).toFixed(2))+'</span><input type="range" data-s="bloomOv" min="0" max="1" step="0.05" value="'+(d.bloomOv===null?SK_EffVal('bloom'):d.bloomOv)+'"></div>'
        +'<div class="row"><span>Reflect '+(d.reflOv===null?'auto':(+d.reflOv).toFixed(2))+'</span><input type="range" data-s="reflOv" min="0" max="1" step="0.05" value="'+(d.reflOv===null?SK_EffVal('refl'):d.reflOv)+'"></div>'
        +'<div class="row"><span>FogGlow '+(d.fogOv===null?'auto':(+d.fogOv).toFixed(2))+'</span><input type="range" data-s="fogOv" min="0" max="1" step="0.05" value="'+(d.fogOv===null?SK_EffVal('fog'):d.fogOv)+'"></div>'
        +'<div class="row"><span>Clouds '+(d.coverOv===null?'auto':(+d.coverOv).toFixed(2))+'</span><input type="range" data-s="coverOv" min="0" max="1" step="0.05" value="'+(d.coverOv===null?SK_EffVal('cover'):d.coverOv)+'"></div>'
        +'<div class="row"><span>Exposure '+(d.expOv===null?'auto':(+d.expOv).toFixed(2))+'</span><input type="range" data-s="expOv" min="0.5" max="1.5" step="0.05" value="'+(d.expOv===null?SK_EffVal('exp'):d.expOv)+'"></div>'
        +'<div class="row"><button data-act="autoFX">FX AUTO</button><button data-act="test">SELF-TEST</button></div>'
        +'<div class="row"><button data-act="reset">RESET</button><button data-act="close">CLOSE</button></div>'
        +'<div class="st" data-st>Status…</div>'
        +'<div class="hint">Tier: '+SK_Q.tier+' · some effects need Medium+. Auto lowers quality if the frame rate drops.</div>';
      document.body.appendChild(p); this.panel=p; this.open=true;
      const self=this;
      p.addEventListener('click',function(ev){
        const b=ev.target.closest('button'); if(!b) return;
        try{
          if(b.hasAttribute('data-v')){
            const v=b.getAttribute('data-v');
            const parent=b.parentElement;
            const isMode=parent&&parent.previousElementSibling===null;
            // figure group: quality seg is in first .row, grade seg later
            const row=b.closest('.row'); const label=row?row.querySelector('span').textContent:'';
            if(label==='Quality'){ SK_Store.set('mode',v); SK_ApplyTier(SK_Q.resolve(),'ui'); }
            else if(label==='Grade'){ SK_Store.set('grade',v); }
            else if(label==='Feel'){ SK_Store.set('preset',v); }
            self.show(); return;
          }
          if(b.hasAttribute('data-t')){
            const k=b.getAttribute('data-t');
            SK_Store.set(k,!SK_Store.data[k]);
            if(k==='reflection') SK_ReflToggle();
            if(k==='skyClouds'){ try{ const g=SK_State.game,u=g&&g.sky&&g.sky.material&&g.sky.material.uniforms;
              if(u&&u.uCover) u.uCover.value=SK_Store.data.skyClouds?SK_EffVal('cover'):0; }catch(e){} }
            if(k==='sunShafts'){ try{ if(SK_State.game) SK_Shafts.apply(SK_State.game); }catch(e){} }
            if(k==='yawBtn'){ try{ SK_Btn.apply(); }catch(e){} }
            if(k==='fog'){ try{ if(SK_State.game) SK_Shafts.apply(SK_State.game); }catch(e){} }
            if(k==='fps') self.fpsTick(SK_Q.fps);
            self.show(); return;
          }
          const act=b.getAttribute('data-act');
          if(act==='close') self.close();
          else if(act==='autoFX'){ for(const k of ['bloomOv','reflOv','fogOv','coverOv','expOv']) SK_Store.data[k]=null;
            SK_Store.save(); SK_ReflToggle(); self.show(); }
          else if(act==='reset'){ SK_Store.data=Object.assign({},SK_DEFAULTS); SK_Store.save();
            SK_ApplyTier(SK_Q.resolve(),'reset'); try{ SK_Btn.apply(); }catch(e){} self.show(); }
          else if(act==='test'){ self.status(self.selfTest().join('\n')); }
        }catch(e){}
      });
      p.addEventListener('input',function(ev){
        const s=ev.target; if(!s||!s.hasAttribute||!s.hasAttribute('data-s')) return;
        try{
          const k=s.getAttribute('data-s');
          SK_Store.set(k,parseFloat(s.value));
          if(k==='coverOv'){ try{ const g=SK_State.game,u=g&&g.sky&&g.sky.material&&g.sky.material.uniforms;
            if(u&&u.uCover) u.uCover.value=SK_Store.data.skyClouds?SK_EffVal('cover'):0; }catch(e){} }
          if(k==='reflOv') SK_ReflToggle();
          const LBL={sensitivity:'Stick sens ',deadzone:'Deadzone ',pitchSens:'Pitch ',rollSens:'Roll ',
            bloomOv:'Bloom ',reflOv:'Reflect ',fogOv:'FogGlow ',coverOv:'Clouds ',expOv:'Exposure '};
          const row=s.closest('.row'); if(row) row.querySelector('span').textContent=(LBL[k]||(k+' '))+(+s.value).toFixed(2);
        }catch(e){}
      });
      this.status(this.quickStatus());
    }catch(e){ SK_Warn('fx: panel failed',e); }
  },
  close:function(){ try{ if(this.panel){ this.panel.remove(); this.panel=null; } }catch(e){} this.open=false; },
  status:function(t){ try{ const el=this.panel&&this.panel.querySelector('[data-st]'); if(el) el.textContent=t; }catch(e){} },
  quickStatus:function(){
    try{
      const g=SK_State.game, r=g&&g.renderer, info=r&&r.info;
      return 'tier='+SK_Q.tier+' scale='+SK_Q.scale.toFixed(2)+' fps~'+SK_Q.fps.toFixed(0)
        +(info?'\ncalls='+info.render.calls+' tris='+info.render.triangles+' progs='+info.programs.length:'')
        +'\npost='+(SK_State.post?(SK_State.post.ok?'on':'FAILED'):'off')+' refl='+(SK_State.refl?(SK_State.refl.ok?'on':'off'):'off');
    }catch(e){ return 'status n/a'; }
  },
  selfTest:function(){
    const out=[];
    try{
      const g=SK_State.game;
      out.push((g?'PASS':'FAIL')+' game hooked');
      out.push((g&&g.renderer&&g.renderer.capabilities&&g.renderer.capabilities.isWebGL2?'PASS':'FAIL')+' webgl2');
      out.push((SK_State.flags.ocean?'PASS':'FAIL')+' ocean shaders');
      out.push((SK_State.flags.sky?'PASS':'FAIL')+' sky shaders');
      out.push((SK_State.flags.clouds?'PASS':'FAIL')+' clouds');
      try{
        let hi=0; const g=SK_Clouds.group;
        if(g) for(const s of g.children) if(s.userData.SK_hi&&s.visible) hi++;
        out.push('INFO hicl='+hi);
      }catch(e){}
      out.push((SK_Mats.upgraded?'PASS':'FAIL')+' materials');
      out.push(((SK_Shafts.group&&SK_Shafts.group.visible)?'PASS':'FAIL')+' shafts');
      out.push((SK_JetGeo.built?'PASS':'FAIL')+' jetgeo('+SK_JetGeo.built+')');
      out.push((SK_State.post?'PASS':'FAIL')+' composer'+(SK_State.post&&!SK_State.post.ok?' (FAILED frame)':''));
      out.push('INFO tier='+SK_Q.tier+' fps~'+SK_Q.fps.toFixed(0));
      try{
        const r=g.renderer, info=r.info;
        out.push('INFO calls='+info.render.calls+' tris='+info.render.triangles+' tex='+info.memory.textures+' geo='+info.memory.geometries);
      }catch(e){ out.push('INFO render stats n/a'); }
      try{ console.log('%c[skfx self-test]\n'+out.join('\n'),'color:#8fc3ff'); }catch(e){}
    }catch(e){ out.push('FAIL self-test crashed: '+e); }
    return out;
  },
  fpsTick:function(fps){
    try{
      if(!this.gear) return;
      const el=this.gear.querySelector('.fps'); if(!el) return;
      if(!SK_Store.data.fps){ el.textContent=''; return; }
      const now=performance.now();
      if(now-this.fpsT<500) return; this.fpsT=now;
      el.textContent=String(Math.round(fps));
      el.style.color=fps>=50?'#8fe3a8':(fps>=30?'#ffd97c':'#ff9a8a');
    }catch(e){}
  },
  refresh:function(){ try{ if(this.open) this.show(); }catch(e){} }
};

// ============================================================================
// INSTALL — wrap factories + input + HUD + game class (runs at module eval)
// ============================================================================
function SK_Install(){
  try{ SK_Q.ensure(); }catch(e){}
  // factory wraps (must run before any P3 is constructed)
  try{
    const SK_e3orig=e3;
    e3=function(){
      try{
        if(qs.body) return qs;
        SK_JetGeo.setFromTier();
        return SK_BuildJetGeo();
      }catch(e){
        try{ qs.body=qs.accent=qs.dark=qs.glass=null; }catch(ex){}
        return SK_e3orig();
      }
    };
  }catch(e){ SK_Warn('fx: e3 wrap failed',e); }
  try{
    const SK_E3orig=E3;
    E3=function(s){ try{ return SK_CloudsMake(s); }catch(e){ SK_Warn('fx: clouds fallback',e); return SK_E3orig(s); } };
  }catch(e){ SK_Warn('fx: E3 wrap failed',e); }
  // input feel
  try{
    const SK_u3orig=u3;
    u3=function(s){ SK_u3orig(s); SK_InputPost(s); };
  }catch(e){ SK_Warn('fx: u3 wrap failed',e); }
  // hud throttle
  try{
    const SK_c3orig=c3;
    c3=function(s,t){ if(SK_HUDSkip()) return; SK_c3orig(s,t); };
  }catch(e){ SK_Warn('fx: c3 wrap failed',e); }
  // game class hook (subclass calls SK_OnGame synchronously after construction)
  try{
    SK_P3orig=P3;
    SK_updateOrig=P3.prototype.update; SK_renderOrig=P3.prototype.render; SK_disposeOrig=P3.prototype.dispose;
    P3=class extends SK_P3orig{
      constructor(t,n,a){ super(t,n,a); try{ SK_OnGame(this); }catch(e){ SK_Warn('fx: onGame hook failed',e); } }
    };
    SK_P3orig.prototype.update=function(t){
      try{ SK_FrameBegin(this,t); }catch(e){}
      SK_updateOrig.call(this,t);
      try{ SK_FrameEnd(this,typeof t==='number'?t:0.016); }catch(e){}
    };
    SK_P3orig.prototype.render=function(){
      try{
        const post=SK_State.post;
        if(post&&post.ok&&SK_Q.postNeeded()){ post.render(this,SK_renderOrig,SK_Env); return; }
      }catch(e){ SK_Warn('fx: render hook failed',e); }
      SK_renderOrig.call(this);
    };
    SK_P3orig.prototype.dispose=function(){
      try{ SK_Teardown(); }catch(e){}
      SK_disposeOrig.call(this);
    };
  }catch(e){ SK_Warn('fx: P3 wrap failed',e); }
  // resize alongside the game
  try{
    window.addEventListener('resize',function(){ try{ if(SK_State.game) SK_Sizes.apply(SK_State.game); }catch(e){} });
    window.addEventListener('orientationchange',function(){ try{ setTimeout(function(){ if(SK_State.game) SK_Sizes.apply(SK_State.game); },250); }catch(e){} });
  }catch(e){}
  // gear UI is available in the menu too (quality can be set before launch)
  try{ SK_UI.attach(); }catch(e){}
  // public API
  try{
    window.SKYSTRIKE_FX={
      version:'1.0.0',
      get tier(){ return SK_Q.tier; }, get fps(){ return SK_Q.fps; }, get scale(){ return SK_Q.scale; },
      setMode:function(m){ SK_Store.set('mode',m); SK_ApplyTier(SK_Q.resolve(),'api'); },
      set:function(k,v){ SK_Store.set(k,v); if(k==='reflection') SK_ReflToggle(); },
      selfTest:function(){ return SK_UI.selfTest(); },
      stats:function(){ return SK_UI.quickStatus(); },
      panel:function(){ SK_UI.show(); }
    };
  }catch(e){}
}
try{ SK_Install(); }catch(e){ try{ console.warn('fx: install failed',e); }catch(ex){} }
// </SKYSTRIKE_FX_V1>
