import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {alloc,record} from "../web/js/common.js";

const mod=await WebAssembly.compile(await readFile("web/pool.wasm"));
async function fields(name){
  const source=await readFile("pool/"+name.toLowerCase()+".blood","utf8");
  return [...source.split("pub struct "+name+" {")[1].split("}")[0].matchAll(/pub (\w+):/g)].map(t=>t[1]);
}
const jetNames=await fields("Jet"),ballNames=await fields("Ball");

async function create(){
  const e=(await WebAssembly.instantiate(mod)).exports;
  e.__wasm_call_ctors?.();
  const n=e.pool_size(),cells=e.pool_deck_cells(),path=e.pool_trail_size();
  const grid=alloc(e,4*n),bp=alloc(e,e.pool_ball_size()),jp=alloc(e,e.pool_jet_size());
  const dp=alloc(e,cells*8),tp=alloc(e,path*4);
  const ball=record(e,bp,Float32Array,ballNames,e.pool_ball_size());
  const jet=record(e,jp,Float32Array,jetNames,e.pool_jet_size());
  const deck=new Float32Array(e.memory.buffer,dp,cells);
  const surface=new Float32Array(e.memory.buffer,grid,e.pool_cells());
  const sum=arr=>arr.reduce((a,b)=>a+b,0);
  let frame=0;
  function step(steps,q=0,x=0,z=0){
    for(let i=0;i<steps;i++){
      e.pool_pour(grid,n,bp,jp,tp,path,dp,cells*2,x,z,q);
      e.pool_step(grid,n,bp,1.4,.85);
      if(++frame%6===0&&jet.deck_l>0)e.pool_runoff(dp,cells*2);
    }
  }
  return {ball,jet,surface,deck,step,
    poolLitres:()=>sum(surface)*1000/576-ball.displaced*1000,
    deckLitres:()=>sum(deck)*1000/64,
    drop:d=>e.pool_drop(grid,n,bp,0,0,d),
    pull:(x,z)=>e.pool_pull(bp,x,z),density:d=>e.pool_density(bp,d)};
}

test("all emitted water lands once, even if the nozzle moves or is released",async()=>{
  const t=await create();
  t.step(40,18,-2,0);
  assert.equal(t.jet.basin_l,0);
  t.step(22,18,6,0);
  assert.ok(t.jet.basin_l>0);
  assert.equal(t.jet.deck_l,0);
  t.step(118,18,6,0);
  t.step(65);
  assert.equal(t.jet.active,0);
  assert.ok(t.jet.deck_l>8&&t.jet.basin_l>4);
  assert.ok(Math.abs(t.jet.deck_l+t.jet.basin_l-18)<.001);
  assert.ok(Math.abs(t.poolLitres()-t.jet.basin_l)<.001);
  const wet=t.deckLitres();
  const cover=t.deck.filter(h=>h>.00002).length;
  assert.ok(wet>0&&wet<t.jet.deck_l);
  t.step(360);
  assert.ok(t.deckLitres()<wet);
  assert.ok(t.deck.filter(h=>h>.00002).length>cover);
  assert.ok(t.deck.every(h=>h>=0));
});

test("pouring onto the deck leaves the pool still, including beside the rim",async()=>{
  const t=await create();
  t.step(270,40,4.27,0);
  // Close the nozzle before crossing the pool to the opposite side.
  t.step(60);
  t.step(270,40,-7,4.2);
  t.step(60);
  assert.equal(t.poolLitres(),0);
  assert.ok(t.surface.every(h=>h===0));
  assert.ok(Math.abs(t.jet.deck_l-120)<.002);
  assert.ok(t.deckLitres()>0);
});

test("a centred floating ball stays still until water strikes it",async()=>{
  const t=await create();
  t.drop(.29);t.step(1800);
  assert.ok(Math.hypot(t.ball.x,t.ball.z)<.0001);
  t.step(82,22);
  assert.ok(Math.hypot(t.ball.vx,t.ball.vz)>.1);
  t.step(360);
  assert.ok(Math.hypot(t.ball.x,t.ball.z)>.15);
  assert.ok(Math.abs(t.poolLitres()-t.jet.basin_l)<.002);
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
