import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {hydraulics} from "../web/js/hydraulics.js";

const mod=await WebAssembly.compile(await readFile("web/pool.wasm"));
async function fields(name){
  const source=await readFile("pool/"+name.toLowerCase()+".blood","utf8");
  return [...source.split("pub struct "+name+" {")[1].split("}")[0].matchAll(/pub (\w+):/g)].map(t=>t[1]);
}
const jetNames=await fields("Jet"),ballNames=await fields("Ball");

async function create(){
  const e=(await WebAssembly.instantiate(mod)).exports;
  e.__wasm_call_ctors?.();
  const sys=hydraulics(e,ballNames,jetNames);
  const {grid,size:n,bp,ball,jet,film:deck,heights:surface}=sys;
  const cellArea=(50/e.pool_deck_width())**2;
  const sum=arr=>arr.reduce((a,b)=>a+b,0);
  function step(steps,q=0,x=0,z=0){
    for(let i=0;i<steps;i++)sys.step(x,z,q,1.4,.85);
  }
  const poolLitres=()=>sum(surface)*1000/576-ball.displaced*1000;
  const deckLitres=()=>sum(deck)*1000*cellArea;
  function balance(litres,epsilon=.002){
    const accounted=poolLitres()+deckLitres()+sys.seepage()*1000+jet.overflow_l+jet.loft_l+jet.flight_l;
    assert.ok(Math.abs(accounted-litres)<epsilon,`accounted ${accounted} L of ${litres} L`);
    const metered=jet.basin_l+jet.deck_l-jet.runoff_l+jet.flight_l;
    assert.ok(Math.abs(metered-litres)<epsilon,`metered ${metered} L of ${litres} L`);
  }
  return {ball,jet,surface,deck,step,balance,sys,cellArea,poolLitres,deckLitres,
    drop:d=>e.pool_drop(grid,n,bp,0,0,d),
    pull:(x,z)=>e.pool_pull(bp,x,z),density:d=>e.pool_density(bp,d)};
}

test("all emitted water lands once, even if the nozzle moves or is released",async()=>{
  const t=await create();
  t.step(40,18,-2,0);
  assert.equal(t.jet.basin_l,0);
  t.balance(4);
  t.step(36,18,6,0);
  assert.ok(t.jet.basin_l>0);
  assert.equal(t.jet.deck_l,0);
  t.step(104,18,6,0);
  t.balance(18);
  assert.ok(t.jet.flight_l>5);
  t.step(270);
  assert.equal(t.jet.active,0);
  assert.ok(t.jet.deck_l>7&&t.jet.basin_l>4);
  t.balance(18);
  assert.ok(Math.abs(t.poolLitres()+t.jet.spill_l-t.jet.basin_l)<.001);
});

test("water keeps flowing along the deck after shutoff and leaves a wet stain",async()=>{
  const t=await create();
  function covered(){
    let cells=0,stained=0,firstMoment=0;
    for(let i=0;i<t.deck.length;i++){
      if(t.deck[i]>.0001)cells++;
      if(t.sys.wetness[i]>.05&&t.deck[i]<.00001)stained++;
      firstMoment+=t.deck[i]*((i%t.sys.boards+.5)*50/t.sys.boards-25);
    }
    return {area:cells*t.cellArea,stained,centroid:firstMoment*t.cellArea*1000/t.deckLitres()};
  }
  t.step(180,18,7,0);
  t.step(216);
  assert.equal(t.jet.active,0);
  const wet=t.deckLitres(),before=covered();
  t.balance(18);
  t.step(360);
  const after=covered();
  assert.equal(t.poolLitres(),0);
  assert.ok(t.surface.every(h=>h===0));
  assert.ok(t.deck.every(h=>h>=0));
  assert.ok(t.deckLitres()>0&&t.deckLitres()<wet);
  assert.ok(after.area>before.area+.2);
  assert.ok(after.centroid>before.centroid+.03);
  assert.ok(after.stained>0);
  t.balance(18);
});

test("splash, runoff and seepage at the coping account for the whole 40 L",async()=>{
  const t=await create();
  t.step(180,40,4.27,0);
  assert.ok(t.jet.primary>1000&&t.jet.active>t.jet.primary);
  t.balance(40);
  t.step(360);
  assert.ok(t.jet.runoff_l>1&&t.jet.deck_l>20);
  assert.ok(t.poolLitres()>1&&t.deckLitres()>1&&t.sys.seepage()>0);
  t.balance(40);
});

test("spray cannot start inside the coping before it has cleared the wall",async()=>{
  const t=await create(),{parcels,stride}=t.sys;
  let samples=0;
  for(let n=0;n<200;n++){
    t.step(1,18,3.99,0);
    for(let i=0;i<t.jet.active*stride;i+=stride){
      if(parcels[i+7]!==2||parcels[i+12]!==0)continue;
      samples++;
      const x=Math.abs(parcels[i]),z=Math.abs(parcels[i+2]);
      if((x>=4||z>=2.5)&&x<4.375&&z<2.875)assert.ok(parcels[i+1]>=.212);
    }
  }
  assert.ok(samples>200);
  t.balance(20);
});

