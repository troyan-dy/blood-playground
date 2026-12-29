import * as T from "three";
import {rng, clamp, asset} from "./common.js";
import {makeRider} from "./rider.js";
import {scenery, raceFurniture} from "./resort.js";
import {powder} from "./powder.js";

export async function landscape() {
  const loader = new T.TextureLoader();
  const [alps, firs, snow,stone] = await Promise.all(["alps","firs","snow","stone"].map(async name=>{
    const file = "/assets/"+name+".png";
    const map=await loader.loadAsync(asset(file));
    map.colorSpace=T.SRGBColorSpace;
    map.anisotropy=4;
    return map;
  }));
  snow.wrapS=snow.wrapT=T.MirroredRepeatWrapping;
  stone.wrapS=stone.wrapT=T.MirroredRepeatWrapping;
  const photos=[alps];
  return {alps,firs,snow,stone,async skyFor(id){
    if(photos[id])return photos[id];
    const file="/assets/"+(id===1?"dusk":"aurora")+".png";
    const map=await loader.loadAsync(asset(file));
    map.colorSpace=T.SRGBColorSpace;
    photos[id]=map;
    return map;
  }};
}

const climate=[
  {sun:0xffedce,power:3.50,direction:[-51,36,-26],ambient:0xaecffd,fill:1.65,rim:0xe4efff,back:.72,fog:0x94adc8,air:.0065},
  {sun:0xffac69,power:4.7,direction:[-38,17,-52],ambient:0xb6b8eb,fill:1.46,rim:0xeac6d5,back:.52,fog:0xb6a6c1,air:.0067},
  {sun:0x83ceff,power:1.1,direction:[47,37,-31],ambient:0x6bb4f3,fill:.75,rim:0xbedfee,back:.28,fog:0x194677,air:.0090}
];

function sky(map,course) {
  const material = new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms:{photo:{value:map},offset:{value:[.55,.487,.485][course]},phase:{value:course}},
    vertexShader:`
      varying vec3 dir;
      void main(){
        dir=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 dir;
      uniform sampler2D photo;
      uniform float offset;
      uniform float phase;
      void main(){
        vec3 v=normalize(dir);
        float u=atan(v.x,-v.z)*.365+offset;
        float y=asin(v.y)*(phase>1.5?1.79:1.56)+(phase>1.5?.598:.535);
        vec3 color=texture2D(photo,vec2(1.-abs(1.-mod(u,2.)),clamp(y,.002,.998))).rgb;
        vec3 zenith=phase<.5?vec3(.039,.185,.427):phase<1.5?vec3(.054,.087,.19):vec3(.002,.006,.02);
        color=mix(color,zenith,smoothstep(.91,1.,y));
        vec3 haze=phase<.5?vec3(.60,.74,.88):phase<1.5?vec3(.45,.32,.49):vec3(.03,.094,.185);
        color=mix(haze,color,smoothstep(-.15,.23,y));
        float glare=pow(max(0.,dot(v,normalize(vec3(-.84,.32,-1.)))),12.);
        if(phase<.5)color+=vec3(.46,.29,.135)*glare;
        if(phase>.5&&phase<1.5)color+=vec3(.43,.11,.015)*pow(max(0.,dot(v,normalize(vec3(-.55,.03,-1.)))),28.);
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`
  });
  const shell=new T.Mesh(new T.SphereGeometry(640,48,32),material);
  shell.renderOrder=-5;
  return shell;
}

function snowMaterial(snow) {
  const mat = new T.MeshStandardMaterial({roughness:.81,map:snow,bumpMap:snow,bumpScale:.091});
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace("#include <map_fragment>",`
      vec2 uvSnow = vMapUv;
      vec3 a = texture2D(map,uvSnow).rgb;
      vec3 b = texture2D(map,mat2(.431,.247,-.247,.431)*uvSnow).rgb;
      vec3 c = texture2D(map,uvSnow*4.11).rgb;
      float grain = dot(a*.44 + b*.38 + c*.18,vec3(.27,.57,.16));
      float streak = sin(uvSnow.x*68.+sin(uvSnow.y*3.4)*.68);
      float closeup=1.-smoothstep(3.,22.,length(vViewPosition));
      grain += (streak*.016+smoothstep(.89,.99,c.r)*.18)*closeup;
      diffuseColor.rgb *= (grain*1.12-.094)*vec3(.9,.965,1.);
    `);
  };
  return mat;
}

