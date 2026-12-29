import {$, init, glyph, rng, wasm, alloc, record, saved, save, failure} from "./common.js";
import {makeRenderer,landscape,mountain} from "./mountain.js";
import {foley} from "./foley.js";

init("game");
const sound=foley();
const courses=[
  {name:"Белый перевал",grade:"Лёгкая",color:"#63edb0",shape:"50%"},
  {name:"Над облаками",grade:"Средняя",color:"#61c2ff",shape:"2px"},
  {name:"Ледяной кулуар",grade:"Сложная",color:"#ff7247",shape:"1px"}
];
const clock=t=>String(Math.floor(t/60)).padStart(2,"0")+":"+(t%60).toFixed(2).padStart(5,"0");
const formatter=new Intl.NumberFormat("ru-RU",{maximumFractionDigits:0});
const number=n=>formatter.format(n);
function display(key,text){
  const node=$(key);
  if(node.textContent!==String(text))node.textContent=text;
}
const mobile=matchMedia("(pointer:coarse)").matches;
const panel=$("panel");
const keys=new Set();
let state="menu",id=Number(saved("course",0))||0,worldId,world,renderer,e,r,ptr,assets;
let frameId=0,time=0,prev=0,lag=0,jump=false,flash=0,showcase=false;
const rand=rng(404);
for(let i=0;i<99;i++){
  const p=document.createElement("i");
  const size=rand()**2*4.5+.7;
  p.style.cssText="left:"+rand()*120+"%;width:"+size+"px;height:"+size+"px;opacity:"+(rand()*.63+.12)+";animation-duration:"+(6+rand()*12)+"s;animation-delay:-"+rand()*18+"s;filter:blur("+size*.17+"px)";
  $("flakes").append(p);
}
courses.forEach((c,i)=>{
  const dot=document.createElement("button");
  dot.setAttribute("aria-label",c.name);
  dot.onclick=()=>choose(i);
  $("courseDots").append(dot);
});
function choose(index){
  if(state==="loading")return;
  id=Number.isInteger(index)?((index%courses.length)+courses.length)%courses.length:0;
  const c=courses[id];
  save("course",id);
  $("menu").dataset.course=String(id);
  $("courseName").textContent=c.name;
  $("difficulty").style.cssText="background:"+c.color+";border-radius:"+c.shape+";transform:rotate("+(id===2?45:0)+"deg)";
  if(e)$("courseData").textContent=(e.firn_length(id)/1000).toFixed(2).replace(".",",")+" км  ·  "+e.firn_gates(id)+(id===0?" ворот":" ворота")+"  ·  "+c.grade;
  const best=saved("best"+id,null);
  $("courseRecord").textContent=best?"ЛУЧШИЙ РЕЗУЛЬТАТ  ·  "+number(best.score)+"  /  "+clock(best.time):"";
  $("courseIndex").textContent="0"+(id+1)+" / 03";
  [...$("courseDots").children].forEach((el,i)=>el.classList.toggle("on",i===id));
}
$("prev").onclick=()=>choose(id-1);
$("next").onclick=()=>choose(id+1);
function sounds(){
  for(const el of document.querySelectorAll(".sound")){
    glyph(el,sound.enabled?"sound":"mute",sound.enabled?"Выключить звук":"Включить звук");
    el.onclick=()=>{sound.toggle();sounds();};
  }
}
sounds();choose(id);
function toast(msg){
  const el=document.createElement("div");el.className="toast";el.textContent=msg;
  $("toasts").replaceChildren(el);
  $("tip").hidden=true;
  setTimeout(()=>el.remove(),1680);
}
function inputReset(){keys.clear();jump=false;}
function status(){
  display("speed",Math.round(r.speed*3.6));
  $("rpm").style.width=Math.min(100,r.speed/35*100)+"%";
  display("score",number(r.score));
  display("elapsed",clock(r.time));
  display("gates",r.passed+" / "+e.firn_gates(id));
  $("bar").style.width=100*r.s/e.firn_length(id)+"%";
  display("distance",number(r.s)+"  /  "+number(e.firn_length(id))+" м");
  display("trick",r.air>.23?((r.grab>.2?"GRAB   ":"")+r.air.toFixed(1)+" s"+(Math.abs(r.spin)>1?"   "+Math.round(Math.abs(r.spin)*180/Math.PI)+"°":"")):"");
  $("impact").style.opacity=flash;
  $("tip").style.opacity=r.time<6?1:0;
}
function tick(){
  const pressed=(a,b)=>keys.has(a)||keys.has(b);
  const direction=Number(pressed("ArrowRight","KeyD"))-Number(pressed("ArrowLeft","KeyA"));
  const grab=pressed("ShiftLeft","ShiftRight") || (mobile&&keys.has("Space"));
  const bits=(pressed("ArrowUp","KeyW")?1:0)|(pressed("ArrowDown","KeyS")?2:0)|(jump?4:0)|(grab?8:0);
  if(showcase)e.firn_demo(ptr);
  else e.firn_step(ptr,direction,bits);
  jump=false;
  const code=r.events;
  if(code&1)toast("+"+r.last_score+(r.combo>1?"   ·   Серия ×"+r.combo:"   Ворота"));
  if(code&2)toast("Ворота пропущены");
  if(code&8){
    const type=(r.last_trick?r.last_trick+"° ":"")+(code&32?"Грэб":r.last_trick?"":"Прыжок");
    toast(type+"   +"+r.last_score);sound.hit(false);
  }
  if(code&16){flash=1;toast("Падение");sound.hit(true);}
  time+=1/120;
  flash=Math.max(0,flash-.017);
}
function animate(now){
  if(state!=="ride")return;
  const dt=Math.max(0,Math.min((now-prev)/1000,.1));
  if(dt+lag<1/120){frameId=requestAnimationFrame(animate);return;}
  prev=now;lag+=dt;
  while(lag>=1/120&&!r.finished){tick();lag-=1/120;}
  world.frame(r,dt,time,(showcase&&r.air>0)||keys.has("ShiftLeft")||keys.has("ShiftRight")||mobile&&keys.has("Space"));
  sound.update(r);status();
  if(r.finished){openPanel("finish");return;}
  frameId=requestAnimationFrame(animate);
}
function resume(){
  panel.close();inputReset();state="ride";
  document.activeElement?.blur();
  $("menu").hidden=true;$("hud").hidden=false;
  prev=performance.now();lag=0;
  cancelAnimationFrame(frameId);
  frameId=requestAnimationFrame(animate);
}
async function start(demo=false){
  if(!e||!assets||state==="loading")return;
  $("failure").hidden=true;
  panel.close();state="loading";
  showcase=demo;$("demoBadge").hidden=!showcase;
  $("touch").hidden=showcase;$("demo").disabled=true;$("help").disabled=true;
  sound.begin();
  $("start").disabled=true;
  $("startText").textContent="На склон…";
  try{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    if(!renderer)renderer=makeRenderer($("scene"));
    if(worldId!==id){
      const photo=await assets.skyFor(id);
      world?.dispose();
      world=mountain(renderer,assets,e,id,photo);
      worldId=id;
    }
    e.firn_start(ptr,id);
    world.resize();time=0;flash=0;
    $("toasts").replaceChildren();$("tip").hidden=showcase;
    $("raceCourse").textContent=courses[id].name.toUpperCase();
    $("tip").textContent=mobile?"Проезжайте между флагами. Зажмите прыжок для грэба.":"←  →   Поворот     ·     ↑   Разгон     ·     Пробел   Прыжок     ·     C   Камера";
    world.frame(r,.016,0,false);status();resume();
  }catch(err){
    state="menu";worldId=null;sound.update(null);failure(err);
    $("menu").hidden=false;$("hud").hidden=true;
  }finally{$("demo").disabled=false;$("help").disabled=false;$("start").disabled=false;$("startText").textContent="Начать спуск";}
}
function home(){
  cancelAnimationFrame(frameId);panel.close();inputReset();state="menu";sound.update(null);
  $("hud").hidden=true;$("menu").hidden=false;
  choose(id);
}
function line(a,b){return '<div class="line"><span>'+a+'</span><b>'+b+'</b></div>';}
const controls=[
  ["Поворот и вращение в воздухе","A D / ← →"],
  ["Разгон и торможение","W S / ↑ ↓"],
  ["Прыжок","Пробел"],["Грэб в воздухе","Shift"],
  ["Камера","C"],["Заново","R"],["Пауза","Esc"]
];
function openPanel(mode){
  cancelAnimationFrame(frameId);inputReset();state=mode;sound.update(null);
  const finish=mode==="finish", help=mode==="help";
  let html="";
  $("panelTitle").textContent=help?"Управление":finish?"Финиш":"Пауза";
  $("panelBadge").textContent=help?"FIRN":(showcase?"ДЕМО · ":"")+courses[id].name.toUpperCase();
  $("exit").hidden=help;$("retry").hidden=mode!=="pause";
  $("dismiss").hidden=finish;
  $("resume").textContent=help?"Понятно":finish?(showcase?"Ехать самому":"Ещё заезд"):"Продолжить";
  if(finish){
    const best=saved("best"+id,null);
    const win=!best||r.score>best.score||(r.score===best.score&&r.time<best.time);
    if(win&&!showcase){
      save("best"+id,{score:r.score,time:r.time});
      $("panelTitle").textContent="Новый рекорд!";
    }
    html+=line("Очки",number(r.score))+line("Время",clock(r.time))+line("Ворота",r.passed+" / "+r.next_gate)+line("Пиковая скорость",Math.round(r.top_speed*3.6)+" км/ч")+line("Лучший прыжок",r.best_air.toFixed(2)+" с")+line("Падения",r.falls);
  }else{
    html=showcase&&!help?"<p>Сейчас райдером управляет Blood. В демо-заезде можно менять камеру. Результат не влияет на ваш рекорд.</p>":"<p>Проезжайте между оранжевыми флагами. За серию ворот дают больше очков. На синих трамплинах доска взлетает сама. Чтобы устоять, закончите вращение на 180°, 360° или 540°.</p>";
    html+=mobile?"<p>Используйте кнопки на экране. Удерживайте кнопку прыжка в воздухе для грэба.</p>":controls.map(([a,b])=>line(a,"<kbd>"+b+"</kbd>")).join("");
  }
  $("panelBody").innerHTML=html;panel.showModal();$("resume").focus();
}

