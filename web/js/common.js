export const $ = id => document.getElementById(id);
export const clamp = (x,lo,hi) => Math.min(hi,Math.max(lo,x));
export function rng(seed) {
  return () => {
    seed = Math.imul(1664525,seed)+1013904223>>>0;
    return seed / 4294967296;
  };
}

const shapes = {
  snow:'<path d="m2 19 7-14 4 8 3-6 6 12ZM6 11l3 2 2-1.5"/>',
  pulse:'<path d="M1 12h5l4-9 4 18 4-9h5"/>',
  waves:'<path d="M2 6q2.5 3 5 0t5 0 5 0 5 0M2 12q2.5 3 5 0t5 0 5 0 5 0M2 18q2.5 3 5 0t5 0 5 0 5 0"/>',
  left:'<path d="m15 6-6 6 6 6"/>',
  right:'<path d="m9 6 6 6-6 6"/>',
  arrow:'<path d="M3 12h17m-7-7 7 7-7 7"/>',
  sound:'<path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  mute:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6"/>',
  expand:'<path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/>',
  collapse:'<path d="M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6"/>',
  keys:'<rect x="1.5" y="5" width="21" height="14" rx="2.5"/><path d="M5 9h.1m3.3 0h.1m3.4 0h.1m3.4 0h.1m3.3 0h.1M5 12h.1m3.3 0h.1m3.4 0h.1m3.4 0h.1m3.3 0h.1M8 15h8"/>',
  enter:'<path d="M20 5v10H4m5 5-5-5 5-5"/>',
  flag:'<path d="M5 22V3m0 1c5-4 9 4 15 0v10c-6 4-10-4-15 0"/>',
  camera:'<rect x="2" y="6" width="20" height="15" rx="3"/><path d="m7 6 2-3h6l2 3"/><circle cx="12" cy="13" r="4"/>',
  zoomIn:'<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6M7 10h6M10 7v6"/>',
  zoomOut:'<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6M7 10h6"/>',
  pause:'<path stroke-width="4" d="M8 5v14m8-14v14"/>',
  play:'<path d="M6 4v16l14-8z" fill="currentColor" stroke="none"/>',
  close:'<path d="m5 5 14 14m0-14L5 19"/>',
  reset:'<path d="M3 12a9 9 0 1 1 3 6.7M3 6v6h6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  drop:'<path d="M12 2C8 8 5 11 5 15a7 7 0 0 0 14 0c0-4-3-7-7-13Z"/>',
  pour:'<path d="M4 3h7v4H4zM7 7v4c0 3 2 6 6 6m-2-9c0 3 1 5 4 5m-6 7h12M16 17l3-2m-13 2-3-2"/>',
  rain:'<path d="M5 14a4 4 0 0 1 1-8 6 6 0 0 1 12 1 4 4 0 0 1 1 7M8 14l-2 5m7-5-2 7m7-7-2 5"/>',
  ball:'<circle cx="12" cy="12" r="9.5"/><path d="M3 10c6 4 12 4 18 0M15 21c-6-6-6-12 0-18"/>',
  sliders:'<path d="M4 5h16M4 12h16M4 19h16M8 3v4m8 3v4m-6 3v4"/>',
  copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3v12h2"/>',
  check:'<path d="m4 12 5 5L20 6"/>',
  stop:'<rect x="5" y="5" width="14" height="14" fill="currentColor" rx="1"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',
  down:'<path d="M6 9l6 6 6-6"/>',
  share:'<path d="M12 15V3m-5 5 5-5 5 5M5 11H3v10h18V11h-2"/>',
  code:'<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>'
};
export function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+shapes[name]+'</svg>';
}
export function glyph(el,name,label) {
  el.innerHTML = icon(name);
  el.title=label;
  el.setAttribute("aria-label",label);
}
export const pages=globalThis.document?.documentElement.hasAttribute("data-pages")??false;

