// Capture the actual local demos in a clean browser profile. No desktop capture.
import {chromium} from "playwright";
import {mkdir} from "node:fs/promises";
import {once} from "node:events";
import {spawn} from "node:child_process";
import assert from "node:assert/strict";
import {performance} from "node:perf_hooks";

await mkdir("dist",{recursive:true});
const flags=["--enable-gpu","--disable-background-timer-throttling"];
if(process.platform==="win32")flags.push("--use-angle=d3d11");
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||"chrome",headless:true,args:flags});
const w=1600,h=900,rate=30;
const p=await browser.newPage({viewport:{width:w,height:h},locale:"ru-RU",deviceScaleFactor:1});
let errors=[];
p.on("console",m=>{if(m.type()==="error")errors.push(m.text().slice(0,200))});
p.on("pageerror",err=>errors.push(err.message));
const client=await p.context().newCDPSession(p);
const video=spawn("ffmpeg",["-hide_banner","-loglevel","error","-y","-f","image2pipe","-c:v","mjpeg","-framerate",String(rate),"-i","pipe:0","-c:v","libx264","-preset","fast","-crf","17","-pix_fmt","yuv420p","-an","-movflags","+faststart","dist/Blood-Playground.mp4"],{stdio:["pipe","ignore","inherit"],windowsHide:true});
const exit=once(video,"exit");
let batch=null,index=0;
client.on("Page.screencastFrame",frame=>{
  void client.send("Page.screencastFrameAck",{sessionId:frame.sessionId}).catch(()=>{});
  if(!batch)return;
  const t=performance.now();
  if(batch.length&&t-batch.at(-1).time<20)return;
  batch.push({time:t,frame:Buffer.from(frame.data,"base64")});
});
async function capture(name,fn){
  const frames=[];
  batch=frames;
  const start=performance.now();
  await client.send("Page.startScreencast",{format:"jpeg",quality:95,maxWidth:w,maxHeight:h,everyNthFrame:1});
  await fn();
  const length=performance.now()-start;
  batch=null;
  await client.send("Page.stopScreencast");
  assert.ok(frames.length>0,name+" missing");
  let j=0;
  for(let i=0;i<Math.round(rate*length/1000);i++){
    const sample=start+i*1000/rate;
    while(j+1<frames.length&&frames[j+1].time<=sample)j++;
    if(!video.stdin.write(frames[j].frame))await once(video.stdin,"drain");
    index++;
  }
  console.log(name,length.toFixed(0)+"ms",frames.length+" live frames",index+" total");
}
async function load(path){
  await p.goto("http://127.0.0.1:8787"+path);
  await p.evaluate(()=>document.fonts.ready);
}
const wait=ms=>p.waitForTimeout(ms);
async function start(){
  await p.mouse.move(7,833);
  await p.click("#demo");
  await p.waitForSelector("#demoBadge:visible");
  await p.mouse.move(7,833);
  await wait(210);
}
async function menu(){
  await p.keyboard.press("Escape");
  await p.click("#exit");await p.click("#next");
}
try{
  await load("/");await p.waitForSelector("#start:enabled");await wait(300);
  await capture("FIRN",()=>wait(1700));
  await start();await capture("day",()=>wait(4200));
  await menu();await start();await wait(4750);
  await p.keyboard.press("c");await wait(1800);
  await capture("dusk",()=>wait(4800));
  await menu();await start();await wait(3450);
  await capture("night",()=>wait(3900));
  await load("/lab");await p.waitForSelector("#health.online");await wait(290);
  await capture("PULSE",async()=>{
    await wait(880);
    await p.getByRole("button",{name:/fib\/93/}).click();await wait(1820);
    await p.selectOption("#seconds","3");
    await p.click("#run");
    await wait(3700);
  });
  await load("/pool");await p.waitForSelector("#splash:visible");await wait(810);
  await capture("AQUA",async()=>{
    await wait(520);
    await p.click("#pour");
    await p.mouse.move(717,472);await p.mouse.down();
    await wait(1890);
    await p.mouse.move(914,446,{steps:46});
    await wait(1410);
    await p.mouse.up();
    await p.mouse.move(1235,304);await p.mouse.down();
    await wait(1920);
    await p.mouse.up();await wait(800);
    await p.click("#pour");
    await p.click("#swell");await wait(1340);
  });
  await p.click("#perspective");await p.click("#perspective");await wait(170);
  await capture("waves",async()=>{
    await p.click("#drop");await wait(2370);
    await p.click(".view-code");await wait(1760);
  });
  assert.deepEqual(errors,[]);
}finally{
  video.stdin.end();
  await browser.close();
  assert.equal((await exit)[0],0);
}
