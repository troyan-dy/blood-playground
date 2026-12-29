import * as T from "three";
import {$, init, glyph, rng, wasm, alloc, record, failure, saved, save, clamp, asset} from "./common.js";
import {reserveStream,stream} from "./stream.js";
import {PoolClock,HZ} from "./pool-clock.js";
import {terrace, palmShadows} from "./terrace.js";
import {waterMaterial,ballMaterial,lightPass} from "./optics.js";

init("pool");

async function boot(){
  const loader=new T.TextureLoader();
  const maps=["sky","teak","limestone"].map(async name=>{
    const texture=await loader.loadAsync(asset("/assets/"+name+".png"));
    texture.colorSpace=T.SRGBColorSpace;
    if(name!=="sky")texture.wrapS=texture.wrapT=T.MirroredRepeatWrapping;
    texture.anisotropy=4;
    return texture;
  });
  const [e,sky,teak,stone]=await Promise.all([wasm("/pool.wasm"),...maps]);
  const w=e.pool_width(),total=e.pool_cells(),size=e.pool_size(),n=total/w;
  const grid=alloc(e,size*4),bp=alloc(e,e.pool_ball_size());
  // Finish all allocations before creating views. A Wasm memory.grow
  // detaches the previous ArrayBuffer, including any WebGL data textures.
  const layout=reserveStream(e);
  const memory=new Float32Array(e.memory.buffer,grid,size);
  const ball=record(e,bp,Float32Array,__BALL_FIELDS__,e.pool_ball_size());
  const rand=rng(245761);
  const canvas=$("scene");
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:"high-performance"});
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(42,1,.05,110);
  const heights=memory.subarray(0,total);
  const previousHeights=new Float32Array(total),displayHeights=new Float32Array(total);
  const texture=new T.DataTexture(displayHeights,w,n,T.RedFormat,T.FloatType);
  if(renderer.extensions.has("OES_texture_float_linear")){
    texture.magFilter=texture.minFilter=T.LinearFilter;
  }
  const u={
    field:{value:texture},light:{value:new T.Vector3(-.44,1,-.60).normalize()},
    depth:{value:1.4},sphere:{value:new T.Vector4()},ballRotation:{value:new T.Matrix3()},
    canopy:{value:palmShadows()},skyMap:{value:sky},teak:{value:teak},stone:{value:stone},
    breeze:{value:0},elapsed:{value:0}
  };
  const nozzle=stream(scene,renderer,e,grid,size,bp,u,layout);
  const castLight=lightPass(u);
  const water=new T.Mesh(new T.PlaneGeometry(8,5,w,n),waterMaterial(u));
  water.frustumCulled=false;scene.add(water);
  const sphere=new T.Mesh(new T.SphereGeometry(1,48,32),ballMaterial(u));
  scene.add(sphere);terrace(scene,u);

  let rain=false,paused=false,drag=null,mode=0,dirty=true;
  let pouring=false,flow=18;
  const message=$("instruction").textContent;
  function pourMode(on){
    pouring=on;
    $("pour").setAttribute("aria-pressed",String(on));
    $("instruction").textContent=on?"Зажмите и ведите по воде или настилу":message;
    $("instruction").style.opacity=1;
    $("poured").hidden=!on;
    if(!on)nozzle.hide();
    dirty=true;
  }
  const timer=new PoolClock(),scaleInput=$("timeScale"),fps=$("fps");
  const sourcePanel=document.querySelector(".sources");
  const previousPos=new T.Vector3(),position=new T.Vector3();
  const orientation=new T.Quaternion(),previousRotation=new T.Quaternion();
  const axis=new T.Vector3(),rotation=new T.Quaternion(),matrix=new T.Matrix4();
  let tick=0,depth,damping,breeze,density,rate;
  const stored=saved("pool.rate",Number(scaleInput.defaultValue));
  if(typeof stored==="number"&&Number.isFinite(stored))scaleInput.value=String(clamp(stored,.1,2));
  function readRate(){
    rate=Number(scaleInput.value);
    const label=rate.toLocaleString("ru-RU",{maximumFractionDigits:2})+"×";
    $("rateVal").textContent=label;
    scaleInput.setAttribute("aria-valuetext",label);
    $("waveSpeed").textContent=(rate*Math.sqrt(9.81*depth)).toFixed(2)+" м/с";
  }
  scaleInput.oninput=readRate;
  scaleInput.onchange=()=>save("pool.rate",rate);
  const view=new T.Vector3();
  function frameCamera(){
    const portrait=innerWidth/innerHeight<.96;
    const narrow=Math.max(1,(portrait ? .55:1.47)/camera.aspect);
    if(portrait){
      if(mode===0)view.set(8.62,9.12,.93);
      if(mode===1)view.set(.002,11.4,.001);
      if(mode===2)view.set(5.5,3.8,1.31);
      camera.up.set(-1,0,0);
    }else{
      if(mode===0)view.set(2.62,8.43,6.84);
      if(mode===1)view.set(0,9.71,.001);
      if(mode===2)view.set(2.36,3.21,5.08);
      camera.up.set(0,1,0);
    }
    view.multiplyScalar(narrow);
    camera.position.copy(view);
    camera.lookAt(0,0,0);camera.updateMatrixWorld();
    dirty=true;
  }
  function resize(){
    camera.aspect=innerWidth/innerHeight;
    camera.updateProjectionMatrix();frameCamera();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.8,Math.sqrt(3340000/(innerWidth*innerHeight))));
    renderer.setSize(innerWidth,innerHeight,false);
  }
  function readParams(){
    depth=Number($("depth").value);damping=Number($("damping").value);
    breeze=Number($("breeze").value)/100;density=Number($("density").value)/1000;
    u.depth.value=depth;u.breeze.value=breeze;
    flow=Number($("flow").value);
    $("flowVal").textContent=flow+" л/с";
    $("depthVal").textContent=depth.toFixed(2)+" м";
    $("dampingVal").textContent=damping.toFixed(2)+" с⁻¹";
    $("breezeVal").textContent=Math.round(100*breeze)+" %";
    $("densityVal").textContent=Math.round(density*1000)+" кг/м³";
    readRate();
    dirty=true;
  }
  function snapshot(){
    previousHeights.set(heights);
    previousPos.set(ball.x,ball.y,ball.z);
    previousRotation.copy(orientation);
  }
  function release(val){
    e.pool_drop(grid,size,bp,rand()*3.3-1.6,rand()*1.7-.85,val);
    snapshot();dirty=true;
    $("removeBall").textContent=val?"Убрать мяч":"Вернуть мяч";
    pause(false);
  }
  function poke(x,z,r,a){e.pool_poke(grid,size,x,z,r,a);}
  function oceanStep(){
    tick++;
    if(rain&&rand()<.22)poke(7.98*rand()-3.99,4.98*rand()-2.49,.14+rand()*.085,.027+rand()*.036);
    // Fewer, wider patches avoid turning a light breeze into constant rain.
    if(breeze>0&&tick%15===0){
      const radius=.32+.27*rand();
      poke(7.96*rand()-3.98,4.96*rand()-2.48,radius,breeze*(.043+rand()*.064));
    }
    if(drag&&!drag.stream){
      if(drag.ball)e.pool_pull(bp,drag.x,drag.z);
      else if(tick%12===0)poke(drag.x,drag.z,.295,.073);
    }
    nozzle.step(flow);
    e.pool_step(grid,size,bp,depth,damping);
    axis.set(ball.spin_x,0,ball.spin_z);
    const omega=axis.length();
    if(omega>1e-6){
      rotation.setFromAxisAngle(axis.divideScalar(omega),omega/HZ);
      orientation.premultiply(rotation).normalize();
    }
  }
  function pause(on){
    paused=on;
    if(paused){timer.suspend();fps.textContent="0";}
    glyph($("freeze"),paused?"play":"pause",paused?"Продолжить":"Пауза");
    $("pauseNote").hidden=!paused;
  }
  function reset(initial=false){
    timer.suspend();timer.fraction=0;timer.tick=0;
    memory.fill(0);
    if(!initial){
      scaleInput.value=scaleInput.defaultValue;
      save("pool.rate",Number(scaleInput.value));
    }
    orientation.setFromAxisAngle(axis.set(0,1,0),2.1);
    new Float32Array(e.memory.buffer,bp,e.pool_ball_size()/4).fill(0);
    for(const input of document.querySelectorAll("#settings input"))input.value=input.defaultValue;
    readParams();
    rain=false;tick=0;drag=null;
    nozzle.reset();pourMode(false);
    $("instruction").style.opacity=1;
    $("rain").setAttribute("aria-pressed","false");
    $("removeBall").textContent="Убрать мяч";
    pause(false);
    // Warm up the breeze and drop a beach ball with the same public ABI as a click.
    for(let i=0;i<370;i++)oceanStep();
    e.pool_drop(grid,size,bp,1.27,-.49,density);
    for(let i=0;i<151;i++)oceanStep();
    poke(-1.28,.44,.405,.105);
    snapshot();
  }
  const ray=new T.Raycaster(),p=new T.Vector3(),v=new T.Vector2();
  const surface=new T.Plane(new T.Vector3(0,1,0),0);
  const waterRay=new T.Ray(),refracted=new T.Vector3();
  function hit(ev){
    v.set(2*ev.clientX/innerWidth-1,1-2*ev.clientY/innerHeight);
    ray.setFromCamera(v,camera);
    if(!ray.ray.intersectPlane(surface,p))return null;
    const inside=Math.abs(p.x)<4&&Math.abs(p.z)<2.5;
    // Invert the main refraction at the mean waterline to pick a submerged
    // ball. Use a slightly larger hit radius to allow for local wave slopes.
    const d=ray.ray.direction;
    refracted.set(d.x*.7502,0,d.z*.7502);
    refracted.y=-Math.sqrt(1-refracted.lengthSq());
    waterRay.set(p,refracted);
    const line=ball.y<0?waterRay:ray.ray;
    const ballHit=ball.radius>0&&line.distanceToPoint(sphere.position)<ball.radius*1.35;
    if(ballHit||drag?.ball){
      const offset=ball.y/line.direction.y;
      return {x:p.x+offset*line.direction.x,z:p.z+offset*line.direction.z,ball:ballHit,inside};
    }
    return {x:p.x,z:p.z,ball:false,inside};
  }
  function aimAt(ev){
    v.set(2*ev.clientX/innerWidth-1,1-2*ev.clientY/innerHeight);
    ray.setFromCamera(v,camera);
    if(!ray.ray.intersectPlane(surface,p))return null;
    const inside=Math.abs(p.x)<4&&Math.abs(p.z)<2.5;
    if(!inside){
      const curb=Math.abs(p.x)<4.38&&Math.abs(p.z)<2.88;
      p.addScaledVector(ray.ray.direction,(curb ? .212:.147)/ray.ray.direction.y);
    }
    return {x:p.x,z:p.z,inside};
  }
  canvas.onpointerdown=ev=>{
    if(drag||ev.button!==0)return;
    if(pouring||ev.shiftKey){
      const goal=aimAt(ev);
      if(!goal)return;
      canvas.setPointerCapture(ev.pointerId);
      drag={id:ev.pointerId,stream:true};
      nozzle.begin(goal);
      $("instruction").style.opacity=0;
      pause(false);return;
    }
    const loc=hit(ev);
    if(!loc||(!loc.inside&&!loc.ball)||drag)return;
    canvas.setPointerCapture(ev.pointerId);
    drag={...loc,id:ev.pointerId};
    if(!drag.ball)poke(loc.x,loc.z,.345,.175);
    $("instruction").style.opacity=0;
    pause(false);
  };
  canvas.onpointermove=ev=>{
    if(drag&&drag.id!==ev.pointerId)return;
    if(drag?.stream||(!drag&&(pouring||ev.shiftKey))){
      canvas.style.cursor="crosshair";
      nozzle.aim(aimAt(ev));dirty=true;return;
    }
    const loc=hit(ev);
    canvas.style.cursor=loc?.ball?"grab":loc?.inside?"crosshair":"default";
    if(!loc||drag?.id!==ev.pointerId)return;
    drag.x=loc.x;drag.z=loc.z;
    if(drag.ball)canvas.style.cursor="grabbing";
  };
  function finishGesture(){
    if(drag?.stream)nozzle.end();
    drag=null;
  }
  canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=ev=>{
    if(drag?.id===ev.pointerId)finishGesture();
  };
  canvas.onpointerleave=()=>{if(!drag){nozzle.hide();dirty=true;}};
  window.addEventListener("blur",finishGesture);
  $("pour").onclick=()=>pourMode(!pouring);
  $("freeze").onclick=()=>pause(!paused);
  $("clear").onclick=()=>reset();
  $("swell").onclick=()=>{e.pool_swell(grid,size,.088);pause(false);};
  $("rain").onclick=()=>{rain=!rain;$("rain").setAttribute("aria-pressed",String(rain));pause(false);};
  $("drop").onclick=()=>release(density);
  $("removeBall").onclick=()=>release(ball.radius?0:density);
  $("splash").onclick=()=>{poke(rand()*5-2.5,rand()*3-1.5,.42,.225);pause(false);};
  $("perspective").onclick=()=>{mode=(mode+1)%3;frameCamera();};
  $("options").onclick=()=>{
    $("settings").hidden=!$("settings").hidden;
    $("options").setAttribute("aria-expanded",String(!$("settings").hidden));
  };
  for(const input of document.querySelectorAll("#settings input")){
    input.oninput=()=>{
      readParams();
      if(input.id==="density")e.pool_density(bp,density);
    };
    input.onchange=()=>pause(false);
  }
  window.addEventListener("keydown",ev=>{
    if(document.querySelector(".sources[open]"))return;
    if(ev.code==="Escape"){
      if(!$("settings").hidden)$("options").click();
      else {finishGesture();pourMode(false);}
    }
    if(ev.target.matches("button,input"))return;
    if(ev.code==="Space"){ev.preventDefault();pause(!paused);}
    if(ev.code==="KeyC")$("perspective").click();
  });
  window.addEventListener("resize",resize);
  let lastReading=-Infinity;
  function telemetry(now){
    if(now-lastReading<125)return;
    lastReading=now;
    if(pouring){
      $("poolLitres").textContent=nozzle.jet.basin_l.toFixed(1)+" л";
      $("deckLitres").textContent=nozzle.jet.deck_l.toFixed(1)+" л";
    }
    if($("settings").hidden)return;
    let peak=0;
    for(let i=0;i<total;i++)peak=Math.max(peak,memory[i]);
    $("crest").textContent=(peak*100).toFixed(1)+" см";
    $("ballSpeed").textContent=ball.radius?(rate*Math.hypot(ball.vx,ball.vy,ball.vz)).toFixed(2)+" м/с":"—";
    $("volume").textContent=(ball.displaced*1000).toFixed(1)+" л";
  }
  function draw(now){
    const active=!paused&&!sourcePanel.open&&!document.hidden;
    if(active){
      const steps=timer.advance(now,rate);
      for(let i=0;i<steps;i++){
        if(i===steps-1)snapshot();
        oceanStep();
      }
    }else if(timer.previous!==null)timer.suspend();
    telemetry(now);
    if(active||dirty){
      const f=timer.fraction;
      for(let i=0;i<total;i++)displayHeights[i]=previousHeights[i]+f*(heights[i]-previousHeights[i]);
      texture.needsUpdate=true;
      sphere.visible=ball.radius>0;
      position.set(ball.x,ball.y,ball.z);
      sphere.position.lerpVectors(previousPos,position,f);sphere.scale.setScalar(ball.radius);
      u.sphere.value.set(sphere.position.x,sphere.position.y,sphere.position.z,ball.radius);
      rotation.slerpQuaternions(previousRotation,orientation,f).invert();
      u.ballRotation.value.setFromMatrix4(matrix.makeRotationFromQuaternion(rotation));
      u.elapsed.value=(tick+f)/HZ;
      nozzle.draw(f,pouring,flow);
      castLight(renderer);
      renderer.render(scene,camera);
      if(active)timer.rendered(now);
      dirty=false;
    }
    const label=active?(timer.fps||"—"):"0";
    if(fps.textContent!==String(label))fps.textContent=label;
    requestAnimationFrame(draw);
  }
  document.addEventListener("visibilitychange",()=>{timer.suspend();finishGesture();});
  resize();reset(true);$("experiment").hidden=false;
  requestAnimationFrame(draw);
}
boot().catch(failure);
