import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {alloc,record} from "../web/js/common.js";

async function load(path) {
  const wasm=await WebAssembly.compile(await readFile("web/"+path+".wasm"));
  assert.deepEqual(WebAssembly.Module.imports(wasm),[]);
  const e=(await WebAssembly.instantiate(wasm)).exports;
  e.__wasm_call_ctors?.();
  return e;
}
async function names(file,name) {
  const code=(await readFile(file,"utf8")).split("pub struct "+name+" {")[1].split("}")[0];
  return [...code.matchAll(/pub (\w+):/g)].map(m=>m[1]);
}
const app=await load("ride");
const riderNames=await names("game/rider.blood","Rider");
const ballNames=await names("pool/ball.blood","Ball");

function rider(course){
  const ptr=alloc(app,app.firn_size());
  app.firn_start(ptr,course);
  const state=record(app,ptr,Float64Array,riderNames,app.firn_size());
  return {state,step:(turn,bits)=>app.firn_step(ptr,turn,bits)};
}

test("all three Blood courses reach the finish, record airtime and freeze their result",()=>{
  for(let id=0;id<3;id++){
    const {state:r,step}=rider(id);
    let stamp=0,passed=0,missed=0,jumped=0;
    for(let i=0;i<20000&&!r.finished;i++){
      step(0,1);
      assert.ok(r.s>stamp);
      assert.ok(r.y+1e-8>=app.firn_height(id,r.x,r.s));
      stamp=r.s;
      if(r.events&1)passed++;
      if(r.events&2)missed++;
      if(r.events&4)jumped++;
    }
    assert.equal(r.s,app.firn_length(id));
    assert.equal(passed+missed,app.firn_gates(id));
    assert.equal(passed,r.passed);
    assert.equal(jumped,app.firn_kickers(id));
    assert.ok(r.score>0&&r.best_air>1);
    assert.equal(r.finished,1);
    const time=r.time;step(-1,4);assert.equal(r.time,time);
  }
});
test("independent riders follow identical control recordings at 120 Hz",()=>{
  const a=rider(2),b=rider(2);
  for(let i=0;i<8100;i++){
    const turn=Math.cos(i*.024);
    const buttons=i%330===0?4:(i%200<140?1:8);
    a.step(turn,buttons);
    b.step(turn,buttons);
    for(const k of riderNames){
      assert.ok(Number.isFinite(a.state[k]));
      assert.equal(a.state[k],b.state[k]);
    }
    assert.ok(Math.abs(a.state.x-app.firn_center(2,a.state.s))<=app.firn_width(2,a.state.s)+1.10001);
  }
});
test("a landing across the slope causes a fall; a completed half turn is rewarded",()=>{
  for (const [ticks,fall] of [[31,true],[62,false]]){
    const {state:r,step}=rider(0);
    for(let i=0;i<195;i++)step(i<ticks?1:0,i===0?4:8);
    assert.equal(r.falls,Number(fall));
    if(!fall){assert.equal(r.last_trick,180);assert.equal(r.stance,-1);assert.ok(r.score>=335);}
  }
});

const water=await load("pool");
function tank(){
  const e=water,size=e.pool_size(),n=e.pool_cells();
  const ptr=alloc(e,4*size),bp=alloc(e,e.pool_ball_size());
  const grid=new Float32Array(e.memory.buffer,ptr,size);
  const sphere=record(e,bp,Float32Array,ballNames,e.pool_ball_size());
  const heights=grid.subarray(0,n);
  grid.fill(0);e.pool_drop(ptr,size,bp,0,0,0);
  return {
    heights,grid,sphere,
    wave:(x,z,r,amp)=>e.pool_poke(ptr,size,x,z,r,amp),
    drop:(x,z,d)=>e.pool_drop(ptr,size,bp,x,z,d),
    pull:(x,z)=>e.pool_pull(bp,x,z),
    time:(steps,depth=1.4,damping=.65)=>{for(let i=0;i<steps;i++)e.pool_step(ptr,size,bp,depth,damping);},
    volume:()=>heights.reduce((s,v)=>s+v,0)/576,
    close:()=>{e.blood_free(ptr,size*4);e.blood_free(bp,e.pool_ball_size());}
  };
}
test("a symmetric pulse conserves volume and damps after many wall reflections",()=>{
  const t=tank();
  t.wave(0,0,.32,.32);
  t.time(135);
  let largest=0;
  for(let i=0;i<t.heights.length;i++){
    assert.ok(Math.abs(t.heights[i]-t.heights[t.heights.length-1-i])<.000015);
    largest=Math.max(largest,Math.abs(t.heights[i]));
  }
  assert.ok(largest>.0005);
  t.time(2000);
  assert.ok(Math.max(...t.heights)<largest*.09);
  assert.ok(Math.abs(t.volume())<.00001);
  t.close();
});
test("the wavefront travels faster in deeper water",()=>{
  function arrival(depth){
    const t=tank();
    t.wave(-2,0,.28,.3);
    for(let i=0;i<240;i++){
      t.time(1,depth,.02);
      if(Math.abs(t.heights[60*192+96])>.002){t.close();return i;}
    }
    assert.fail("wave did not reach the probe");
  }
  const ratio=arrival(.5)/arrival(2);
  assert.ok(Math.abs(ratio-2)<.18);
});
test("Archimedes equilibrium and integrated displacement for floating and sinking balls",()=>{
  for(const density of [.10,.29,.5,.89,1.3]){
    const t=tank();
    t.drop(1.5,-1,density);t.time(3600);
    const ball=t.sphere;
    const fraction=ball.displaced/(4*Math.PI*ball.radius**3/3);
    assert.ok(Math.abs(fraction-Math.min(density,1))<.002);
    assert.ok(Math.abs(t.volume()-ball.displaced)<.00001);
    if(density>1)assert.ok(Math.abs(ball.y+1.4-ball.radius)<.0001);
    t.drop(0,0,0);assert.ok(Math.abs(t.volume())<.00001);
    t.close();
  }
});
test("extreme legal controls, repeated impacts and tethering do not destabilise the tank",()=>{
  const t=tank();
  t.drop(4,2.5,.1);
  for(let i=0;i<4500;i++){
    t.pull(5*Math.cos(i*.008),4*Math.sin(i*.012));
    if(i%7===0)t.wave(4*Math.sin(i),2.5*Math.cos(i),.25,.25);
    t.time(1,i%260>130?2:.45,.4);
  }
  assert.ok(t.grid.every(Number.isFinite));
  assert.ok(ballNames.every(k=>Number.isFinite(t.sphere[k])));
  assert.ok(Math.abs(t.volume()-t.sphere.displaced)<.0005);
  t.close();
});

test("exhibition rider clears all 69 gates in browser-targeted WebAssembly",()=>{
  const ptr=alloc(app,app.firn_size());
  const r=record(app,ptr,Float64Array,riderNames,app.firn_size());
  let all=0;
  for(let id=0;id<3;id++){
    app.firn_start(ptr,id);
    for(let i=0;i<15000&&!r.finished;i++)app.firn_demo(ptr);
    assert.equal(r.finished,1);assert.equal(r.falls,0);
    assert.equal(r.passed,app.firn_gates(id));
    all+=r.passed;
  }
  assert.equal(all,69);
  app.blood_free(ptr,app.firn_size());
});
