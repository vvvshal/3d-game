// Logic tests for fx/skfx.js pure parts (quality, input curves, GLSL builders).
// Runs the file in a sandbox with stubbed browser globals + dummy bundle names.
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, 'skfx.js'), 'utf8');

const store = {};
const sandbox = {
  console,
  navigator: { userAgent: 'node-test', platform: '', maxTouchPoints: 0 },
  window: {
    matchMedia: () => ({ matches: false }),
    screen: { width: 1920, height: 1080 },
    addEventListener() {}, innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 1,
  },
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
  document: {
    createElement: () => ({ style: {}, addEventListener() {}, querySelector: () => null }),
    head: { appendChild() {} }, body: { appendChild() {} },
  },
  // dummy bundle bindings so SK_Install wraps succeed harmlessly
  E3: function (s) { return { dummy: s }; },
  e3: function () { return {}; },
  u3: function () {}, c3: function () {},
  P3: class {},
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: 'skfx.js' });

let fails = 0;
function check(cond, msg) {
  console.log((cond ? 'PASS ' : 'FAIL ') + msg);
  if (!cond) fails++;
}
const Q = vm.runInContext('SK_Q', sandbox);

// ---- quality resolution ----
vm.runInContext("SK_Store.set('mode','high')", sandbox);
check(Q.resolve() === 'high', 'manual high');
vm.runInContext("SK_Store.set('mode','auto'); SK_Dev.isMobile=false; SK_Dev.weak=false;", sandbox);
check(Q.resolve() === 'high', 'auto desktop -> high');
vm.runInContext('SK_Dev.isMobile=true; SK_Dev.weak=false;', sandbox);
check(Q.resolve() === 'medium', 'auto mobile -> medium');
vm.runInContext('SK_Dev.weak=true;', sandbox);
check(Q.resolve() === 'low', 'auto weak mobile -> low');
vm.runInContext('SK_Dev.isMobile=false; SK_Dev.weak=false;', sandbox);

// ---- input curves ----
const dz = vm.runInContext('SK_dz', sandbox);
check(dz(0.05, 0.07) === 0, 'deadzone blocks small');
check(Math.abs(dz(0.5, 0.0) - 0.5) < 1e-9, 'deadzone passthrough at 0');
check(Math.abs(dz(1, 0.1) - 1) < 1e-9, 'deadzone rescales max');
check(dz(-0.5, 0.1) < 0, 'deadzone keeps sign');
const expo = vm.runInContext('SK_expo', sandbox);
check(Math.abs(expo(0.5, 1) - 0.5) < 1e-9, 'expo neutral at 1.0');
check(expo(0.5, 1.5) > 0.5, 'expo boosts with sensitivity > 1');
check(expo(0.5, 0.6) < 0.5, 'expo tames with sensitivity < 1');

// ---- tiers sane ----
const T = vm.runInContext('SK_T', sandbox);
check(T.high.oceanSeg > T.medium.oceanSeg && T.medium.oceanSeg > T.low.oceanSeg, 'ocean segs tiered');
check(T.high.clouds > T.medium.clouds && T.medium.clouds > T.low.clouds, 'cloud counts tiered');
check(T.low.reflection === false && T.low.samples === 0, 'low disables heavy fx');
check(T.low.bloom === true && T.low.bloomGain < T.medium.bloomGain, 'low gets lite post');
check(T.high.bloomGain > T.medium.bloomGain, 'bloom gains tiered');
check(T.high.samples === 4 && T.low.samples === 0, 'msaa tiered');

// ---- effect values + input presets ----
vm.runInContext("SK_Store.set('mode','high'); SK_Q.ensure(); SK_Q.setTier('high');", sandbox);
check(Math.abs(vm.runInContext("SK_EffVal('bloom')", sandbox) - T.high.bloomGain) < 1e-9, 'effval tier gain');
vm.runInContext("SK_Store.set('bloomOv',0.25);", sandbox);
check(vm.runInContext("SK_EffVal('bloom')", sandbox) === 0.25, 'effval override wins');
vm.runInContext("SK_Store.set('bloomOv',null);", sandbox);
const PRE = vm.runInContext('SK_InputPRE', sandbox);
check(PRE.smooth.resp < PRE.balanced.resp && PRE.balanced.resp < PRE.aggressive.resp, 'input presets ordered');
check(vm.runInContext("SK_Btn.yawL", sandbox) === false, 'rudder buttons default off');

// ---- GLSL builders ----
function glsl(name, call) {
  const s = vm.runInContext(call, sandbox);
  const open = (s.match(/{/g) || []).length, close = (s.match(/}/g) || []).length;
  check(open === close && open >= 1, name + ' braces balanced (' + open + ')');
  check(/void\s+main\s*\(/.test(s), name + ' has main');
  check(s.indexOf('${') < 0 && s.indexOf('`') < 0, name + ' no template/backtick');
  return s;
}
const ov = glsl('oceanVert', 'SK_OceanVert()');
const of = glsl('oceanFrag', "SK_OceanFrag(3,2.4)");
const sv = glsl('skyVert', 'SK_SkyVert()');
const sf = glsl('skyFrag', 'SK_SkyFrag(4)');
glsl('postVert', 'SK_PostVert()');
glsl('bright', 'SK_BrightFrag()');
glsl('blur', 'SK_BlurFrag()');
glsl('comp', 'SK_CompFrag()');
const cp = glsl('copy', 'SK_CopyFrag()');
for (const v of ['vWorldPos', 'vNormal', 'vHeight', 'vRefl']) {
  check(ov.indexOf(v) >= 0 && of.indexOf(v) >= 0, 'ocean varying ' + v + ' both stages');
}
check(sv.indexOf('vDir') >= 0 && sf.indexOf('vDir') >= 0, 'sky varying vDir both stages');
check(of.indexOf('for(int i=0;i<3;i++)') >= 0, 'ocean octaves injected');
check(sf.indexOf('for(int i=0;i<4;i++)') >= 0, 'sky octaves injected');
check(of.indexOf('fog_fragment') >= 0 && of.indexOf('tonemapping_fragment') >= 0 && of.indexOf('colorspace_fragment') >= 0, 'ocean keeps three chunks');
check(cp.indexOf('tonemapping_fragment') >= 0 && cp.indexOf('colorspace_fragment') >= 0, 'copy keeps output chunks');
for (const inc of ['fog_pars_vertex', 'fog_vertex', 'fog_pars_fragment', 'fog_fragment']) {
  check(ov.indexOf(inc) >= 0 || of.indexOf(inc) >= 0, 'ocean keeps ' + inc);
}

// ---- store round-trip ----
vm.runInContext("SK_Store.set('sensitivity',1.8); SK_Store.set('mode','low');", sandbox);
{
  const saved = JSON.parse(store['skystrike-fx-v1'] || '{}');
  check(Math.abs(saved.sensitivity - 1.8) < 1e-9 && saved.mode === 'low', 'store persists settings');
}

console.log('---');
if (fails) { console.log('FAILURES: ' + fails); process.exit(1); }
console.log('ALL LOGIC TESTS PASSED');
