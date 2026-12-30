import * as T from "three";
import {$, init, glyph, rng, wasm, failure, saved, save, clamp, asset} from "./common.js";
import {hydraulics} from "./hydraulics.js";
import {fieldTexture,stream} from "./stream.js";
import {PoolClock,HZ} from "./pool-clock.js";
import {pickSurface} from "./pool-view.js";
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
  const version=document.documentElement.dataset.aquaVersion;
  const binary=version?"/pool.wasm?v="+encodeURIComponent(version):"/pool.wasm";
  const [e,sky,teak,stone]=await Promise.all([wasm(binary),...maps]);
  const system=hydraulics(e);
  const {grid,size,bp,ball,width:w,cells:total,heights,aeration,ripple,scale}=system,n=total/w;
  const rand=rng(245761);
  const canvas=$("scene");
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:"high-performance"});
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(42,1,.05,110);
  const fields=[[heights,w],[ripple,w*scale],[aeration,w]].map(([data,width])=>{
    const previous=new Float32Array(data.length),display=new Float32Array(data.length);
    return {data,previous,display,map:fieldTexture(renderer,display,width)};
  });
  const u={
    field:{value:fields[0].map},ripple:{value:fields[1].map},aeration:{value:fields[2].map},
    light:{value:new T.Vector3(-.44,1,-.60).normalize()},
    depth:{value:1.4},sphere:{value:new T.Vector4()},ballRotation:{value:new T.Matrix3()},
    canopy:{value:palmShadows()},skyMap:{value:sky},teak:{value:teak},stone:{value:stone},
    breeze:{value:0},elapsed:{value:0}
  };
  const nozzle=stream(scene,renderer,system,u);
  const castLight=lightPass(u);
  const water=new T.Mesh(new T.PlaneGeometry(8,5,w*scale,n*scale),waterMaterial(u));
  water.frustumCulled=false;scene.add(water);
  const sphere=new T.Mesh(new T.SphereGeometry(1,48,32),ballMaterial(u));
  scene.add(sphere);terrace(scene,u);

  let rain=false,paused=false,drag=null,mode=0,dirty=true;
  let pouring=false,flow=18;
  const message=$("instruction").textContent;
  function pourMode(on){
    pouring=on;
    $("pour").setAttribute("aria-pressed",String(on));
    $("instruction").textContent=on?"Нажмите и ведите по воде или доскам. Лупа приблизит место удара":message;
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
  }
  scaleInput.oninput=readRate;
  scaleInput.onchange=()=>save("pool.rate",rate);
  const view=new T.Vector3(),focus=new T.Vector3(),closeView=new T.Vector3();
  const lastPoint=new T.Vector3(.08,.27,2.38);
  let zoom=1;
  $("fineGrid").textContent=w*scale+" × "+n*scale;
  function remember(point){
    if(!point)return;
    lastPoint.set(clamp(point.x,-12,12),point.inside ? .21 : .35,clamp(point.z,-9,9));
  }
  function setZoom(value){
    zoom=value;
    if(zoom===1)focus.set(0,0,0);
    const active=zoom>1;
    const button=$("detail");
    if(String(active)!==button.getAttribute("aria-pressed")){
      button.setAttribute("aria-pressed",String(active));
      glyph(button,active?"zoomOut":"zoomIn",active?"Общий план (Z)":"Приблизить место удара (Z)");
    }
    frameCamera();
  }
  function toggleDetails(){
    focus.copy(lastPoint);
    setZoom(zoom===1?4.7:1);
    if(!drag)nozzle.hide();
  }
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
    if(mode===0&&zoom>1){
      if(portrait)closeView.set(9.71,7.02,2.05);
      else closeView.set(5.15,5.63,7.18);
      view.lerp(closeView,Math.min(1,(zoom-1)/2.8));
    }
    if(mode===2)view.multiplyScalar(1+.59*Math.min(1,(zoom-1)/2.8));
    view.multiplyScalar(narrow/zoom);
    camera.position.copy(view).add(focus);
    camera.lookAt(focus);camera.updateMatrixWorld();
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
    for(const field of fields)field.previous.set(field.data);
    previousPos.set(ball.x,ball.y,ball.z);
    previousRotation.copy(orientation);
  }
  function release(val){
    const x=zoom>1?clamp(focus.x,-3.65,3.65):rand()*3.3-1.6;
    const z=zoom>1?clamp(focus.z,-2.15,2.15):rand()*1.7-.85;
    if(val){
      remember({x,z,inside:true});
      if(zoom>1){focus.copy(lastPoint);frameCamera();}
    }
    e.pool_drop(grid,size,bp,x,z,val);
    snapshot();dirty=true;
    $("removeBall").textContent=val?"Убрать мяч":"Вернуть мяч";
    pause(false);
  }
  function poke(x,z,r,a){e.pool_poke(grid,size,x,z,r,a);}
  function oceanStep(){
    tick++;
    if(rain)system.rain(breeze);
    // Fewer, wider patches avoid turning a light breeze into constant rain.
    if(breeze>0&&tick%15===0){
      const radius=.32+.27*rand();
      e.pool_gust(grid,size,7.96*rand()-3.98,4.96*rand()-2.48,radius,breeze*(.043+rand()*.064));
    }
    if(drag&&!drag.stream){
      if(drag.ball)e.pool_pull(bp,drag.x,drag.z);
      else if(tick%12===0)poke(drag.x,drag.z,.295,.073);
    }
    nozzle.step(flow,depth,damping);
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
    if(!initial){
      scaleInput.value=scaleInput.defaultValue;
      save("pool.rate",Number(scaleInput.value));
      lastPoint.set(.08,.27,2.38);setZoom(1);
    }
    orientation.setFromAxisAngle(axis.set(0,1,0),2.1);
    for(const input of document.querySelectorAll("#settings input"))input.value=input.defaultValue;
    readParams();
    rain=false;tick=0;drag=null;
    nozzle.reset();pourMode(false);
    $("poolLitres").textContent=$("deckLitres").textContent="0 л";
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
  const waterRay=new T.Ray(),refracted=new T.Vector3();
  function aimAt(ev){
    v.set(2*ev.clientX/innerWidth-1,1-2*ev.clientY/innerHeight);
    ray.setFromCamera(v,camera);
    const jet=nozzle.jet;
    const level=(jet.basin_l-jet.overflow_l-jet.spill_l-jet.loft_l)/40000;
    return pickSurface(ray.ray,p,level);
  }
  function hit(ev){
    const loc=aimAt(ev);
    if(!loc)return null;
    const {inside}=loc;
    // Invert the main refraction at the mean waterline to pick a submerged
    // ball. Use a slightly larger hit radius to allow for local wave slopes.
    const d=ray.ray.direction;
    refracted.set(d.x*.7502,0,d.z*.7502);
    refracted.y=-Math.sqrt(1-refracted.lengthSq());
    waterRay.set(p,refracted);
    const line=inside&&ball.y<p.y?waterRay:ray.ray;
    const ballHit=ball.radius>0&&line.distanceToPoint(sphere.position)<ball.radius*1.35;
    if(ballHit||drag?.ball){
      const offset=(ball.y-p.y)/line.direction.y;
      return {x:p.x+offset*line.direction.x,z:p.z+offset*line.direction.z,ball:ballHit,inside};
    }
    return {x:p.x,z:p.z,ball:false,inside};
  }
  canvas.addEventListener("wheel",ev=>{
    if(ev.ctrlKey||!ev.deltaY)return;
    const loc=aimAt(ev);
    if(!loc)return;
    ev.preventDefault();
    const factor=ev.deltaMode===0 ? .0015 : .045;
    let next=clamp(zoom*Math.exp(-ev.deltaY*factor),1,7.5);
    if(next<1.025)next=1;
    setZoom(next);
    if(next>1){
      // Re-project after the change of camera angle as well as distance.
      ray.setFromCamera(v,camera);
      const k=(p.y-camera.position.y)/ray.ray.direction.y;
      focus.x=clamp(focus.x+p.x-camera.position.x-k*ray.ray.direction.x,-12,12);
      focus.z=clamp(focus.z+p.z-camera.position.z-k*ray.ray.direction.z,-9,9);
      frameCamera();
    }
    if(!drag&&(pouring||ev.shiftKey))nozzle.aim(aimAt(ev));
  },{passive:false});
  canvas.onpointerdown=ev=>{
    if(drag||ev.button!==0)return;
    if(pouring||ev.shiftKey){
      const goal=aimAt(ev);
      if(!goal)return;
      canvas.setPointerCapture(ev.pointerId);
      drag={id:ev.pointerId,stream:true};
      remember(goal);
      nozzle.begin(goal);
      $("instruction").style.opacity=0;
      pause(false);return;
    }
    const loc=hit(ev);
    if(!loc||(!loc.inside&&!loc.ball)||drag)return;
    canvas.setPointerCapture(ev.pointerId);
    drag={...loc,id:ev.pointerId};
    remember(loc);
    if(!drag.ball)system.splash(loc.x,loc.z,.345,.175);
    $("instruction").style.opacity=0;
    pause(false);
  };
  canvas.onpointermove=ev=>{
    if(drag&&drag.id!==ev.pointerId)return;
    if(drag?.stream||(!drag&&(pouring||ev.shiftKey))){
      canvas.style.cursor="crosshair";
      const goal=aimAt(ev);
      if(drag?.stream)remember(goal);
      nozzle.aim(goal);dirty=true;return;
    }
    const loc=hit(ev);
    canvas.style.cursor=loc?.ball?"grab":loc?.inside?"crosshair":"default";
    if(!loc||drag?.id!==ev.pointerId)return;
    drag.x=loc.x;drag.z=loc.z;
    remember(loc);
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
  $("splash").onclick=()=>{
    const x=zoom>1?clamp(focus.x,-3.7,3.7):rand()*5-2.5;
    const z=zoom>1?clamp(focus.z,-2.2,2.2):rand()*3-1.5;
    remember({x,z,inside:true});
    if(zoom>1){focus.copy(lastPoint);frameCamera();}
    system.splash(x,z,.42,.225);pause(false);
  };
  $("detail").onclick=toggleDetails;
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
    if(ev.code==="KeyZ"&&!ev.repeat){toggleDetails();return;}
    if(ev.target.matches("button,input"))return;
    if(ev.code==="Space"){ev.preventDefault();pause(!paused);}
    if(ev.code==="KeyC")$("perspective").click();
  });
  window.addEventListener("resize",resize);
  let lastReading=-Infinity;
  function telemetry(now){
    if(now-lastReading<125)return;
    lastReading=now;
    const actual=timer.speed;
    const slow=$("actualRate");
    slow.hidden=actual===null||actual>=rate*.92;
    if(!slow.hidden)slow.textContent=" · "+actual.toLocaleString("ru-RU",{maximumFractionDigits:2})+"×";
    if(pouring){
      const {basin_l,runoff_l,rain_pool_l,deck_l,rain_deck_l}=nozzle.jet;
      $("poolLitres").textContent=Math.max(0,basin_l-runoff_l-rain_pool_l).toFixed(1)+" л";
      $("deckLitres").textContent=Math.max(0,deck_l-rain_deck_l).toFixed(1)+" л";
    }
    if($("settings").hidden)return;
    let peak=0;
    for(let i=0;i<total;i++)peak=Math.max(peak,heights[i]);
    $("crest").textContent=(peak*100).toFixed(1)+" см";
    const displaySpeed=paused||sourcePanel.open?0:(actual??rate);
    $("waveSpeed").textContent=(displaySpeed*Math.sqrt(9.81*depth)).toFixed(2)+" м/с";
    $("ballSpeed").textContent=ball.radius?(displaySpeed*Math.hypot(ball.vx,ball.vy,ball.vz)).toFixed(2)+" м/с":"—";
    $("volume").textContent=(ball.displaced*1000).toFixed(1)+" л";
    $("particles").textContent=(nozzle.jet.active-nozzle.jet.rising).toLocaleString("ru-RU");
    $("flying").textContent=(nozzle.jet.flight_l+nozzle.jet.loft_l).toFixed(2)+" л";
    $("retained").textContent=(system.retained*1000).toFixed(2)+" л";
    $("runoff").textContent=nozzle.jet.runoff_l.toFixed(2)+" л";
  }
  function draw(now){
    const active=!paused&&!sourcePanel.open&&!document.hidden;
    if(active){
      const steps=timer.advance(now,rate);
      const start=performance.now();
      for(let i=0;i<steps;i++){
        if(i===steps-1)snapshot();
        oceanStep();
      }
      timer.measured(steps,performance.now()-start);
    }else if(timer.previous!==null)timer.suspend();
    telemetry(now);
    if(active||dirty){
      const f=timer.fraction;
      for(const {data,previous,display,map} of fields){
        for(let i=0;i<display.length;i++)display[i]=previous[i]+f*(data[i]-previous[i]);
        map.needsUpdate=true;
      }
      sphere.visible=ball.radius>0;
      position.set(ball.x,ball.y,ball.z);
      sphere.position.lerpVectors(previousPos,position,f);sphere.scale.setScalar(ball.radius);
      u.sphere.value.set(sphere.position.x,sphere.position.y,sphere.position.z,ball.radius);
      rotation.slerpQuaternions(previousRotation,orientation,f).invert();
      u.ballRotation.value.setFromMatrix4(matrix.makeRotationFromQuaternion(rotation));
      u.elapsed.value=(tick+f)/HZ;
      nozzle.draw(f,pouring,camera);
      castLight(renderer);
      renderer.render(scene,camera);
      nozzle.finish(camera);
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
