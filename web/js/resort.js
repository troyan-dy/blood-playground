import * as T from "three";
import {RoundedBoxGeometry} from "three/addons/geometries/RoundedBoxGeometry.js";
import {rng,clamp} from "./common.js";

const tmp=new T.Object3D();
const paint=(color,extra={})=>new T.MeshStandardMaterial({color,...extra});
function solid(parent,geom,mat,x=0,y=0,z=0) {
  const mesh=new T.Mesh(geom,mat);
  mesh.position.set(x,y,z);
  mesh.castShadow=mesh.receiveShadow=true;
  parent.add(mesh);return mesh;
}

function treeShape(frame){
  // A shallow curved canopy gives a visible trunk and depth from the side.
  const geo=new T.PlaneGeometry(1,1,6,3),pos=geo.attributes.position,uv=geo.attributes.uv;
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i);
    pos.setXYZ(i,x,pos.getY(i)+.5,.066-.46*x*x);
    uv.setX(i,(uv.getX(i)*.993+.0035+frame)/3);
  }
  geo.computeVertexNormals();
  return geo;
}
function rockShape(seed){
  const random=rng(seed);
  const geo=new T.IcosahedronGeometry(1,6);
  const a=geo.attributes.position,c=[];
  for(let i=0;i<a.count;i++){
    const x=a.getX(i), y=a.getY(i),z=a.getZ(i);
    const n=Math.sin(9*x+2*z+seed)*Math.cos(6*y+z*2)+.18*Math.cos(23*y-4*x+z*26);
    const d=1+.13*n+.08*Math.sin(7*z+5*y)+.027*Math.sin(31*x+21*y);
    a.setXYZ(i,(x+.17*y)*d,y*d*.93,z*d);
    const t=clamp((y+.22*n-.28)*7,0,1);
    const gray=.023+.042*Math.abs(Math.sin(22*x+15*y+11*z))+.013*n;
    c.push(gray+.49*t,gray*1.14+.57*t,gray*1.38+.66*t);
  }
  geo.setAttribute("color",new T.Float32BufferAttribute(c,3));
  geo.computeVertexNormals();
  // Keep the rock faces broken, but soften the mantle of snow above them.
  const normals=geo.attributes.normal;
  const normal=new T.Vector3(),radial=new T.Vector3();
  for(let i=0;i<a.count;i++){
    normal.fromBufferAttribute(normals,i);
    radial.fromBufferAttribute(a,i).normalize();
    normal.lerp(radial,.16+.55*c[3*i+1]).normalize();
    normals.setXYZ(i,normal.x,normal.y,normal.z);
  }
  return geo;
}
function stoneMaterial(texture){
  const mat=paint(0xffffff,{map:texture,bumpMap:texture,bumpScale:.105,vertexColors:true,roughness:.86});
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader
      .replace("#include <map_fragment>","")
      .replace("#include <color_fragment>",`
        vec3 stone=texture2D(map,vMapUv*vec2(4.,2.)).rgb;
        float frost=smoothstep(.22,.62,vColor.g+.17*stone.r);
        vec3 snow=vec3(.69,.78,.9)*(.93+.4*stone.r);
        diffuseColor.rgb=mix(stone*.85+vec3(.015,.021,.03),snow,frost);
      `);
  };
  return mat;
}
function instances(group,geo,mat,items){
  if(!items.length)return;
  const mesh=new T.InstancedMesh(geo,mat,items.length);
  for(let i=0;i<items.length;i++){
    const [x,y,z,sx,sy,sz,ay,tilt,shade]=items[i];
    tmp.position.set(x,y,z);tmp.rotation.set(0,ay,tilt);tmp.scale.set(sx,sy,sz);tmp.updateMatrix();
    mesh.setMatrixAt(i,tmp.matrix);
    if(shade)mesh.setColorAt(i,new T.Color(shade,shade*1.015,shade*1.03));
  }
  mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
}
export function scenery(world,group,a,b){
  const {id,e,rng:random,assets}=world,trees=[[],[],[]],rocks=[[],[]];
  if(!world.library){
    world.library={
      canopy:[0,1,2].map(treeShape),stones:[rockShape(16),rockShape(35)],
      spruce:new T.MeshBasicMaterial({map:assets.firs,color:[0xffffff,0xdfb2b4,0x457a9f][id],alphaTest:.47,side:T.DoubleSide,alphaToCoverage:true}),
      granite:stoneMaterial(assets.stone)
    };
  }
  const {spruce,granite,canopy,stones}=world.library;
  function fir(x,s,h,frame) {
    const y=world.h(x,s)-.14;
    const angle=Math.sign(world.center(s)-x)*(.24+.27*random())+(random()-.5)*.24;
    const shade=.72+random()*.31;
    const w=h*(.41+random()*.17);
    const tilt=(random()-.5)*.085;
    trees[frame].push([x,y,-s,w,h,w,angle,tilt,shade]);
    if(h>4)trees[(frame+1)%3].push([x,y,-s,w*.89,h*.982,w,angle+Math.PI*.48,tilt,shade*.82]);
  }
  function outcrop(x,s,h){
    const y=world.h(x,s);
    rocks[random()>.5?1:0].push([x,y-h*.18,-s,h*(.85+random()*.84),h*.81,h*(.78+random()*.67),random()*6,.42*(random()-.5),.85+random()*.26]);
  }
  for(const side of [-1,1]){
    for(let i=0;i<110;i++){
      const s=a+(b-a)*random();
      const exposure=.5+.5*Math.sin(.014*s+side*1.6+id*.43);
      let offset=world.width(s)+1.8+random()**1.4*69;
      if(exposure<.26 && offset<30)offset+=17;
      const x=world.center(s)+side*offset;
      if(i<15){
        outcrop(x,s,(.9+random()*2.2)*clamp((offset-10)/12,.36,3.8));
      }else if(random()<.54+.43*exposure-id*.09){
        fir(x,s,(4+random()**1.3*12)*(.76+exposure*.38),Math.floor(random()*3));
      }
    }
  }
  for(let i=0;i<world.gates;i++){
    const s=e.firn_hazard_s(id,i);
    if(s<a||s>=b)continue;
    const x=e.firn_hazard_x(id,i);
    if(i%2===1)fir(x,s,6+random()*2.5,1);
    else outcrop(x,s,1.08);
  }
  trees.forEach((list,i)=>instances(group,canopy[i],spruce,list));
  rocks.forEach((list,i)=>instances(group,stones[i],granite,list));
}

