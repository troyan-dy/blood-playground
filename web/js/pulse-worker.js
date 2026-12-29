// Pages only. A dedicated worker runs the same Blood http.App in memory.
// Keep calls off the UI thread, particularly recursive Fibonacci.
const encoder=new TextEncoder();
const capacity=8192;
const site=(async()=>{
  const response=await fetch(new URL("pulse.wasm",self.location.href));
  if(!response.ok)throw new Error("pulse.wasm HTTP "+response.status);
  const {instance}=await WebAssembly.instantiate(await response.arrayBuffer());
  const e=instance.exports;
  e.__wasm_call_ctors?.();
  const ptr=e.blood_alloc(capacity*4,16)>>>0;
  if(!ptr)throw new Error("Недостаточно памяти для обработчика Blood");
  return {e,ptr};
})();

self.onmessage=async({data:{id,path,method,body}})=>{
  try{
    const {e,ptr}=await site;
    const target=encoder.encode(path),payload=encoder.encode(body);
    if(target.length>7300||payload.length>capacity)throw new Error("Слишком длинный запрос");
    const buffer=new Uint8Array(e.memory.buffer,ptr,capacity*2);
    buffer.set(target);buffer.set(payload,capacity);
    const out=ptr+2*capacity;
    const reply=e.pulse_dispatch(method==="POST",ptr,target.length,ptr+capacity,payload.length,out,capacity*2)>>>0;
    if(!reply)throw new Error("Обработчик отклонил запрос");
    const status=reply>>>16;
    // The Blood allocator may grow memory during dispatch. Reacquire the
    // output view after the call and transfer only the returned bytes.
    const bytes=e.memory.buffer.slice(out,out+(reply&65535));
    self.postMessage({id,status,bytes},[bytes]);
  }catch(err){
    self.postMessage({id,error:err.message});
  }
};