$("start").onclick=()=>start();$("retry").onclick=()=>start(showcase);
$("demo").onclick=()=>start(true);
$("resume").onclick=()=>state==="help"?home():state==="finish"?start():resume();
$("exit").onclick=home;
$("dismiss").onclick=()=>state==="pause"?resume():home();
panel.oncancel=ev=>{ev.preventDefault();$("dismiss").onclick();};
$("pause").onclick=()=>openPanel("pause");
$("help").onclick=()=>openPanel("help");
$("camera").onclick=()=>toast(world.camera());

window.addEventListener("resize",()=>world?.resize());
document.addEventListener("visibilitychange",()=>{
  if(document.hidden&&state==="ride")openPanel("pause");
});
window.addEventListener("blur",()=>{inputReset();if(state==="ride")openPanel("pause");});
window.addEventListener("keydown",ev=>{
  if(ev.ctrlKey||ev.altKey||ev.metaKey||document.querySelector(".sources[open]"))return;
  const k=ev.code;
  if(state==="menu"){
    if(k==="ArrowLeft")choose(id-1);
    if(k==="ArrowRight")choose(id+1);
    if((k==="Enter"||k==="Space")&&!ev.target.closest("a,button")){ev.preventDefault();start();}
    return;
  }
  if(state!=="ride")return;
  if(k==="Space"||k.startsWith("Arrow"))ev.preventDefault();
  if(ev.repeat)return;
  keys.add(k);
  if(k==="Space")jump=true;
  if(k==="Escape"||k==="KeyP"){ev.preventDefault();openPanel("pause");}
  if(k==="KeyR")start(showcase);
  if(k==="KeyC")$("camera").click();
});
window.addEventListener("keyup",ev=>keys.delete(ev.code));
for(const button of document.querySelectorAll("[data-key]")){
  const key=button.dataset.key;
  button.onpointerdown=ev=>{
    ev.preventDefault();button.setPointerCapture(ev.pointerId);
    keys.add(key);if(key==="Space")jump=true;
  };
  button.onlostpointercapture=()=>keys.delete(key);
  button.onpointercancel=()=>keys.delete(key);
}

async function boot(){
  const data=await Promise.all([wasm("/ride.wasm"),landscape()]);
  [e,assets]=data;
  ptr=alloc(e,e.firn_size());
  r=record(e,ptr,Float64Array,__RIDER_FIELDS__,e.firn_size());
  choose(id);
  $("demo").disabled=false;$("start").disabled=false;$("startText").textContent="Начать спуск";
}
boot().catch(failure);
