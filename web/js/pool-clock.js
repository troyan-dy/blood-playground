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

  advance(now,rate){
    const ms=this.previous===null?0:Math.min(100,Math.max(0,now-this.previous));
    this.previous=now;
    this.fraction+=ms*HZ*rate/1000;
    const steps=Math.floor(this.fraction+1e-10);
    this.fraction=Math.max(0,this.fraction-steps);
    this.tick+=steps;
    return steps;
  }
  // Called exactly once after drawing the visible scene. The caustics
  // pass and the 180 Hz physics loop must not inflate the counter.
  rendered(now){
    if(this.bucket===null){
      this.bucket=now;
      return;
    }
    this.frames++;
    const elapsed=now-this.bucket;
    if(elapsed>=600){
      this.fps=Math.round(1000*this.frames/elapsed);
      this.bucket=now;
      this.frames=0;
    }
  }
  suspend(){
    this.previous=null;
    this.bucket=null;
    this.frames=0;
    this.fps=0;
  }
}
