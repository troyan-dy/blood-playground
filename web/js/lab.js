import {$, init, icon, asset, pages} from "./common.js";
import {loopback} from "./loopback.js";

init("lab");
const endpoints=[
  {id:"ping",url:"/ping",text:"Короткий ответ pong. Измеряет обработку HTTP без вычислительной нагрузки."},
  {id:"echo",url:"/echo",text:"POST возвращает исходные байты, GET — параметр message. В замерах wrk тело POST занимает 1 КиБ."},
  {id:"fib",url:"/fib/",limit:93,n:93,label:"Номер числа",text:"Итеративный расчёт. Ответ приходит строкой, чтобы в браузере сохранились все цифры."},
  {id:"recursive",url:"/fib/recursive/",limit:32,n:30,label:"Номер числа",text:"Рекурсия без кеша. Каждое слагаемое вычисляется заново, нагрузка быстро растёт."},
  {id:"primes",url:"/primes/",limit:1000000,n:100000,label:"Верхняя граница",text:"Решето Эратосфена считает простые числа до заданной границы включительно."}
];
const fmt=n=>Math.round(n).toLocaleString("ru-RU");
const duration=us=>us<1000?fmt(us)+" мкс":(us/1000).toLocaleString("ru-RU",{maximumFractionDigits:2})+" мс";
let selected=0,report,running,serial=0;
const route=()=>endpoints[selected];
const dispatch=pages?loopback:(path,init)=>fetch(path,init);
$("host").textContent=pages?"Blood · WebAssembly":location.host+"   /   HTTP 1.1";
if(pages){
  document.querySelector("#console h2").textContent="Обработчик в WebAssembly";
  document.querySelector("#report h2").textContent="Замеры сервера";
  document.querySelector("#load h2").textContent="Нагрузка на WebAssembly";
  document.querySelector("#load p").textContent="Те же обработчики Blood работают в памяти браузера без сети. Каждый параллельный запрос выполняется в отдельном воркере. Замеры wrk получены на нативном сервере.";
  $("send").firstChild.textContent="Выполнить";
  document.querySelector(".lab-hero h2").textContent="HTTP-сервер на Blood";
  $("copy").title="Скопировать cURL для локального сервера";
  document.querySelector(".lab-hero a").href=asset("/bench.json");
  document.querySelector(".lab footer span:last-child").textContent="GITHUB PAGES · LOCAL WASM";
}
function displayReport(){
  const item=report?.results.find(x=>x.id===route().id);
  if(!item)return;
  $("rate").textContent=fmt(item.median.rps);
  $("median").textContent=duration(item.median.p50);
  $("tail").textContent=duration(item.median.p95);
  const errors=item.samples.reduce((acc,r)=>acc+r.errors,0);
  const timeouts=item.samples.reduce((acc,r)=>acc+(r.timeouts??0),0);
  $("method").textContent="Медиана wrk · "+report.runs+" × "+report.seconds+" с · "+report.connections+" соединения";
  $("errorCounts").textContent=fmt(item.samples.reduce((a,r)=>a+r.requests,0))+" ответов за серию. Ошибок wrk — "+fmt(errors)+(timeouts?", из них тайм-аутов — "+fmt(timeouts):"")+".";
  $("trials").replaceChildren();
  item.samples.forEach((s,i)=>{
    const row=document.createElement("tr");
    for(const text of [i+1,fmt(s.rps),duration(s.p50),duration(s.p95),duration(s.p99),s.errors]){
      const cell=document.createElement("td");
      cell.textContent=text;row.append(cell);
    }
    $("trials").append(row);
  });
}
function address(){
  const ep=route();
  let path=ep.url;
  if(ep.limit)path+=$("arg").value;
  const method=$("verb").value;
  const body=$("body").value;
  $("body").setCustomValidity(ep.id==="echo"&&method==="GET"&&encodeURIComponent(body).length>7000?"Сократите сообщение или выберите POST.":"");
  if(ep.id==="echo"&&method==="GET")path+="?message="+encodeURIComponent(body);
  const init={method,cache:"no-store"};
  if(method==="POST")init.body=body;
  $("address").textContent=path;
  $("live-target").textContent=method+" "+path;
  return {path,init};
}
function dirty(){
  serial++;address();
  for(const id of ["code","latency","bytes","result"])$(id).textContent="";
  $("live").hidden=true;
}
function choose(index){
  selected=index;
  const ep=route();
  [...$("routes").children].forEach((el,i)=>el.setAttribute("aria-pressed",String(i===index)));
  $("verb").value=ep.id==="echo"?"POST":"GET";
  $("verb").disabled=ep.id!=="echo";
  $("param").hidden=!ep.limit;
  $("payload").hidden=ep.id!=="echo";
  $("arg").disabled=!ep.limit;
  $("arg").max=ep.limit??93;$("arg").value=ep.n??0;
  $("argTitle").textContent=ep.label;
  $("range").textContent=ep.limit?"0 – "+fmt(ep.limit):"";
  $("explain").textContent=ep.text;
  dirty();displayReport();send();
}
function buttons(){
  const peak=Math.max(1,...(report?.results.map(x=>x.median.rps)??[]));
  $("routes").replaceChildren();
  endpoints.forEach((item,i)=>{
    const metric=report?.results.find(r=>r.id===item.id)?.median.rps;
    const button=document.createElement("button");
    const path=item.url+(item.n??"");
    const verb=item.id==="echo"?"POST":"GET";
    button.innerHTML='<em class="'+verb.toLowerCase()+'">'+verb+'</em><code>'+path+'</code><i><span></span></i><b></b>';
    if(metric)button.querySelector("i span").style.width=Math.max(1,100*metric/peak)+"%";
    else button.querySelector("i").hidden=true;
    button.querySelector("b").textContent=metric?fmt(metric):"—";
    button.onclick=()=>choose(i);
    $("routes").append(button);
  });
}
async function send(){
  if(running||!$("request").reportValidity())return;
  const token=++serial,{path,init}=address(),t=performance.now();
  $("result").textContent="Ожидание…";
  try{
    const res=await dispatch(path,{...init,signal:AbortSignal.timeout(6000)});
    const buffer=await res.arrayBuffer(),elapsed=performance.now()-t;
    if(token!==serial)return;
    const text=new TextDecoder().decode(buffer);
    const json=res.headers.get("content-type")?.includes("application/json");
    $("result").textContent=json?JSON.stringify(JSON.parse(text),null,2):text;
    $("code").textContent=res.status+" "+res.statusText;
    $("code").style.color=res.ok?"var(--green)":"#ff9569";
    $("latency").textContent=duration(elapsed*1000);
    $("bytes").textContent=buffer.byteLength+" Б";
  }catch(err){
    if(token!==serial)return;
    $("result").textContent=err.message;
    $("code").textContent="Ошибка";
    $("code").style.color="#ff9569";
    $("latency").textContent=$("bytes").textContent="";
  }
}
$("request").onsubmit=ev=>{ev.preventDefault();send();};
$("arg").oninput=$("body").oninput=$("verb").onchange=dirty;
$("copy").onclick=async()=>{
  if(!$("request").reportValidity())return;
  const {path,init}=address();
  const quote=s=>"'"+s.replaceAll("'","''")+"'";
  const curl="curl.exe "+quote((pages?"http://127.0.0.1:8787":location.origin)+path)+(init.method==="POST"?" --data-raw "+quote(init.body):"");
  try{
    await navigator.clipboard.writeText(curl);
    $("copy").innerHTML=icon("check")+"Готово";
    setTimeout(()=>$("copy").innerHTML=icon("copy")+"cURL",1700);
  }catch{$("result").textContent=curl;}
};

