// Static distribution for https://troyan-dy.github.io/blood-playground/.
// Use only an allowlist of public files. No running server or CDN is needed.
import {mkdir,readFile,writeFile,copyFile,stat} from "node:fs/promises";
import {join} from "node:path";
import {execFileSync} from "node:child_process";

const base="https://troyan-dy.github.io/blood-playground/";
const root="dist/pages";
const {version}=JSON.parse(await readFile("package.json","utf8"));
const textures=["cover","alps","dusk","aurora","snow","firs","stone","sky","limestone","teak"];
for(const dir of ["assets","dist","pool","lab","previews"])await mkdir(join(root,dir),{recursive:true});
for(const file of ["ride.wasm","pool.wasm","bench.json","favicon.svg",
    "dist/game.js","dist/pool.js","dist/lab.js","dist/display.woff2","dist/latin.woff2","dist/cyrillic.woff2"]){
  await copyFile(join("web",file),join(root,file));
}
await copyFile(".local/pulse.wasm",join(root,"pulse.wasm"));
await copyFile("web/js/pulse-worker.js",join(root,"pulse-worker.js"));
await copyFile("dist/offline/NOTICE.txt",join(root,"NOTICE.txt"));
await writeFile(join(root,".nojekyll"),"");
const css=(await readFile("web/style.css","utf8"))
  .replaceAll("url('/","url('./").replaceAll("cover.png","cover.webp");
await writeFile(join(root,"style.css"),css);
let input=0,output=0;
for(const name of textures){
  const source="web/assets/"+name+".png",asset=join(root,"assets",name+".webp");
  const sourceInfo=await stat(source);
  const old=await stat(asset).catch(()=>null);
  if(!old||old.mtimeMs<sourceInfo.mtimeMs){
    // Transcode full-size textures for transfer. Retain the trees' alpha channel.
    execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-i",source,
      "-frames:v","1","-c:v","libwebp","-quality",name==="firs"?"94":"91","-compression_level","5",asset],{windowsHide:true});
  }
  input+=sourceInfo.size;
  output+=(await stat(asset)).size;
}
const entries=[
  ["","index","firn","FIRN · Сноуборд","Три трассы, трюки и демо-заезд под северным сиянием. Физика работает на Blood в WebAssembly."],
  ["pool/","pool","aqua","AQUA · Интерактивный бассейн","Управляйте струёй, поднимайте волны и бросайте мяч. Физика на Blood и WebAssembly."],
  ["lab/","lab","pulse","PULSE · HTTP-сервер","Сравните замеры нативного HTTP-сервера и запустите те же обработчики Blood в браузере."]
];
for(const [folder,file,image,title,description] of entries){
  const url=base+folder;
  const meta=[
    '<base href="'+(folder?"../":"./")+'">',
    '<link rel="canonical" href="'+url+'">',
    '<meta name="description" content="'+description+'">',
    '<meta property="og:type" content="website">',
    '<meta property="og:locale" content="ru_RU">',
    '<meta property="og:site_name" content="Blood Playground">',
    '<meta property="og:url" content="'+url+'">',
    '<meta property="og:title" content="'+title+'">',
    '<meta property="og:description" content="'+description+'">',
    '<meta property="og:image" content="'+base+'previews/'+image+'.jpg">',
    '<meta name="twitter:card" content="summary_large_image">'
  ].join("\n  ");
  let html=(await readFile("web/"+file+".html","utf8"))
    .replace('<html lang="ru">','<html lang="ru" data-pages>')
    .replace('<title>',meta+"\n  <title>")
    .replaceAll('href="/','href="./')
    .replaceAll('src="/','src="./');
  // The AQUA bundle and its Wasm ABI must be refreshed together.
  if(file==="pool"){
    html=html.replace("data-pages>",`data-pages data-aqua-version="${version}">`)
      .replace('src="./dist/pool.js"',`src="./dist/pool.js?v=${version}"`)
      .replace('href="./style.css"',`href="./style.css?v=${version}"`)
      .replace("previews/aqua.jpg",`previews/aqua.jpg?v=${version}`);
  }
  await writeFile(join(root,folder,"index.html"),html);
  await copyFile("docs/"+image+".jpg",join(root,"previews",image+".jpg"));
}
console.log("GitHub Pages:",root,"· textures",(input/1048576).toFixed(2),"→",(output/1048576).toFixed(2),"MiB");
