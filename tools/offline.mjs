// Produce two self-contained WebGL demos; each can run directly from file://.
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
const out="dist/offline";
await mkdir(out,{recursive:true});
const types={png:"image/png",wasm:"application/wasm",woff2:"font/woff2",svg:"image/svg+xml"};
async function inline(url) {
  const mime=types[url.split(".").pop()];
  return "data:"+mime+";base64,"+(await readFile("web"+url)).toString("base64");
}
const styles=await readFile("web/style.css","utf8");
const packages=["three","@fontsource-variable/manrope","@fontsource/barlow-condensed"];
const notice=(await Promise.all(packages.map(async name=>name+"\n\n"+await readFile(join("node_modules",name,"LICENSE"),"utf8")))).join("\n\n");
await writeFile(join(out,"NOTICE.txt"),notice);
const pages=process.argv.length>2?process.argv.slice(2):["game","pool"];
if(pages.some(name=>!["game","pool"].includes(name)))throw new Error("Unknown offline demo");
for (const name of pages) {
  const files=name==="game"?["/ride.wasm","/assets/firs.png","/assets/alps.png","/assets/snow.png","/assets/stone.png","/assets/dusk.png","/assets/aurora.png"]:["/pool.wasm","/assets/sky.png","/assets/teak.png","/assets/limestone.png"];
  const embedded={};
  for (const file of files) embedded[file]=await inline(file);
  let page=await readFile(name==="game"?"web/index.html":"web/pool.html","utf8");
  let css=styles;
  for(const [,url] of styles.matchAll(/url\('([^']+)'\)/g)){
    const resource=name==="pool"&&url.includes("cover.png")?"data:,":await inline(url);
    css=css.replaceAll(url,resource);
  }
  const code=(await readFile("web/dist/"+name+".js","utf8")).replaceAll(/<\/script/gi,"<\\/script");
  page=page.replace("/favicon.svg",await inline("/favicon.svg"))
    .replace('<link rel="stylesheet" href="/style.css">',()=>"<style>"+css+"</style>")
    .replace(/<script defer src="[^"]+"><\/script>/,"")
    .replace("</body>",()=>'<script>window.embedded='+JSON.stringify(embedded)+';\n'+code+'</script>\n</body>');
  await writeFile(join(out,name+".html"),page);
  console.log("Created",join(out,name+".html"),(Buffer.byteLength(page)/1048576).toFixed(2),"MiB");
}
