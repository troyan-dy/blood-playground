import {execFileSync} from "node:child_process";
import {resolve} from "node:path";
import {existsSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
import {createHash} from "node:crypto";

const name="blood-playground-demo", url="http://127.0.0.1:8787";
const owner=createHash("sha256").update(resolve(".")).digest("hex").slice(0,20);
function docker(...args){
  return execFileSync("docker",args,{windowsHide:true,encoding:"utf8"}).trim();
}
function current(){
  const match=docker("ps","-aq","--filter","name=^/"+name+"$");
  if(!match)return null;
  const [info]=JSON.parse(docker("inspect",match));
  const tag=info.Config.Labels["blood.playground"];
  if(tag!==owner)throw new Error("Имя контейнера занято другим проектом. Его состояние сохранено.");
  return info.Id;
}
async function stop(){
  const id=current();
  if(!id)return;
  docker("stop",id);
  for(let i=0;i<50&&current();i++)await delay(100);
  if(current())throw new Error("Контейнер не остановлен.");
  console.log("Blood Playground stopped.");
}
if(process.argv[2]==="stop"){
  await stop();
}else {
  if(![".local/site","web/ride.wasm","web/pool.wasm","web/dist/game.js","web/dist/pool.js","web/dist/lab.js"].every(existsSync)){
    throw new Error("Сначала выполните start.cmd build");
  }
  await stop();
  docker("run","--rm","--detach","--name",name,"--label","blood.playground="+owner,
    "--publish","127.0.0.1:8787:8787","--env","PLAYGROUND_DOCKER=1",
    "--read-only","--cap-drop=ALL","--user","65534:65534","--workdir","/app",
    "--mount","type=bind,source="+resolve(".local/site")+",target=/app/site,readonly",
    "--mount","type=bind,source="+resolve("web")+",target=/app/web,readonly",
    "--entrypoint","/app/site","blood-playground:0.0.26-sdk");
  let healthy=false;
  for(let i=0;i<60;i++){
    try{
      const answer=await fetch(url+"/health",{signal:AbortSignal.timeout(800)});
      if((await answer.json()).runtime==="Blood"){healthy=true;break;}
    }catch{}
    await delay(150);
  }
  if(!healthy)throw new Error("Сервер не ответил на /health");
  console.log("FIRN   "+url+"/\nPULSE  "+url+"/lab\nAQUA   "+url+"/pool");
}
