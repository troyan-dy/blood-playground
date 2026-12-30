// Measure actual browser frames separately from the 180 Hz fixed updates.
// Uses a clean profile. No tracing, screenshots or video during the sample.
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {chromium} from "playwright";

const url=process.argv[2]||pathToFileURL(resolve("dist/offline/pool.html")).href;
const args=["--enable-gpu","--disable-background-timer-throttling","--disable-gpu-shader-disk-cache"];
if(process.platform==="win32")args.push("--use-angle=d3d11");
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||"chrome",args});
const page=await browser.newPage({viewport:{width:1440,height:900},locale:"ru-RU"});
const errors=[];
page.on("pageerror",error=>errors.push(error.message));
page.on("console",msg=>{if(["warning","error"].includes(msg.type()))errors.push(msg.text().slice(0,800));});
try{
  await page.goto(url);
  await page.waitForSelector("#pour");
  await page.evaluate(()=>document.fonts.ready);
  const gpu=await page.evaluate(()=>{
    const gl=document.querySelector("canvas").getContext("webgl2");
    const info=gl.getExtension("WEBGL_debug_renderer_info");
    return info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):"WebGL 2";
  });
  console.log(JSON.stringify({browser:browser.version(),gpu,viewport:page.viewportSize()}));
  for(const [scene,flow,speed,x,y] of [
    ["idle",0,.5,710,446],["pool",18,.5,677,502],["deck",18,.5,225,617],
    ["pool",18,1,677,502],["pool",40,.5,677,502],["deck",40,1,225,617],
    ["pool",40,2,677,502]
  ]){
    await page.evaluate(({flow,speed})=>{
      document.querySelector("#clear").click();
      const set=(id,v)=>{
        const el=document.getElementById(id);
        el.value=v;el.dispatchEvent(new Event("input"));
      };
      set("timeScale",speed);
      if(flow){set("flow",flow);document.getElementById("pour").click();}
    },{flow,speed});
    if(flow){
      await page.mouse.move(x,y);await page.mouse.down();
      await page.waitForFunction(()=>["poolLitres","deckLitres"].some(id=>parseFloat(document.getElementById(id).textContent)>5));
    }
    await page.waitForTimeout(1400);
    const result=await page.evaluate(()=>new Promise(resolve=>{
      const intervals=[];
      const litres=()=>["poolLitres","deckLitres"].reduce((s,id)=>s+parseFloat(document.getElementById(id).textContent),0);
      let before,last,initial;
      function measure(t){
        if(before===undefined){before=t;initial=litres();}
        else intervals.push(t-last);
        last=t;
        if(t-before<3200){requestAnimationFrame(measure);return;}
        intervals.sort((a,b)=>a-b);
        const sec=(t-before)/1000;
        resolve({fps:+(intervals.length/sec).toFixed(1),p95ms:+intervals[Math.floor(.95*intervals.length)].toFixed(1),
          litresPerWallSecond:+((litres()-initial)/sec).toFixed(2)});
      }
      requestAnimationFrame(measure);
    }));
    if(flow){
      await page.mouse.up();
      assert.ok(result.litresPerWallSecond>0,"flow stopped");
    }else result.litresPerWallSecond=0;
    console.log(JSON.stringify({scene,flow,speed,...result}));
  }
  assert.deepEqual(errors,[]);
}finally{
  await browser.close();
}
