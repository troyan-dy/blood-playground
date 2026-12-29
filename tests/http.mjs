import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import http from "node:http";
import test from "node:test";

const base="http://127.0.0.1:8787";
const request=(path,options={})=>fetch(base+path,{...options,signal:AbortSignal.timeout(6000)});
test("local server advertises the expected Blood version",async()=>{
  assert.deepEqual(await (await request("/health")).json(),{ok:true,runtime:"Blood",version:"0.0.26"});
});
test("binary echo includes nulls, invalid UTF-8, and exactly 1 MiB",async()=>{
  for(const size of [0,256,1024,1048576]){
    const body=Buffer.alloc(size);
    for(let i=0;i<size;i++)body[i]=i%256;
    const r=await request("/echo",{method:"POST",body});
    assert.equal(r.status,200);
    assert.equal(r.headers.get("content-type"),"application/octet-stream");
    assert.ok(body.equals(Buffer.from(await r.arrayBuffer())));
  }
});
test("HTTP/1.1 chunked body",async()=>{
  const text=await new Promise((resolve,reject)=>{
    const req=http.request(base+"/echo",{method:"POST"},r=>{
      let acc="";
      r.setEncoding("utf8");r.on("data",s=>acc+=s);r.on("end",()=>resolve(acc));r.on("error",reject);
    });
    req.setTimeout(3000,()=>req.destroy(new Error("timeout")));
    req.on("error",reject);req.write("снеж");req.write("ный");req.end(" склон");
  });
  assert.equal(text,"снежный склон");
});
test("query and segment percent encoding, integer precision and boundaries",async()=>{
  const s="Север & Blood + 3D";
  assert.equal(await (await request("/echo?message="+encodeURIComponent(s))).text(),s);
  assert.equal(await (await request("/echo/"+encodeURIComponent(s))).text(),s);
  assert.equal((await (await request("/fib/93")).json()).value,"12200160415121876738");
  assert.equal((await (await request("/fib/recursive/32")).json()).value,"2178309");
  assert.equal((await (await request("/primes/1000000")).json()).count,78498);
  for(const path of ["/fib/-2","/fib/94","/fib/recursive/33","/fib/hello","/primes/1000001"]){
    const res=await request(path);assert.equal(res.status,400);
    assert.ok(res.headers.get("content-type").includes("application/json"));
  }
  assert.equal((await request("/other")).status,404);
  assert.equal((await request("/ping",{method:"POST"})).status,405);
});
test("asset MIME, byte accuracy and implicit HEAD",async()=>{
  for(const [path,file,type] of [
    ["/","index.html","text/html"],["/pool","pool.html","text/html"],["/lab","lab.html","text/html"],
    ["/ride.wasm","ride.wasm","application/wasm"],["/pool.wasm","pool.wasm","application/wasm"],
    ["/assets/firs.png","assets/firs.png","image/png"],["/assets/sky.png","assets/sky.png","image/png"],
    ["/assets/teak.png","assets/teak.png","image/png"],["/assets/limestone.png","assets/limestone.png","image/png"],["/dist/game.js","dist/game.js","text/javascript"]
  ]){
    const bytes=await readFile("web/"+file);
    const r=await request(path);
    assert.equal(r.status,200);
    assert.ok(r.headers.get("content-type").startsWith(type));
    assert.ok(bytes.equals(Buffer.from(await r.arrayBuffer())));
    const head=await request(path,{method:"HEAD"});
    assert.equal(head.status,200);
    assert.equal(Number(head.headers.get("content-length")),bytes.length);
    assert.equal((await head.arrayBuffer()).byteLength,0);
  }
});
