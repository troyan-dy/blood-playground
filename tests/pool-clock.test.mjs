import test from "node:test";
import assert from "node:assert/strict";
import {PoolClock,HZ} from "../web/js/pool-clock.js";

test("animation rate controls simulated seconds, not the FPS counter",()=>{
  for(const fps of [30,60,90,120,144,280]){
    for(const rate of [.1,.5,1,1.35,2]){
      const clock=new PoolClock();
      let steps=0;
      for(let i=0;i<=fps*2;i++){
        const now=i*1000/fps;
        steps+=clock.advance(now,rate);
        assert.ok(clock.fraction>=0&&clock.fraction<1);
        clock.rendered(now);
      }
      assert.equal(steps,Math.round(HZ*rate*2));
      assert.equal(clock.fps,fps);
    }
  }
});

test("pause discards wall time and restores interpolation at the same point",()=>{
  const clock=new PoolClock();
  assert.equal(clock.advance(0,.1),0);
  assert.equal(clock.advance(10,.1),0);
  const fraction=clock.fraction;
  clock.suspend();
  assert.equal(clock.fps,0);
  assert.equal(clock.advance(60_000,.1),0);
  assert.equal(clock.fraction,fraction);
  assert.equal(clock.advance(60_050,.1),1);
  assert.equal(clock.advance(70_000,2),36);
});

test("overload bounds catch-up, reports real speed and recovers without fast-forward",()=>{
  const clock=new PoolClock();
  clock.advance(0,2);clock.rendered(0);
  for(let i=1;i<=60;i++){
    const n=clock.advance(i*20,2);
    clock.measured(n,n*7);
    clock.rendered(i*20);
    if(i>10)assert.equal(n,2);
  }
  assert.equal(clock.fps,50);
  assert.ok(Math.abs(clock.speed-100/HZ)<.001);
  for(let i=1;i<=60;i++){
    const n=clock.advance(1200+i*20,2);
    assert.ok(n<=8);
    clock.measured(n,n*.4);
    clock.rendered(1200+i*20);
  }
  assert.ok(Math.abs(clock.speed-2)<.01);
  clock.suspend();
  assert.equal(clock.speed,null);
});
