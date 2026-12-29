// The only target is our own server, via loopback inside its Docker network namespace.
import {execFileSync} from "node:child_process";
import {writeFileSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {cpus} from "node:os";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";

const container = "blood-playground-demo";
const url = "http://127.0.0.1:8787";
const seconds = 10, connections = 32, threads = 4, runs = 3;
const echo = "abcdefgh".repeat(128);
const suite = [
  ["ping", "/ping", "pong"],
  ["echo", "/echo", echo],
  ["fib", "/fib/93", {n:93, value:"12200160415121876738", algorithm:"iterative"}],
  ["recursive", "/fib/recursive/30", {n:30, value:"832040", algorithm:"recursive"}],
  ["primes", "/primes/100000", {limit:100000, count:9592}],
];
const docker = args => execFileSync("docker", args, {encoding:"utf8", windowsHide:true, timeout:90000});
const owner=createHash("sha256").update(resolve(".")).digest("hex").slice(0,20);
const [site]=JSON.parse(docker(["inspect",container]));
assert.equal(site.Config.Labels["blood.playground"],owner,"Start this checkout with start.cmd up first");
const info = docker(["info","--format","{{.Architecture}} / {{.NCPU}} logical CPUs / {{.KernelVersion}}"]).trim();
assert.equal((await (await fetch(url+"/health")).json()).runtime, "Blood");
for (const [id,path,expected] of suite) {
  const response = await fetch(url+path, id==="echo" ? {method:"POST",body:echo} : {});
  assert.equal(response.status, 200);
  assert.deepEqual(typeof expected==="string" ? await response.text() : await response.json(), expected);
}
function measure(path, id, duration) {
  const output = docker(["run","--rm","--network","container:"+container,"--mount",
    "type=bind,source="+resolve("tools/measure.lua")+",target=/measure.lua,readonly",
    "blood-playground:wrk","-d"+duration+"s","-t"+threads,"-c"+connections,
    "--timeout","5s","--latency","-s","/measure.lua",url+path,"--",id]);
  const result = JSON.parse(output.trim().split("\n").find(x=>x.startsWith("{")));
  assert.ok(result.requests>0);
  if (result.errors) console.warn("wrk errors:",path,result.errors,"timeouts:",result.timeouts,"status:",result.status);
  return result;
}
const results = suite.map(([id,path])=>({id,path,method:id==="echo"?"POST":"GET",bodyBytes:id==="echo"?1024:0,samples:[]}));
for (const {id,path} of results) measure(path,id,2);
for (let run=0;run<runs;run++) {
  for (const result of results) {
    const sample = measure(result.path,result.id,seconds);
    console.log(run+1,result.path,sample.rps+" req/s",sample.p95+" µs p95",sample.errors+" errors");
    result.samples.push(sample);
  }
}
for (const item of results) item.median = [...item.samples].sort((a,b)=>a.rps-b.rps)[1];
const binarySha256=createHash("sha256").update(readFileSync(".local/site")).digest("hex");
const report = {date:new Date().toISOString(),binarySha256,blood:"0.0.26", mode:"release --opt 3",
  client:"wrk 4.1.0",cpu:cpus()[0].model,linux:info,transport:"Docker IPv4 loopback, HTTP/1.1 keep-alive",
  unit:"µs",warmup:2,timeout:5,connections,threads,seconds,runs,results};
writeFileSync("web/bench.json",JSON.stringify(report,null,2)+"\n");