async function initialize(){
  try{
    const health=await (await dispatch("/health",{cache:"no-store"})).json();
    if(!health.ok)throw new Error();
    $("health").textContent="Blood "+health.version;
    $("health").classList.add("online");
  }catch{$("health").textContent="Нет связи";}
  try{
    report=await (await fetch(asset("/bench.json"),{cache:"no-store"})).json();
    $("machine").textContent=report.cpu+" · "+report.transport+". "+report.threads+" потока клиента, прогрев "+report.warmup+" с. Замер "+new Date(report.date).toLocaleDateString("ru-RU")+".";
  }catch{
    $("method").textContent="Результаты wrk пока не загружены. Доступен тест из браузера.";
    $("protocol").hidden=true;
    document.querySelector(".lab-hero a").hidden=true;
  }
  buttons();choose(0);
}
initialize();

function plot(samples,seconds){
  const c=$("chart"),w=c.clientWidth,h=c.clientHeight;
  const scale=Math.min(2,devicePixelRatio);
  c.width=w*scale;c.height=h*scale;
  const ctx=c.getContext("2d");ctx.scale(scale,scale);
  const max=Math.max(10,Math.ceil(Math.max(0,...samples.map(p=>p.rps))/10)*10);
  const x=s=>47+s/seconds*(w-64),y=v=>h-24-v/max*(h-42);
  ctx.strokeStyle="#2a3c4e";ctx.fillStyle="#a8bdce";ctx.font="12px Consolas, monospace";
  for(let i=0;i<5;i++){
    const v=max*i/4;
    ctx.beginPath();ctx.moveTo(x(0),y(v));ctx.lineTo(w-16,y(v));ctx.stroke();
    ctx.fillText(fmt(v),1,y(v)+4);
  }
  ctx.textAlign="center";
  for(let i=0;i<=seconds;i+=Math.ceil(seconds/6))ctx.fillText(i+" с",x(i),h-3);
  if(!samples.length)return;
  ctx.beginPath();ctx.moveTo(x(0),y(0));
  for(const p of samples)ctx.lineTo(x(p.t),y(p.rps));
  ctx.strokeStyle="#ff6732";ctx.lineWidth=2.3;ctx.stroke();
  ctx.lineTo(x(samples.at(-1).t),y(0));ctx.closePath();
  const fill=ctx.createLinearGradient(0,0,0,h);
  fill.addColorStop(0,"#ff642955");fill.addColorStop(1,"#ff642901");
  ctx.fillStyle=fill;ctx.fill();
}
function lock(on){
  for(const el of document.querySelectorAll("#request button,#request input,#request select,#request textarea,#routes button,#load select"))el.disabled=on;
  if(!on){$("verb").disabled=route().id!=="echo";$("arg").disabled=!route().limit;}
  $("run").classList.toggle("running",on);
  $("run").innerHTML=on?icon("stop")+"Остановить":icon("play")+"Запустить тест";
}
$("run").onclick=async()=>{
  if(running){running.abort();return;}
  if(!$("request").reportValidity())return;
  const {path,init}=address(),seconds=Number($("seconds").value),parallel=Number($("parallel").value);
  const controller=running=new AbortController();
  const signal=controller.signal;
  const times=[],samples=[];
  let errors=0,lastCount=0,lastT=0;
  lock(true);$("live").hidden=false;
  $("live").scrollIntoView({block:"nearest",behavior:"smooth"});
  const start=performance.now(),end=start+seconds*1000;
  async function lane(_,index){
    while(!signal.aborted&&performance.now()<end){
      const t=performance.now();
      try{
        const res=await dispatch(path,{...init,signal:AbortSignal.any([signal,AbortSignal.timeout(6000)])},index);
        await res.arrayBuffer();
        if(res.ok)times.push((performance.now()-t)*1000);
        else errors++;
      }catch{if(!signal.aborted)errors++;}
    }
  }
  function update(done=false){
    const t=Math.max(.001,(performance.now()-start)/1000);
    const sorted=times.slice().sort((a,b)=>a-b);
    const p=q=>sorted.length?duration(sorted[Math.ceil(sorted.length*q)-1]):"—";
    $("ok").textContent=fmt(times.length);
    $("errors").textContent=fmt(errors);
    $("liveRPS").textContent=fmt(times.length/t);
    $("live50").textContent=p(.5);$("live95").textContent=p(.95);
    if(t-lastT>.065){
      const rps=(times.length-lastCount)/(t-lastT);
      samples.push({t:Math.min(t,seconds),rps});lastCount=times.length;lastT=t;
    }
    plot(samples,seconds);
    $("summary").textContent=(done?(signal.aborted?"Остановлено":"Завершено"):"Идёт тест")+" · "+t.toFixed(2)+" с · "+parallel+" параллельных · всего "+fmt(times.length+errors);
  }
  update();
  const interval=setInterval(update,240);
  try{await Promise.all(Array.from({length:parallel},lane));}
  finally{
    clearInterval(interval);update(true);running=null;lock(false);
  }
};
