// The speed setting scales simulated time, never the numerical step.
// Remainders are fractions of a fixed tick used to interpolate video frames.
export const HZ=180;

export class PoolClock {
  tick=0;
  fraction=0;
  previous=null;
  bucket=null;
  frames=0;
  fps=null;
  sampleTick=0;
  speed=null;
  stepMs=0;

  advance(now,rate){
    const ms=this.previous===null?0:Math.min(100,Math.max(0,now-this.previous));
    this.previous=now;
    // Never magnify a missed frame into an ever longer queue of work.
    // Keep the 1/180 s physics step and sacrifice wall-clock speed when
    // needed. Carry only the sub-tick interpolation phase across frames.
    const limit=Math.max(1,Math.floor(18/Math.max(.05,this.stepMs)));
    this.fraction+=Math.min(limit,ms*HZ*rate/1000);
    const steps=Math.floor(this.fraction+1e-10);
    this.fraction=Math.max(0,this.fraction-steps);
    this.tick+=steps;
    return steps;
  }
  measured(steps,ms){
    if(!steps)return;
    const cost=ms/steps;
    const gain=cost>this.stepMs ? .32 : .12;
    this.stepMs+=gain*(cost-this.stepMs);
  }
  // Called exactly once after drawing the visible scene. The caustics
  // pass and the 180 Hz physics loop must not inflate the counter.
  rendered(now){
    if(this.bucket===null){
      this.bucket=now;
      this.sampleTick=this.tick;
      return;
    }
    this.frames++;
    const elapsed=now-this.bucket;
    if(elapsed>=600){
      this.fps=Math.round(1000*this.frames/elapsed);
      this.speed=(this.tick-this.sampleTick)*1000/(HZ*elapsed);
      this.sampleTick=this.tick;
      this.bucket=now;
      this.frames=0;
    }
  }
  suspend(){
    this.previous=null;
    this.bucket=null;
    this.frames=0;
    this.fps=0;
    this.speed=null;
    this.stepMs=0;
  }
}