function terrain(world,from,to,mat) {
  const xs=[];
  for(let i=-54;i<=54;i++) {
    const sign=Math.sign(i),a=Math.abs(i);
    xs.push(sign*(a<36?a*.60:21.6+Math.pow(a-36,1.85)*.45));
  }
  const pos=[],uv=[],faces=[],cols=xs.length;
  const rows=Math.ceil((to-from)/.625);
  for(let j=0;j<=rows;j++){
    const s=from+(to-from)*j/rows,center=world.center(s);
    for(let i=0;i<cols;i++){
      const x=center+xs[i], y=world.h(x,s);
      pos.push(x,y,-s);
      uv.push(x/5.5,s/5.5);
      if(j<rows&&i<cols-1){
        const k=j*cols+i;
        faces.push(k,k+1,k+cols,k+1,k+cols+1,k+cols);
      }
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(pos,3));
  geo.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
  geo.setIndex(faces);geo.computeVertexNormals();
  const plane=new T.Mesh(geo,mat);plane.receiveShadow=true;
  return plane;
}

export function makeRenderer(canvas) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:"high-performance",alpha:false});
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  renderer.setClearColor(0x9abfea);
  return renderer;
}

export function mountain(renderer,assets,e,id,photo){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(59,1,.08,880);
  const world={
    scene,id,e,rng:rng(234+id*197),assets,
    length:e.firn_length(id),gates:e.firn_gates(id),
    center:s=>e.firn_center(id,s),width:s=>e.firn_width(id,s),
    h:(x,s)=>e.firn_height(id,x,s)
  };
  const backdrop=sky(photo,id),lighting=climate[id];
  scene.add(backdrop);
  scene.fog=new T.FogExp2(lighting.fog,lighting.air);
  const sun=new T.DirectionalLight(lighting.sun,lighting.power);
  sun.castShadow=true;
  const mobile=matchMedia("(pointer:coarse)").matches;
  const res=mobile?1024:2048;
  sun.shadow.mapSize.set(res,res);
  Object.assign(sun.shadow.camera,{left:-29,right:29,top:28,bottom:-28,near:1,far:156});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias=.023;sun.shadow.bias=-.00015;sun.shadow.radius=2;
  scene.add(new T.HemisphereLight(lighting.ambient,0xb7d2f1,lighting.fill),sun,sun.target);
  const rim=new T.DirectionalLight(lighting.rim,lighting.back);
  rim.position.set(1,1,1);scene.add(rim);

  const tiles=[],mat=snowMaterial(assets.snow);
  for(let a=-40;a<world.length+300;a+=60) {
    const group=new T.Group();
    group.add(terrain(world,a,a+60,mat));
    scenery(world,group,a,a+60);
    tiles.push({a,group});scene.add(group);
  }
  const course=raceFurniture(world);
  const person=makeRider();
  scene.add(person.root);
  const snow=powder(world);
  const weather=atmosphere(world);
  let mode=0;
  const target=new T.Vector3(),eye=new T.Vector3(),point=new T.Vector3();
  let focus=0,smoothY=0,lastS=-1;
  function resize(){
    camera.aspect=innerWidth/innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.65,Math.sqrt(3270000/(innerWidth*innerHeight))));
    renderer.setSize(innerWidth,innerHeight,false);
  }
  resize();
  function frame(r,dt,t,held){
    if(lastS<0 || r.s<lastS){
      lastS=r.s;snow.reset();smoothY=r.y;focus=r.x;
    }
    const s=r.s,x=r.x,ground=world.h(x,s),speed=clamp(r.speed/32,0,1);
    const follow=(a,b,k)=>T.MathUtils.lerp(a,b,1-Math.exp(-dt*k));
    const fall=r.stun>0?Math.sin(r.stun/1.05*Math.PI):0;
    const kick=r.air>0?Math.min(r.air*4,1,r.clearance*1.6):0;
    for(const {a,group} of tiles)group.visible=a>s-85 && a<s+320;
    course.update(r,t);
    person.pose(r,t,fall,kick,held,dt);
    person.root.visible=mode!==2;
    snow.update(r,dt,ground);
    weather(r,t);
    sun.target.position.set(x,r.y-2,-s-12);
    sun.position.copy(sun.target.position).add(point.set(...lighting.direction));
    focus=follow(focus,x,12);
    // Follow altitude on long jumps. A fraction of clearance alone lets
    // the rider leave the top of a close or portrait frame at the apex.
    const lag=Math.min(mode===1 ? .75:1.04,r.clearance*.33);
    smoothY=follow(smoothY,r.y-lag,18);
    const dz=mode===0?4.65+.78*speed:mode===1?2.95:0;
    const ahead=mode===2?14:22;
    const travel=world.center(s+ahead)-world.center(s);
    const yaw=clamp(travel/ahead+r.edge*.14,-.38,.38);
    if(mode===2){
      eye.set(x,r.y+1.49-.26*r.tuck,-s);
      target.set(x+travel+r.edge*4,ground+1.35+r.clearance*.9+e.firn_base(id,s+ahead)-e.firn_base(id,s),-s-ahead);
    }else{
      const px=focus-dz*yaw+ (mode===1 ? .64:.51);
      const py=Math.max(world.h(px,s-dz)+.92,smoothY+(mode===1?1.92:2.78)+.22*speed+fall*.15);
      eye.set(px,py,-s+dz);
      target.set(x+travel*.85+r.edge*2.7,smoothY+1.35+e.firn_base(id,s+ahead)-e.firn_base(id,s),-s-ahead);
    }
    camera.position.copy(eye);
    const fov=(camera.aspect<1?71:57)+speed*6+r.tuck*3+kick*2+(mode===2?7:0);
    camera.fov=follow(camera.fov,fov,6);
    camera.lookAt(target);
    if(mode!==2){
      const local=camera.worldToLocal(point.set(x,r.y+.82,-s));
      const tilt=Math.atan2(local.y,-local.z);
      const pan=Math.atan2(local.x,-local.z);
      const halfFov=T.MathUtils.degToRad(camera.fov)*.5;
      const sideLimit=Math.atan(Math.tan(halfFov)*camera.aspect)*.42;
      camera.rotateX(tilt-clamp(tilt,-halfFov*.42,halfFov*.28));
      camera.rotateY(clamp(pan,-sideLimit,sideLimit)-pan);
    }
    camera.rotateZ(-r.edge*(mode===2 ? .067:.027)+fall*.08);
    camera.updateProjectionMatrix();
    backdrop.position.copy(camera.position);
    renderer.render(scene,camera);
    lastS=s;
  }
  return {
    frame,resize,
    camera(){mode=(mode+1)%3;return ["Общий план","За спиной","От первого лица"][mode];},
    dispose(){
      const items=new Set();
      scene.traverse(obj=>{
        if(obj.geometry)items.add(obj.geometry);
        if(obj.material) {
          for(const material of [obj.material].flat()) {
            items.add(material);
            for(const tex of [material.map,material.bumpMap])if(tex&&!Object.values(assets).includes(tex))items.add(tex);
          }
        }
        if(obj.isInstancedMesh)items.add(obj);
        if(obj.shadow)items.add(obj.shadow);
      });
      for(const item of items)item.dispose();
    }
  };
}

