// End-to-end tests across actual WebGL, Wasm, the HTTP server and file://.
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {mkdir} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";

const root="http://127.0.0.1:8787";
const args=["--enable-gpu","--disable-background-timer-throttling","--disable-gpu-shader-disk-cache"];
if(process.platform==="win32")args.push("--use-angle=d3d11");
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||"chrome",headless:true,args});
const errors=[];
const screenshots=".local/qa/";
await mkdir(screenshots,{recursive:true});
const shot=(page,name)=>page.screenshot({path:screenshots+name+".png",fullPage:true});
const sleepForFrame=page=>page.waitForTimeout(330);
async function open(path,mobile=false,offline=false){
  const page=await browser.newPage({
    viewport:mobile?{width:390,height:844}:{width:1440,height:900},locale:"ru-RU",isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1
  });
  page.on("pageerror",err=>errors.push(err.message));
  page.on("console",msg=>{
    if(["warning","error"].includes(msg.type()))errors.push(msg.text().slice(0,600));
  });
  page.on("response",r=>{if(r.status()>=400)errors.push([r.status(),r.url().slice(0,90)]);});
  page.on("request",r=>{
    if(r.url().startsWith("http")&&(offline||new URL(r.url()).origin!==root))errors.push("unexpected "+r.url().slice(0,90));
  });
  if(offline)await page.context().setOffline(true);
  const target=offline?pathToFileURL(resolve("dist/offline",path+".html")).href:root+path;
  const t=Date.now();
  await page.goto(target);
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForSelector("#nav a");
  const width=await page.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]);
  assert.ok(width[0]>=width[1],path+" overflow "+width);
  const aria=await page.locator("#nav").ariaSnapshot();
  assert.ok(aria.includes("Сноуборд")&&aria.includes("Бассейн"));
  await page.click(".view-code");
  await page.waitForSelector(".sources[open]");
  const panel=page.locator(".sources");
  assert.match(await panel.locator("pre").textContent(),/namespace (firn|pool|playground)/);
  await panel.locator("select").selectOption({index:1});
  assert.ok((await panel.locator("pre").textContent()).includes("fn "));
  if(path==="/"&&!mobile)await shot(page,"source");
  await page.keyboard.press("Escape");
  assert.equal(await panel.isVisible(),false);
  console.log(offline?"offline":"server",path,mobile?"phone":"desktop",Date.now()-t+" ms");
  return page;
}

