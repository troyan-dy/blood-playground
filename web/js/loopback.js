import {asset} from "./common.js";

const workers=[];
let sequence=0;
function makeLane(){
  const worker=new Worker(asset("/pulse-worker.js"));
  const pending=new Map();
  worker.onmessage=({data})=>{
    const resolve=pending.get(data.id);
    pending.delete(data.id);
    if(resolve)resolve(data);
  };
  worker.onerror=event=>{
    for(const resolve of pending.values())resolve({error:event.message});
    pending.clear();
    const i=workers.findIndex(w=>w.worker===worker);
    if(i>=0)workers[i]=null;
    worker.terminate();
  };
  return {worker,pending};
}

export async function loopback(path,init={},lane=0){
  const {worker,pending}=workers[lane]??=makeLane();
  const id=++sequence,signal=init.signal;
  signal?.throwIfAborted();
  const answer=await new Promise((resolve,reject)=>{
    const cancel=()=>{
      pending.delete(id);
      reject(signal.reason);
    };
    signal?.addEventListener("abort",cancel,{once:true});
    pending.set(id,data=>{
      signal?.removeEventListener("abort",cancel);
      if(data.error)reject(new Error(data.error));
      else resolve(data);
    });
    worker.postMessage({id,path,method:init.method||"GET",body:init.body??""});
  });
  const json=path==="/health"||path.startsWith("/fib/")||path.startsWith("/primes/");
  return new Response(answer.bytes,{
    status:answer.status,statusText:answer.status===200?"OK":"",
    headers:{"content-type":json?"application/json":"text/plain"}
  });
}
