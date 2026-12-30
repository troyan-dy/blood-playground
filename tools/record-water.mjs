// Reproducible, silent macro views of the real offline AQUA. Sample the
// application at a fixed presentation rate so encoder speed cannot advance
// the simulation. No frame interpolation and no FPS display during capture.
import {chromium} from "playwright";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {mkdir,rename} from "node:fs/promises";
import assert from "node:assert/strict";

const review=process.argv.includes("--review");
const args=["--enable-gpu","--disable-background-timer-throttling","--disable-gpu-shader-disk-cache"];
if(process.platform==="win32")args.push("--use-angle=d3d11");
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||"chrome",args});
const page=await browser.newPage({viewport:{width:1920,height:1080},locale:"ru-RU",deviceScaleFactor:1});
const errors=[];
page.on("pageerror",err=>errors.push(err.message));
page.on("console",msg=>{if(["warning","error"].includes(msg.type()))errors.push(msg.text().slice(0,800));});
const frames=60,out="dist/AQUA.mp4",render="dist/AQUA-render.mp4";
await mkdir(".local/qa",{recursive:true});
await page.context().setOffline(true);
await page.addInitScript(()=>{
  let time=0,callbacks=[];
  window.requestAnimationFrame=cb=>callbacks.push(cb);
  window.drawWater=ms=>{
    time+=ms;
    const queue=callbacks;callbacks=[];
    for(const cb of queue)cb(time);
  };
});
const encoder=review?null:spawn("ffmpeg",[
  "-hide_banner","-loglevel","error","-y","-f","image2pipe","-c:v","mjpeg","-framerate",String(frames),"-i","pipe:0",
  "-vf","scale=in_range=full:out_range=tv:out_color_matrix=bt709","-c:v","libx264","-threads","4","-preset","fast",
  "-crf","18","-pix_fmt","yuv420p","-colorspace","bt709","-color_trc","bt709","-color_primaries","bt709",
  "-an","-movflags","+faststart",render
],{windowsHide:true,stdio:["pipe","ignore","inherit"]});
const exit=encoder?once(encoder,"exit"):null;
let total=0;
const click=id=>page.evaluate(id=>document.getElementById(id).click(),id);
const input=(id,value)=>page.evaluate(([id,value])=>{
  const el=document.getElementById(id);
  el.value=value;el.dispatchEvent(new Event("input"));
},[id,value]);
const tick=ms=>page.evaluate(ms=>window.drawWater(ms),ms);
const move=(x,y)=>page.mouse.move(x*1.2,y*1.2);
async function pour(x,y,q,speed){
  await click("clear");await click("pour");
  await input("timeScale",speed);await input("flow",q);
  await move(x,y);await page.mouse.down();
}
async function shot(name,seconds,track){
  const count=Math.round(seconds*frames);
  for(let i=0;i<count;i++){
    if(track)await track(i/count);
    await tick(1000/frames);
    if(review){
      if(i===Math.floor(count*.78))await page.screenshot({path:".local/qa/aqua-"+name+".jpg",quality:96});
    }else{
      const data=await page.screenshot({type:"jpeg",quality:97});
      if(!encoder.stdin.write(data))await once(encoder.stdin,"drain");
    }
    total++;
  }
  console.log(name,total,"frames");
}
try{
  await page.goto(pathToFileURL(resolve("dist/offline/pool.html")).href);
  await page.waitForSelector("#pour:visible");
  await page.evaluate(()=>document.fonts.ready);
  await page.addStyleTag({content:".mast,#experiment{visibility:hidden!important}.water:after{display:none}"});
  await tick(0);
  await pour(694,499,24,.5);
  await shot("stream",1.65);
  await shot("swing",1.6,t=>move(694+115*(1-Math.cos(Math.PI*t))*.5,499-43*Math.sin(Math.PI*t*.5)));
  await click("detail");await input("timeScale",.25);
  await shot("plume",2.3);
  await page.mouse.up();await click("pour");await input("timeScale",.55);
  await shot("return",1.65);
  await pour(310,608,24,.55);
  await shot("deck",1.45);
  await click("detail");await input("timeScale",.35);
  await shot("sheet",2.05);
  await page.mouse.up();await click("pour");await input("timeScale",.7);
  await shot("spill",1.9);
  await click("detail");await click("pour");
  await move(310,608);await page.mouse.down();
  await shot("trail",2.5,t=>{
    const s=t*t*(3-2*t);
    return move(310+435*s,608+187*s+23*Math.sin(Math.PI*s));
  });
  await shot("arc",1.2,t=>{
    const s=Math.min(1,t*1.35);
    return move(745+157*s,795-265*s*s*(3-2*s));
  });
  await page.mouse.up();await click("pour");
  await shot("runoff",1.3);
  await click("perspective");await click("perspective");
  await input("timeScale",.35);
  await click("drop");await click("detail");
  await shot("ball",3.1);
  await click("clear");await click("perspective");
  await input("timeScale",.25);
  await move(670,431);await page.mouse.down();await page.mouse.up();await click("detail");
  await shot("crown",2.4);
  await input("timeScale",.5);await shot("ripples",1.3);
  assert.deepEqual(errors,[]);
}finally{
  encoder?.stdin.end();
  await browser.close();
  if(exit)assert.equal((await exit)[0],0);
}
if(!review)await rename(render,out);
console.log(review?"Review frames":out,total/frames,"s");