async function game(){
  const p=await open("/");
  const key=p.keyboard;
  await p.waitForSelector("#start:enabled");
  await shot(p,"menu");
  await p.click("#help");assert.ok(await p.isVisible("#panel[open]"));
  await key.press("Escape");await p.click("#next");
  assert.equal(await p.textContent("#courseName"),"Над облаками");
  await p.click("#prev");
  await p.click("#start");await p.waitForSelector("#hud:visible");
  await p.waitForTimeout(800);
  await shot(p,"start");
  await key.down("ArrowRight");await p.waitForTimeout(420);await key.up("ArrowRight");
  await key.press("Space");await p.waitForTimeout(340);
  assert.match(await p.textContent("#trick"),/s/);
  await shot(p,"jump");
  await key.press("c");await p.waitForTimeout(410);
  await shot(p,"follow");
  await p.click("#camera");await p.waitForTimeout(450);await shot(p,"pov");
  await key.press("c");
  await key.press("Escape");await p.waitForSelector("#panel[open]");
  const paused=await p.textContent("#elapsed");
  await sleepForFrame(p);
  assert.equal(paused,await p.textContent("#elapsed"));
  await p.click("#resume");await sleepForFrame(p);
  assert.notEqual(paused,await p.textContent("#elapsed"));
  await p.click("#pause");await p.click("#retry");
  await p.waitForSelector("#hud:visible");
  await p.waitForFunction(()=>document.querySelector("#elapsed").textContent.startsWith("00:00"));
  await key.down("w");
  await p.waitForTimeout(6500);
  await shot(p,"speed");
  const frames=await p.evaluate(()=>new Promise(resolve=>{
    let n=0;const start=performance.now();
    function step(t){
      n++;if(t-start>=2000)resolve(Math.round(1000*n/(t-start)));else requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }));
  console.log("rAF during descent",frames,"fps");
  await shot(p,"kicker");
  if(!process.argv.includes("--short")){
    await p.waitForTimeout(15600);
    await shot(p,"valley");
    await p.waitForSelector("#panel[open]",{timeout:100000});
    await key.up("w");
    assert.match(await p.textContent("#panelTitle"),/рекорд|Финиш/);
    await shot(p,"finish");
    await p.click("#exit");
    assert.match(await p.textContent("#courseRecord"),/ЛУЧШИЙ/);
  }
  await p.close();
}

async function pool(){
  const p=process.argv.includes("--offline")?await open("pool",false,true):await open("/pool");
  await p.waitForSelector("#splash:visible");
  await sleepForFrame(p);
  await shot(p,"pool");
  await p.click("#perspective");await sleepForFrame(p);
  const cursor=()=>p.locator("#scene").evaluate(node=>getComputedStyle(node).cursor);
  await p.mouse.move(856,397);
  assert.equal(await cursor(),"grab");
  await p.mouse.down();await p.mouse.move(695,535,{steps:18});
  assert.equal(await cursor(),"grabbing");await p.mouse.up();
  await p.click("#freeze");await p.waitForSelector("#pauseNote:visible");
  await sleepForFrame(p);
  const frozen=await p.screenshot();
  await sleepForFrame(p);
  assert.ok(frozen.equals(await p.screenshot()),"paused water changed");
  await p.click("#splash");await sleepForFrame(p);
  assert.equal(await p.isVisible("#pauseNote"),false);
  await p.mouse.move(670,380);await p.mouse.down();await p.mouse.move(820,570,{steps:25});await p.mouse.up();
  await p.click("#swell");await sleepForFrame(p);
  await p.click("#rain");assert.equal(await p.getAttribute("#rain","aria-pressed"),"true");
  await p.click("#drop");await p.click("#options");
  await p.focus("#density");await p.keyboard.press("End");
  assert.match(await p.textContent("#densityVal"),/1600/);
  await p.waitForTimeout(1400);
  assert.ok(parseFloat(await p.textContent("#volume"))>76);
  // Find the submerged ball using real pointer hit-testing at the surface.
  let found=false;
  for(let y=362;y<=548&&!found;y+=36){
    for(let x=552;x<=892;x+=38){
      await p.mouse.move(x,y);
      if(await cursor()==="grab"){found=true;break;}
    }
  }
  assert.ok(found,"submerged sphere should remain draggable");
  await p.mouse.down();await p.mouse.move(740,402,{steps:12});
  assert.equal(await cursor(),"grabbing");await p.mouse.up();
  await p.focus("#depth");await p.keyboard.press("Home");
  await sleepForFrame(p);
  await shot(p,"settings");
  await p.click("#removeBall");assert.match(await p.textContent("#removeBall"),/Вернуть/);
  await p.click("#options");await p.click("#clear");
  assert.equal(await p.getAttribute("#rain","aria-pressed"),"false");
  await sleepForFrame(p);await shot(p,"top");
  await p.click("#perspective");await sleepForFrame(p);await shot(p,"close");
  await p.close();
}

async function lab(){
  const p=await open("/lab");
  await p.waitForSelector("#health.online");
  await p.waitForFunction(()=>document.getElementById("result").textContent==="pong");
  await shot(p,"lab");
  await p.click("#protocol summary");
  assert.equal(await p.locator("#trials tr").count(),3);
  await p.click("#protocol summary");
  await p.getByRole("button",{name:/POST.*echo/}).click();
  const msg="Привет, эхо! + всё на месте";
  await p.fill("#body",msg);await p.click("#send");
  await p.waitForFunction(m=>document.getElementById("result").textContent===m,msg);
  await p.selectOption("#verb","GET");await p.click("#send");
  await p.waitForFunction(m=>document.getElementById("result").textContent===m,msg);
  await p.getByRole("button",{name:/fib\/93/}).click();
  await p.waitForFunction(()=>document.getElementById("result").textContent.includes("12200160415121876738"));
  await p.fill("#arg","20");await p.click("#send");
  await p.waitForFunction(()=>document.getElementById("result").textContent.includes("6765"));
  await p.selectOption("#seconds","3");await p.click("#run");
  await p.waitForFunction(()=>document.querySelector("#summary").textContent.includes("Завершено"));
  assert.equal(await p.textContent("#errors"),"0");
  console.log("live",await p.textContent("#summary"));
  await shot(p,"load");
  await p.click("#run");await sleepForFrame(p);await p.click("#run");
  await p.waitForFunction(()=>document.querySelector("#summary").textContent.includes("Остановлено"));
  await p.close();
}

async function small(){
  for(const name of ["game","pool","lab"]){
    const p=await open(name==="game"?"/":"/"+name,true);
    await sleepForFrame(p);
    await shot(p,"mobile-"+name);
    if(name==="game"){
      await p.tap("#start");await p.waitForSelector("#hud:visible");
      await p.tap('button[data-key="Space"]');await sleepForFrame(p);
      assert.match(await p.textContent("#trick"),/s/);
      await shot(p,"mobile-jump");
    }
    await p.close();
  }
}
async function exhibition(){
  const p=await open("/");
  for(const [id,title] of ["Белый перевал","Над облаками","Ледяной кулуар"].entries()){
    if(id)await p.click("#next");
    assert.equal(await p.textContent("#courseName"),title);
    await p.click("#demo");
    await p.waitForSelector("#demoBadge:visible");
    await p.waitForTimeout(3240);
    await shot(p,"course-"+id);
    if(id===1&&!process.argv.includes("--short")){
      await p.waitForSelector("#panel[open]",{timeout:115000});
      assert.equal(await p.textContent("#panelTitle"),"Финиш");
      assert.match(await p.textContent("#panelBody"),/21 \/ 21/);
      await shot(p,"exhibition-finish");
    }else{
      await p.click("#pause");
    }
    await p.click("#exit");
    assert.equal(await p.textContent("#courseRecord"),"");
  }
  await p.close();
}

async function portable(){
  const p=await open("game",false,true);
  await p.waitForSelector("#start:enabled");
  await p.click("#start");await p.waitForSelector("#hud:visible");
  await sleepForFrame(p);assert.ok(Number(await p.textContent("#speed"))>0);
  await p.click("#pause");await p.click("#exit");
  await p.locator('#nav a[href="pool.html"]').click();
  await p.waitForSelector("#splash:visible");
  await p.click("#rain");await p.click("#drop");
  await sleepForFrame(p);await shot(p,"file-pool");
  await p.close();
}
async function pouring(){
  const p=await open("pool",false,true);
  await p.waitForSelector("#pour:visible");
  await p.click("#pour");
  const litres=id=>p.waitForFunction(id=>parseFloat(document.getElementById(id).textContent)>2,id);
  // Visible top of the near coping, in front of the zero-height water plane.
  await p.mouse.move(606,657);await p.mouse.down();
  await litres("deckLitres");
  await p.keyboard.press("z");
  assert.equal(await p.getAttribute("#detail","aria-pressed"),"true");
  await p.mouse.up();
  await p.click("#freeze");
  const first=await p.screenshot({clip:{x:470,y:230,width:500,height:400}});
  await sleepForFrame(p);
  assert.ok(first.equals(await p.screenshot({clip:{x:470,y:230,width:500,height:400}})),"paused spray drifted");
  await p.mouse.move(720,440);await p.mouse.wheel(0,-240);
  await sleepForFrame(p);
  assert.ok(!first.equals(await p.screenshot({clip:{x:470,y:230,width:500,height:400}})),"zoom did not move the camera");
  await p.click("#detail");await p.click("#freeze");
  await p.mouse.move(680,480);await p.mouse.down();await litres("poolLitres");
  await p.mouse.up();await p.click("#options");
  await p.waitForFunction(()=>parseInt(document.getElementById("particles").textContent)===0);
  assert.ok(parseFloat(await p.textContent("#retained"))>0);
  await p.click("#clear");
  await p.waitForFunction(()=>parseFloat(document.getElementById("retained").textContent)===0);
  assert.equal(await p.getAttribute("#detail","aria-pressed"),"false");
  await p.close();
  const phone=await open("pool",true,true);
  await phone.tap("#pour");await phone.touchscreen.tap(188,486);await phone.waitForFunction(()=>parseFloat(document.getElementById("poolLitres").textContent)>0);
  await phone.tap("#detail");await sleepForFrame(phone);
  assert.equal(await phone.getAttribute("#detail","aria-pressed"),"true");
  await phone.close();
}
try{
  for(const fn of [game,pool,lab,small,portable,pouring,exhibition]){
    const filter=process.argv[2];
    if(filter&&!filter.startsWith("-")&&filter!==fn.name)continue;
    await fn();
    assert.deepEqual(errors,[]);
  }
  console.log("Browser checks passed");
}finally{
  if(errors.length)console.error(errors.slice(0,8));
  await browser.close();
}
