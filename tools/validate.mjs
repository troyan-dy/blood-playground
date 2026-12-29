// An independent keep-alive client. Validate every single response.
// Only the local demo can be selected. No URL/host received from stdin.
import http from "node:http";
import assert from "node:assert/strict";
import {performance} from "node:perf_hooks";

const config = {host:"127.0.0.1",port:8787,agent:new http.Agent({keepAlive:true,maxSockets:32})};
const echo = Buffer.from(Array.from({length:1024},(_,i)=>i&255));
const endpoints = [
  ["/ping",Buffer.from("pong")],
  ["/echo",echo],
  ["/fib/93",Buffer.from('{"n":93,"value":"12200160415121876738","algorithm":"iterative"}')]
];
let longest=0,wall=Date.now(),backwards=0,regression=0;
function sampleClocks() {
  const t=Date.now();
  if (t<wall) { backwards++;regression=Math.max(regression,wall-t); }
  wall=t;
}
function request(index) {
  const [path,payload] = endpoints[index];
  const post=path==="/echo", t=performance.now();
  return new Promise((resolve,reject)=>{
    const req=http.request({...config,path,method:post?"POST":"GET"},res=>{
      const body=[];
      res.on("data",chunk=>body.push(chunk));
      res.on("error",reject);
      res.on("end",()=>{
        sampleClocks();
        longest=Math.max(longest,performance.now()-t);
        if (res.statusCode===200&&Buffer.concat(body).equals(payload)) resolve();
        else reject(new Error("Bad response: "+path+" "+res.statusCode));
      });
    });
    req.on("error",reject);
    req.setTimeout(5000,()=>req.destroy(new Error("Timeout")));
    req.end(post?payload:null);
  });
}
const start=performance.now();
const results=await Promise.all(Array.from({length:32},async(_,i)=>{
  let verified=0;
  do { await request((i+verified)%endpoints.length);verified++; } while (performance.now()-start<30000);
  return verified;
}));
config.agent.destroy();
const verified=results.reduce((a,b)=>a+b,0);
assert.ok(verified>0);
console.log(JSON.stringify({verified,wallRegressions:backwards,largestRegressionMs:regression,maxElapsedMs:longest,durationMs:performance.now()-start}));