test("a shallow corner splash and concentrated jet stay above the floor and below the rim",async()=>{
  const t=await create();
  t.sys.splash(3.999,2.499,.345,.175);
  for(let i=0;i<240;i++){
    t.sys.step(3.99,2.49,i<60?0:40,.45,0);
    for(let z=108;z<120;z++){
      for(let x=180;x<192;x++){
        const h=t.surface[z*192+x];
        assert.ok(h>=-.32&&h<=.196,`corner height ${h} on tick ${i}`);
      }
    }
  }
  assert.ok(t.sys.memory.every(Number.isFinite));
  t.balance(40);
});

test("an impact transfers mass to a crown and the falling drops come back",async()=>{
  const t=await create();
  t.sys.splash(0,0,.42,.225);
  t.step(26);
  const {stride,parcels}=t.sys;
  let high=0,rising=0;
  for(let i=0;i<t.jet.active*stride;i+=stride){
    if(parcels[i+1]>.08)high++;
    if(parcels[i+9]>0)rising++;
  }
  assert.ok(high>30&&rising>100&&t.jet.loft_l>.1);
  assert.ok(t.poolLitres()<-.1);
  t.balance(0);
  t.step(360);
  assert.equal(t.jet.active,0);
  t.balance(0);
});

test("rain falls before wetting surfaces and remains separate from the jet meter",async()=>{
  const t=await create();
  for(let i=0;i<30;i++){t.sys.rain(.2);t.step(1);}
  assert.equal(t.jet.basin_l+t.jet.deck_l,0);
  const emitted=t.jet.flight_l;
  t.step(120);
  assert.equal(t.jet.active,0);
  assert.ok(t.jet.rain_pool_l>0&&t.jet.rain_deck_l>0);
  assert.ok(t.sys.ripple.some(value=>Math.abs(value)>1e-7));
  assert.ok(t.sys.wetness.some(value=>value>0));
  assert.ok(Math.abs(t.jet.rain_pool_l+t.jet.rain_deck_l-emitted)<1e-6);
  t.balance(emitted,.00001);
});

test("replaying the same pour after reset gives the same parcels and both basins",async()=>{
  const t=await create();
  function run(){
    t.step(80,9,-2,0);
    t.step(110,9,-6,-3.5);
    return [t.jet.active,t.jet.basin_l,t.jet.deck_l,t.jet.loft_l,t.deckLitres(),
      ...t.sys.parcels.subarray(0,12),t.surface[12124]];
  }
  const a=run();
  assert.ok(a[0]>0&&a[1]>0&&a[2]>0);
  t.sys.reset();
  assert.equal(t.jet.active,0);
  assert.ok(t.sys.memory.every(v=>v===0)&&t.sys.wetness.every(v=>v===0));
  assert.deepEqual(run(),a);
});

test("a centred drop settles within a centimetre, then the stream pushes the ball",async()=>{
  const t=await create();
  t.drop(.29);t.step(1800);
  // The initial fall now launches an asymmetric crown. Measure both the
  // residual displacement and actual resting speed after the drops return.
  assert.equal(t.jet.active,0);
  assert.ok(Math.hypot(t.ball.x,t.ball.z)<.01);
  assert.ok(Math.hypot(t.ball.vx,t.ball.vz)<.0005);
  t.balance(0);
  t.step(100,22);
  assert.ok(Math.hypot(t.ball.vx,t.ball.vz)>.1);
  t.step(360);
  assert.ok(Math.hypot(t.ball.x,t.ball.z)>.15);
  assert.equal(t.jet.active,0);
  t.balance(22*100/180);
  const before=t.ball.y;
  t.density(1.6);assert.equal(t.ball.y,before);
  t.step(630);assert.ok(Math.abs(t.ball.y+1.4-t.ball.radius)<.0005);
  t.density(.3);t.step(600);
  assert.ok(t.ball.y>0);
});

test("a flick spins the ball, drag slows it, and an inelastic wall reverses it",async()=>{
  const t=await create();
  t.drop(.29);t.step(1400);
  for(let i=0;i<42;i++){t.pull(3.8,0);t.step(1);}
  const x=t.ball.x,v=t.ball.vx;
  t.step(22);
  assert.ok(t.ball.x>x&&t.ball.vx>0&&t.ball.vx<v&&t.ball.spin_z<0);
  let bounced=false;
  for(let i=0;i<600;i++){
    const last=t.ball.vx;
    t.step(1);
    assert.ok(t.ball.x<=4-t.ball.radius+.000001);
    if(last>0&&t.ball.vx<0){
      assert.ok(Math.abs(t.ball.vx)<last);
      bounced=true;
      break;
    }
  }
  assert.ok(bounced);
});

// Optional endurance run. It passes the 11 cm skimmer threshold without
// fast-forwarding, presetting counters or overwriting any of the grids.
if(process.env.AQUA_STRESS==="1")test("112 seconds at 40 L/s with a shallow basin and no damping",async()=>{
  const t=await create(),frames=180*112;
  for(let n=0;n<frames+440;n++){
    t.sys.step(0,0,n<frames?40:0,.45,0);
    if(n%1800===1799){
      t.balance((n+1)*40/180,.01);
      assert.ok(t.sys.memory.every(Number.isFinite));
      assert.ok(t.surface.every(h=>h>=-.32&&h<=.196));
    }
  }
  assert.equal(t.jet.active,0);
  assert.ok(Math.abs(t.jet.overflow_l-80)<.01);
  assert.ok(Math.abs(t.poolLitres()-4400)<.01);
  t.balance(4480,.01);
});