function textile(finish) {
  const c=document.createElement("canvas");
  c.width=finish?1536:256;c.height=finish?192:768;
  const ctx=c.getContext("2d"),w=c.width,h=c.height;
  ctx.fillStyle=finish?"#0e2031":"#ff4a0d";ctx.fillRect(0,0,w,h);
  ctx.fillStyle="#fff";ctx.textAlign="center";ctx.textBaseline="middle";
  if(finish){
    ctx.font="italic 1000 134px Arial";ctx.fillText("F I N I S H",w/2,h*.54);
    for(let x=0;x<6;x++)for(let y=0;y<4;y++)if((x+y)%2===0){
      ctx.fillRect(x*48,y*48,48,48);ctx.fillRect(w-(x+1)*48,y*48,48,48);
    }
  }else{
    ctx.translate(130,363);ctx.rotate(-Math.PI/2);
    ctx.font="italic 1000 155px Arial";ctx.fillText("FIRN",0,3);
    for(const x of [-283,-235,278,326]){ctx.beginPath();ctx.moveTo(x-25,123);ctx.lineTo(x+31,-132);ctx.lineTo(x+4,-132);ctx.lineTo(x-52,123);ctx.fill();}
  }
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return new T.MeshBasicMaterial({map,side:T.DoubleSide});
}

// A strip follows the terrain at sub-metre intervals so racing paint
// stays flush even on the lip of a jump.
function stripe(parent,world,s1,s2,xAt,half,mat) {
  const data=[],indices=[],n=Math.ceil((s2-s1)/.32);
  for(let i=0;i<=n;i++){
    const s=s1+(s2-s1)*i/n;
    for(const sign of [-1,1]){
      const x=xAt(s)+sign*half;
      data.push(x,world.h(x,s)+.028,-s);
    }
    const p=i*2;
    if(i<n)indices.push(p,p+1,p+2,p+2,p+1,p+3);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(data,3));geo.setIndex(indices);
  const mesh=new T.Mesh(geo,mat);parent.add(mesh);
}

