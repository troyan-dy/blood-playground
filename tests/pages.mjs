// Check the project subpath locally, or use --public for the deployed site.
// On Pages the load button must never send HTTP load to GitHub.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdir,readFile} from "node:fs/promises";
import {once} from "node:events";
import {extname} from "node:path";
import {chromium} from "playwright";

const live=process.argv.includes("--public");
const prefix="/blood-playground/";
const origin="https://troyan-dy.github.io";
const mime={".html":"text/html; charset=utf-8",".webp":"image/webp",".js":"text/javascript",".css":"text/css",".woff2":"font/woff2",".svg":"image/svg+xml",".wasm":"application/wasm",".json":"application/json",".jpg":"image/jpeg"};
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,"http://127.0.0.1").pathname;
  const file=path.slice(prefix.length)+(path.endsWith("/")?"index.html":"");
  try{
    if(!path.startsWith(prefix)||!/^[a-z0-9._/-]+$/.test(file)||file.includes("..")||!mime[extname(file)])throw Error();
    const data=await readFile("dist/pages/"+file);
    res.writeHead(200,{"content-type":mime[extname(file)]});res.end(data);
  }catch{res.writeHead(404);res.end();}
});
if(!live){
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
}
const home=(live?origin:"http://127.0.0.1:"+server.address().port)+prefix;
const args=["--enable-gpu"];
if(process.platform==="win32")args.push("--use-angle=d3d11");
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||"chrome",headless:true,args});
const errors=[];
const paths=new Set();
const folder=".local/qa/"+(live?"public-":"pages-");
await mkdir(".local/qa",{recursive:true});
async function open(route,mobile=false){
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:900},locale:"ru-RU",isMobile:mobile,hasTouch:mobile});
  // Guard all runs, including against accidental requests to the native API.
  await page.context().route("**/*",route=>{
    const url=route.request().url();
    if(url.startsWith("http")&&(!url.startsWith(home)||route.request().method()!=="GET"||
      /^((ping|health|echo|primes|fib)\b)/.test(url.slice(home.length)))){
      errors.push("unexpected URL "+url.slice(0,120));
      return route.abort();
    }
    paths.add(url);return route.continue();
  });
  page.on("console",m=>{if(m.type()==="error")errors.push(m.text().slice(0,300));});
  page.on("pageerror",err=>errors.push(err.message));
  page.on("response",r=>{if(r.status()>=400)errors.push([r.status(),r.url().slice(0,120)]);});
  await page.goto(home+route,{waitUntil:"domcontentloaded",timeout:60000});
  await page.waitForSelector("#nav a");
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.getAttribute('link[rel="canonical"]',"href"),origin+prefix+route);
  assert.equal(await page.getAttribute("#nav [aria-current]","href"),home+route);
  assert.ok(await page.isVisible(".share-page"));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  return page;
}
const snap=(p,id)=>p.screenshot({path:folder+id+".png",fullPage:true});
try{
  const p=await open("pool/");
  const {version}=JSON.parse(await readFile("package.json","utf8"));
  assert.equal(await p.getAttribute("html","data-aqua-version"),version);
  await p.waitForSelector("#pour",{timeout:30000});
  await p.waitForSelector("#detail:visible");
  for(const name of ["style.css","dist/pool.js","pool.wasm"]){
    assert.ok(paths.has(home+name+"?v="+version),"missing versioned "+name);
  }
  await p.waitForFunction(()=>Number(document.getElementById("fps").textContent)>0);
  assert.equal(await p.textContent("#rateVal"),"0,5×");
  await p.click("#pour");
  await p.mouse.move(680,508);await p.mouse.down();
  await p.waitForFunction(()=>parseFloat(document.getElementById("poolLitres").textContent)>2);
  await snap(p,"pool");
  await p.mouse.move(155,587,{steps:32});
  await p.waitForFunction(()=>parseFloat(document.getElementById("deckLitres").textContent)>3);
  await snap(p,"deck");await p.mouse.up();
  console.log("AQUA",await p.textContent("#poured"),await p.textContent("#fps"),"FPS");
  await p.click("#freeze");assert.equal(await p.textContent("#fps"),"0");
  await p.focus("#timeScale");await p.keyboard.press("Home");
  assert.equal(await p.textContent("#rateVal"),"0,1×");
  assert.equal(await p.isVisible("#pauseNote"),true);
  await p.keyboard.press("End");
  assert.equal(await p.textContent("#rateVal"),"2×");
  await p.click("#freeze");await p.reload();
  await p.waitForSelector("#pour");
  assert.equal(await p.textContent("#rateVal"),"2×");
  await p.click("#clear");assert.equal(await p.textContent("#rateVal"),"0,5×");
  await p.click('#nav a:nth-child(2)');
  await p.waitForSelector("#health.online",{timeout:30000});
  assert.equal(p.url(),home+"lab/");
  await p.waitForFunction(()=>document.querySelector("#result").textContent==="pong");
  await p.getByRole("button",{name:/POST.*echo/}).click();
  const echo="Три демо · лёд + вода";
  await p.fill("#body",echo);await p.click("#send");
  await p.waitForFunction(msg=>document.querySelector("#result").textContent===msg,echo);
  await p.selectOption("#verb","GET");await p.click("#send");
  await p.waitForFunction(msg=>document.querySelector("#result").textContent===msg,echo);
  for(const [index,value] of [[2,"12200160415121876738"],[3,"832040"],[4,"9592"]]){
    await p.locator("#routes button").nth(index).click();
    await p.waitForFunction(v=>document.querySelector("#result").textContent.includes(v),value);
  }
  await p.selectOption("#seconds","3");
  await p.click("#run");
  await p.waitForFunction(()=>document.querySelector("#summary").textContent.includes("Завершено"));
  assert.equal(await p.textContent("#errors"),"0");
  assert.ok(parseInt(await p.textContent("#ok"))>0);
  console.log("PULSE",await p.textContent("#summary"));
  await snap(p,"lab");
  await p.locator("#nav a").first().click();await p.waitForSelector("#start:enabled");
  assert.equal(p.url(),home);
  await p.click("#prev");await p.click("#demo");
  await p.waitForSelector("#demoBadge:visible");
  await p.waitForTimeout(1400);await snap(p,"game");
  assert.ok(Number(await p.textContent("#speed"))>0);
  console.log("FIRN",await p.textContent("#raceCourse"));
  await p.close();
  const m=await open("pool/",true);
  await m.tap("#pour");await m.touchscreen.tap(188,486);
  await m.waitForFunction(()=>parseFloat(document.getElementById("poolLitres").textContent)>0);
  await m.touchscreen.tap(276,194);
  await m.waitForFunction(()=>parseFloat(document.getElementById("deckLitres").textContent)>0);
  await snap(m,"touch");await m.close();
  assert.ok([...paths].some(s=>s.endsWith("pulse.wasm")));
  assert.deepEqual(errors,[]);
  console.log("Passed",home,paths.size,"unique URLs");
}finally{
  if(errors.length)console.error(errors.slice(0,8));
  await browser.close();if(!live)server.close();
}