function atmosphere({scene,id,e,h,gates}){
  if(id===0)return ()=>{};
  const random=rng(28171);
  const count=id===1?950:5600;
  const coords=new Float32Array(count*3);
  for(let i=0;i<coords.length;i++)coords[i]=random()*56;
  const geometry=new T.BufferGeometry();
  geometry.setAttribute("position",new T.BufferAttribute(coords,3));
  const flecks=new T.ShaderMaterial({
    uniforms:{secs:{value:0},tint:{value:id===1?new T.Color(0xffd5a5):new T.Color(0xc8eeff)}},
    vertexShader:`
      uniform float secs;
      varying float strength;
      void main(){
        float phase=fract(position.x*.784);
        vec3 drift=vec3(sin(position.z+secs*.83)+secs*.75,-secs*(.81+phase),0.);
        vec3 local=mod(position-cameraPosition+drift,vec3(56.,19.,56.))-vec3(28.,9.5,28.);
        vec4 mv=viewMatrix*vec4(cameraPosition+local,1.);
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp((17.+phase*31.)/max(-mv.z,.15),1.,12.);
        strength=.61*(1.-smoothstep(12.,27.,length(local)))*smoothstep(.2,2.,-mv.z);
      }`,
    fragmentShader:`
      varying float strength;
      uniform vec3 tint;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        gl_FragColor=vec4(tint,strength*max(0.,1.-dot(p,p)));
        #include <colorspace_fragment>
      }`,transparent:true,depthWrite:false
  });
  const flakes=new T.Points(geometry,flecks);flakes.frustumCulled=false;scene.add(flakes);
  if(id===1)return (r,t)=>{flecks.uniforms.secs.value=t;};
  const lights=[];
  for(let i=0;i<4;i++){
    const torch=new T.PointLight(0xffac5b,34,10,1.8);
    lights.push(torch);scene.add(torch);
  }
  const helmet=new T.SpotLight(0xe4f6ff,46,24,.61,.88,1.45);
  scene.add(helmet,helmet.target);
  return (r,t)=>{
    flecks.uniforms.secs.value=t;
    helmet.position.set(r.x+r.edge*.14,r.y+1.46,-r.s-.61);
    helmet.target.position.set(r.x+r.edge*2.7,r.y-1.42,-r.s-6);
    // Keep the most recently passed pair lit until it leaves the camera.
    const previous=r.next_gate>0?r.next_gate-1:0;
    const index=r.s-e.firn_gate_s(id,previous)<14?previous:r.next_gate;
    for(let i=0;i<lights.length;i++){
      const n=index+Math.floor(i/2);
      const s=e.firn_gate_s(id,n);
      const x=e.firn_gate_x(id,n)+(i%2===0?-1:1)*e.firn_gate_radius(id);
      lights[i].position.set(x,h(x,s)+2.12,-s);
      lights[i].intensity=n<gates?34:0;
    }
  };
}
