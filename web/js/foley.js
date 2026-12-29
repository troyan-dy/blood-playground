// Filtered noise for wind, edge chatter and impacts. Starts on a user gesture.
import {rng,save,saved} from "./common.js";
export function foley(){
  let ctx,bus,buffer,wind,edge;
  let enabled=saved("sound",true);
  function source(type,hz,level,loop=true){
    const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
    src.buffer=buffer;src.loop=loop;
    filter.type=type;filter.frequency.value=hz;filter.Q.value=.47;
    gain.gain.value=level;
    src.connect(filter).connect(gain).connect(bus);src.start();
    return {gain:gain.gain,hz:filter.frequency,src};
  }
  function begin(){
    if(!window.AudioContext||!enabled)return;
    if(ctx){ctx.resume();return;}
    ctx=new AudioContext();bus=ctx.createGain();bus.connect(ctx.destination);
    buffer=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate);
    const data=buffer.getChannelData(0),rand=rng(5021);
    for(let i=0;i<data.length;i++)data[i]=rand()*2-1;
    wind=source("lowpass",270,0);edge=source("bandpass",1800,0);
  }
  function update(r){
    if(!ctx)return;
    const t=ctx.currentTime, speed=(r?.speed||0)/32;
    wind.gain.setTargetAtTime(speed*.33,t,.12);
    wind.hz.setTargetAtTime(175+speed*350,t,.13);
    const surface=r&&!r.air?speed*(.057+.122*Math.abs(r.edge)+.177*r.brake):0;
    edge.gain.setTargetAtTime(surface,t,.025);
    edge.hz.setTargetAtTime(1100+speed*1900,t,.045);
  }
  function hit(hard) {
    if(!enabled||!ctx)return;
    const s=source("lowpass",hard?420:1530,hard ? .74:.34,false);
    s.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+.56);
    s.src.stop(ctx.currentTime+.6);
  }
  return {begin,update,hit,get enabled(){return enabled;},toggle(){
    enabled=!enabled;save("sound",enabled);if(enabled)begin();
    if(ctx)bus.gain.setTargetAtTime(enabled?1:0,ctx.currentTime,.02);
  }};
}