export function raceFurniture(world){
  const {e,id,scene,center,h,gates,length}=world;
  const flagMat=textile(false),finishMat=textile(true);
  const marker=paint(0xff490a),poleMat=paint(0x263445);
  const beacon=id===2?lamp():null;
  const blue=new T.MeshBasicMaterial({color:0x287ada,transparent:true,opacity:.63,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
  const flagGeo=new T.PlaneGeometry(.88,2.52,6,8);
  const pos=flagGeo.attributes.position;
  for(let i=0;i<pos.count;i++)pos.setZ(i,.1*Math.sin(pos.getX(i)*6+pos.getY(i)*3));
  const pole=new T.CylinderGeometry(.036,.054,3.8,8);
  const pad=new T.CylinderGeometry(.14,.14,.83,10);
  const furniture=[];
  for(let i=0;i<gates;i++){
    const s=e.firn_gate_s(id,i),cx=e.firn_gate_x(id,i);
    const group=new T.Group();scene.add(group);
    for(const side of [-1,1]){
      const x=cx+side*e.firn_gate_radius(id),y=h(x,s);
      solid(group,pole,poleMat,x,y+1.79,-s);
      solid(group,pad,marker,x,y+.39,-s);
      if(beacon)beacon(group,x,y+3.75,-s);
      const flag=solid(group,flagGeo,flagMat,x+.44*side,y+2.35,-s);
      flag.rotation.y=-.12*side;
      stripe(group,world,s-6,s+.25,t=>x+side*(s-t)*.16,.093,blue);
    }
    furniture.push({group,s});
  }
  for(let i=0;i<e.firn_kickers(id);i++){
    const s=e.firn_kicker_s(id,i),group=new T.Group();scene.add(group);
    const start=s-7.5;
    for(const side of [-1,1]){
      stripe(group,world,start,s,t=>center(t)+3.36*side,.092,blue);
      for(const end of [s-1.6,s-3.1,s-4.6]){
        stripe(group,world,end-1,end,t=>center(t)+(end-t)*side*1.4,.155,blue);
      }
    }
    furniture.push({group,s});
  }
  const finish=new T.Group(),cx=center(length),cy=h(cx,length);
  const pillar=new T.CylinderGeometry(.34,.44,8.5,16);
  for(const sign of [-1,1])solid(finish,pillar,marker,cx+sign*14,cy+3.1,-length);
  solid(finish,new T.BoxGeometry(28.6,2.6,.38),finishMat,cx,cy+6.6,-length);
  stripe(finish,world,length-.4,length+.1,center,14,blue);
  furniture.push({group:finish,s:length});scene.add(finish);
  const lift=id===2?()=>{}:gondolas(world);
  return {update(r,t){
    for(const {group,s} of furniture)group.visible=s>r.s-14&&s<r.s+260;
    lift(r.s,t);
  }};
}

function gondolas(world){
  const {scene,center,h,length}=world;
  const steel=paint(0x46576b,{metalness:.27});
  const cabin=paint(0xe83e1b);
  const glass=paint(0x0b2548,{roughness:.15,metalness:.18});
  const random=rng(652);
  const pillar=new T.CylinderGeometry(.24,.54,1,10);
  const beam=new T.BoxGeometry(6.6,.38,.55);
  const lower=new RoundedBoxGeometry(2.19,.67,1.93,2,.19);
  const roof=new RoundedBoxGeometry(2.28,.19,2.1,2,.09);
  const windowBox=new RoundedBoxGeometry(2.12,1.49,1.89,2,.25);
  const mullion=new T.BoxGeometry(.074,1.24,1.93);
  const under=new RoundedBoxGeometry(1.86,.21,1.63,2,.1);
  const hook=new T.CylinderGeometry(.047,.06,1.25,8);
  const spans=[];
  // The lift crosses the piste high above the rider at intervals.
  for(let n=0;n<length-60;n+=318){
    const s=n+88+random()*38;
    const c=center(s);
    const start=new T.Vector3(c-56,h(c-56,s-36)+19,-s+36);
    const end=new T.Vector3(c+54,h(c+54,s+36)+19,-s-36);
    const group=new T.Group();scene.add(group);
    const cars=[];
    for(const tower of [start,end]){
      const pole=solid(group,pillar,steel,tower.x,tower.y-10,tower.z);
      pole.scale.y=20;
      solid(group,beam,steel,tower.x,tower.y,tower.z).rotation.y=-1;
    }
    for(const side of [-1,1]){
      const points=[];
      for(let i=0;i<=32;i++) {
        const t=i/32;
        const p=start.clone().lerp(end,t);
        p.y-=4*t*(1-t)*3.2;
        p.z+=side*2.35;
        points.push(p);
      }
      const curve=new T.CatmullRomCurve3(points);
      solid(group,new T.TubeGeometry(curve,48,.032,5,false),steel);
      for(let i=0;i<3;i++){
        const car=new T.Group();
        car.rotation.y=.57;group.add(car);
        solid(car,windowBox,glass,0,-2.05);
        solid(car,lower,cabin,0,-2.91);
        for (const x of [-.78,0,.78])solid(car,mullion,steel,x,-2.01);
        solid(car,under,steel,0,-3.23);
        solid(car,roof,cabin,0,-1.34);
        solid(car,hook,steel,0,-.65);
        cars.push({car,curve,side,offset:(i+(side>0 ? .47:0))/3});
      }
    }
    spans.push({s,group,cars});
  }
  return (s,t)=>{
    for(const span of spans){
      span.group.visible=span.s>s-60&&span.s<s+258;
      if(!span.group.visible)continue;
      for(const {car,curve,side,offset} of span.cars) {
        const f=(t*.039+offset)%1;
        curve.getPoint(side>0?f:1-f,car.position);
        car.rotation.z=.022*Math.sin(t*2+offset*9);
      }
    }
  };
}

function lamp(){
  const c=document.createElement("canvas");c.width=c.height=64;
  const g=c.getContext("2d"),halo=g.createRadialGradient(32,32,1,32,32,32);
  halo.addColorStop(0,"#fffde0");halo.addColorStop(.12,"#ffcc7cbd");
  halo.addColorStop(.32,"#ff872366");halo.addColorStop(1,"#ff752300");
  g.fillStyle=halo;g.fillRect(0,0,64,64);
  const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;
  const glow=new T.SpriteMaterial({map:texture,transparent:true,blending:T.AdditiveBlending,depthWrite:false});
  const marker=new T.MeshBasicMaterial({color:0xfff0ac});
  const glass=new T.SphereGeometry(.094,8,6);
  return (group,x,y,z)=>{
    const sprite=new T.Sprite(glow);
    sprite.scale.set(2.4,2.4,1);sprite.position.set(x,y,z);
    group.add(sprite);solid(group,glass,marker,x,y,z);
  };
}
