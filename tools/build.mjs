import {build} from "esbuild";
import {copyFile, mkdir, readFile} from "node:fs/promises";
import {resolve} from "node:path";

// Field names from the flat @repr(C) types, checked against the compiled
// byte sizes at startup. There is no second list of offsets in JavaScript.
async function fields(file, record, type) {
  const source = await readFile(file, "utf8");
  const body = source.split("pub struct "+record+" {")[1].split("}")[0];
  const names = [...body.matchAll(/pub (\w+): (\w+)/g)];
  if (!names.length || names.some(m=>m[2]!==type)) throw new Error("ABI changed: "+record);
  return JSON.stringify(names.map(m=>m[1]));
}
const dist = resolve("web/dist");
await mkdir(dist, {recursive:true});
const fonts = {
  latin:"@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2",
  cyrillic:"@fontsource-variable/manrope/files/manrope-cyrillic-wght-normal.woff2",
  display:"@fontsource/barlow-condensed/files/barlow-condensed-latin-800-italic.woff2",
};
for (const [name,file] of Object.entries(fonts)) {
  await copyFile(resolve("node_modules",file),resolve(dist,name+".woff2"));
}
const pages = process.argv.length > 2 ? process.argv.slice(2) : ["game","pool","lab"];
if (pages.some(n=>!["game","pool","lab"].includes(n))) throw new Error("Unknown entry point");
const files={
  game:["game/rider.blood","game/course.blood","game/exports.blood","game/demo.blood","game/rider_tests.blood"],
  pool:["pool/jet.blood","pool/particles.blood","pool/impact.blood","pool/deck.blood",
    "pool/water.blood","pool/surface.blood","pool/ball.blood","pool/water_tests.blood",
    "pool/particles_tests.blood","pool/deck_tests.blood","pool/surface_tests.blood"],
  lab:["server/api.blood","server/work.blood","server/main.blood","server/preview.blood","server/bench.blood","server/api_tests.blood"]
};
await Promise.all(pages.map(async name=>{
  const sources={};
  for (const file of files[name]) sources[file]=await readFile(file,"utf8");
  await build({
    entryPoints: ["web/js/"+name+".js"], outdir:dist,
    bundle:true, minify:true, legalComments:"inline", target:"es2022",
    format:"iife", logLevel:"info", define:{
      __SOURCES__:JSON.stringify(sources),
      __RIDER_FIELDS__:await fields("game/rider.blood","Rider","f64"),
      __BALL_FIELDS__:await fields("pool/ball.blood","Ball","f32"),
      __JET_FIELDS__:await fields("pool/jet.blood","Jet","f32")
    }
  });
}));