export function asset(path) {
  if(window.embedded?.[path])return window.embedded[path];
  if(!pages)return path;
  const file=path.startsWith("/assets/")?path.replace(/\.png$/,".webp"):path;
  return new URL(file.replace(/^\//,""),document.baseURI).href;
}

export function init(page) {
  sourcePanel(page);
  if(pages)shareButton();
  const entries = [["game","/","snow","Сноуборд"],["lab","/lab","pulse","HTTP"],["pool","/pool","waves","Бассейн"]];
  const offline = location.protocol === "file:";
  $("nav").innerHTML=entries.filter(([id])=>!offline || id!=="lab").map(([id,path,shape,label])=>
    '<a href="'+(offline ? id+".html" : pages ? asset(path==="/"?"/":path+"/") : path)+'" '+(id===page?'aria-current="page"':'')+'>'+icon(shape)+label+'</a>').join("");
  $("brand").innerHTML='<svg viewBox="0 0 32 36" aria-hidden="true"><path fill="currentColor" d="M16 1C13 8 3 16 3 23a13 13 0 0 0 26 0C29 16 19 8 16 1Z"/><path d="M9 22q0 7 7 7" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg><b>Blood</b><span>Playground</span>';
  document.querySelectorAll("[data-icon]").forEach(el=>el.innerHTML=icon(el.dataset.icon));
  for (const el of document.querySelectorAll("[data-fullscreen]")) {
    if (!document.fullscreenEnabled) { el.hidden=true; continue; }
    const show = ()=>glyph(el,document.fullscreenElement?"collapse":"expand",document.fullscreenElement?"Свернуть":"На весь экран");
    el.onclick=()=> (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(()=>{});
    document.addEventListener("fullscreenchange",show);
    show();
  }
}

function shareButton(){
  const button=document.createElement("button");
  button.className="ico share-page";
  const title="Поделиться ссылкой";
  glyph(button,"share",title);
  document.querySelector(".mast .tools").prepend(button);
  button.onclick=async()=>{
    const url=location.origin+location.pathname;
    if(navigator.share&&matchMedia("(pointer:coarse)").matches){
      try{await navigator.share({title:document.title,url});return;}
      catch(err){if(err.name==="AbortError")return;}
    }
    try{
      await navigator.clipboard.writeText(url);
      glyph(button,"check","Ссылка скопирована");
      button.classList.add("copied");
      setTimeout(()=>{button.classList.remove("copied");glyph(button,"share",title);},1900);
    }catch{window.prompt("Ссылка на демо",url);}
  };
}

export function failure(e) {
  console.error(e);
  $("failure").textContent = "Не удалось запустить сцену. Проверьте поддержку WebGL 2 и WebAssembly и перезагрузите страницу. "+e.message;
  $("failure").hidden=false;
}
export async function wasm(path) {
  const url = asset(path);
  const response = await fetch(url);
  if (!response.ok) throw new Error(path+" HTTP "+response.status);
  const {instance}=await WebAssembly.instantiate(await response.arrayBuffer());
  const e=instance.exports;
  e.__wasm_call_ctors?.();
  return e;
}
export function alloc(e,bytes) {
  const ptr=e.blood_alloc(bytes,16)>>>0;
  if (!ptr) throw new Error("Ошибка выделения памяти Blood");
  return ptr;
}
export function record(e,ptr,Type,names,bytes) {
  if (Type.BYTES_PER_ELEMENT*names.length!==bytes) throw new Error("ABI Blood изменился. Пересоберите модули.");
  const view=new Type(e.memory.buffer,ptr,names.length);
  const info={};
  for (const [index,key] of names.entries()) Object.defineProperty(info,key,{get:()=>view[index]});
  return info;
}
export function saved(key,fallback) {
  try { return JSON.parse(localStorage.getItem("blood."+key)) ?? fallback; } catch { return fallback; }
}
export function save(key,value) {
  try { localStorage.setItem("blood."+key,JSON.stringify(value)); } catch {}
}

// The build reads the real files and embeds only the current demo's sources.
function sourcePanel(page){
  const files=__SOURCES__;
  const explanation={
    game:"Компилятор Blood собрал физику в ride.wasm. На каждом шаге firn_step меняет состояние райдера. Те же функции рельефа строят трассу в WebGL.",
    lab:"Нативный сервер Blood слушает порт 8787. Пакет http разбирает запрос и находит маршрут, после чего Site.handle формирует ответ.",
    pool:"Blood рассчитывает движение и столкновения частиц, волны, пену и сток по доскам. WebGL читает эти данные из памяти pool.wasm, восстанавливает поверхность струи и рассчитывает свет."
  };
  const button=document.createElement("button");
  button.className="ico view-code";
  glyph(button,"code","Исходный код Blood");
  const tools=document.querySelector(".mast .tools");
  tools.prepend(button);
  const dlg=document.createElement("dialog");dlg.className="sources";
  dlg.setAttribute("aria-label","Исходный код Blood");
  dlg.innerHTML='<div class="source-heading"><div class="eyebrow"><i></i>BLOOD 0.0.26</div><button class="ico"></button></div><p></p><label><select aria-label="Файл Blood"></select></label><pre tabindex="0"></pre>';
  if(pages){
    const repo=document.createElement("a");
    repo.href="https://github.com/troyan-dy/blood-playground";
    repo.target="_blank";repo.rel="noopener noreferrer";repo.textContent="GitHub ↗";
    dlg.querySelector(".source-heading").insertBefore(repo,dlg.querySelector("button"));
  }
  const close=dlg.querySelector("button");
  glyph(close,"close","Закрыть код");close.onclick=()=>dlg.close();
  dlg.querySelector("p").textContent=explanation[page];
  const select=dlg.querySelector("select"),pre=dlg.querySelector("pre");
  for(const name of Object.keys(files))select.add(new Option(name,name));
  function display(){
    const buffer=document.createDocumentFragment();
    const keywords=/\b(pub|priv|fn|let|mut|needs|fails|if|else|while|for|in|return|match|struct|namespace|layer|test|const|provide|assert|true|false|defer|move)\b/;
    const tokens=/\/\/.*|"(?:[^"\\]|\\.)*"|@\w+|[A-Za-z_]\w*|\d[\d_.]*/g;
    for(const line of files[select.value].trimEnd().split(/\r?\n/)){
      const row=document.createElement("span");
      let offset=0;
      for(const token of line.matchAll(tokens)){
        const value=token[0];
        row.append(line.slice(offset,token.index));
        const type=value.startsWith("//")?"note":value.startsWith('"')?"str":keywords.test(value)?"key":/^([A-Z@]|[ufi]\d+)/.test(value)?"type":/^\d/.test(value)?"num":"";
        if(type){
          const piece=document.createElement("span");piece.className=type;piece.textContent=value;row.append(piece);
        }else row.append(value);
        offset=token.index+value.length;
      }
      row.append(line.slice(offset)+"\n");buffer.append(row);
    }
    pre.replaceChildren(buffer);pre.scrollTop=0;pre.scrollLeft=0;
  }
  select.onchange=display;
  button.onclick=()=>{display();dlg.showModal();};
  dlg.addEventListener("click",event=>{
    if(event.target!==dlg)return;
    const box=dlg.getBoundingClientRect();
    if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)dlg.close();
  });
  document.body.append(dlg);
}
