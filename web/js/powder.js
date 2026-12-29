import * as T from "three";
import {rng,clamp} from "./common.js";

export function powder(world){
  const {scene,h}=world,random=rng(84319);
  const count=920, points=new Float32Array(count*3),specks=new Float32Array(count*2);
  const vx=new Float32Array(count),vy=new Float32Array(count),vz=new Float32Array(count),ttl=new Float32Array(count);
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.BufferAttribute(points,3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute("dust",new T.BufferAttribute(specks,2).setUsage(T.DynamicDrawUsage));
  const effect=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`
      attribute vec2 dust; varying float opacity;
      void main(){
        vec4 mv=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(dust.y/max(.5,-mv.z),1.,168.);
        opacity=dust.x;
      }`,
    fragmentShader:`
      varying float opacity;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float a=max(0.,1.-dot(p,p));
        gl_FragColor=vec4(.9,.95,1.,opacity*a*a);
        #include <colorspace_fragment>
      }`
  });
  const jets=new T.Points(geo,effect);
  jets.frustumCulled=false;jets.renderOrder=5;scene.add(jets);

  const n=130,track=new T.BufferGeometry(),lines=new Float32Array(n*3*3),colors=new Float32Array(n*3*3);
  const indices=[];
  for(let i=0;i<n;i++){
    for(let j=0;j<3;j++){
      const c=j===1?[.34,.5,.75]:[.97,.985,1.0];
      const tint=[[1,1,1],[.84,.61,.65],[.16,.33,.52]][world.id];colors.set(c.map((v,k)=>v*tint[k]),(i*3+j)*3);
      if(i<n-1&&j<2){const m=i*3+j;indices.push(m,m+1,m+3,m+1,m+4,m+3);}
    }
  }
  track.setIndex(indices);track.setAttribute("position",new T.BufferAttribute(lines,3).setUsage(T.DynamicDrawUsage));
  track.setAttribute("color",new T.BufferAttribute(colors,3));
  const marks=new T.Mesh(track,new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true,transparent:true,opacity:.33,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}));
  marks.frustumCulled=false;scene.add(marks);
  const spot=new T.PlaneGeometry(1,1);
  const contact=new T.Mesh(spot,new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{opacity:{value:1}},
    vertexShader:"varying vec2 p;void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader:"varying vec2 p;uniform float opacity;void main(){vec2 v=(p-.5)*2.;float a=max(0.,1.-dot(v,v));gl_FragColor=vec4(.15,.23,.34,a*a*opacity);}"
  }));
  scene.add(contact);contact.rotation.order="YXZ";
  let cursor=0,lastTrack=-1,budget=0,samples=0,air=0;
  function reset(){
    ttl.fill(0);specks.fill(0);lastTrack=-1;samples=0;air=0;
    track.setDrawRange(0,0);
  }
  function update(r,dt,ground){
    const landing=air>0&&r.air===0?clamp(air,0,1.5):0;
    air=r.air;
    if(r.air===0&&dt>0){
      const force=.18+Math.abs(r.edge)*.94+r.brake+r.stun*.7;
      budget+=dt*r.speed*37*force+landing*125;
      while(budget>=1){
        budget--;
        const i=cursor++%count,k=i*3;
        const dust=random()<.14;
        const side=random()>.5?1:-1,strength=random()*force+landing;
        points[k]=r.x+.165*side-Math.sin(r.yaw)*.52;
        points[k+1]=r.y+.089+random()*.17;
        points[k+2]=-r.s+random()*.59;
        vx[i]=(side*2.7-r.edge*3.1)*(.18+strength);
        vy[i]=.9+random()*(2.3+2.7*strength);
        vz[i]=.23+.82*random()-r.speed*(.09+.35*random());
        ttl[i]=.26+random()*.37;
        specks[i*2+1]=dust?180+random()*338:8+random()*35;
      }
    }
    for(let i=0;i<count;i++){
      if(ttl[i]<=0)continue;
      const k=i*3;
      points[k]+=vx[i]*dt;points[k+1]+=vy[i]*dt;points[k+2]+=vz[i]*dt;
      vy[i]-=12*dt;ttl[i]-=dt;
      specks[i*2]=Math.max(0,ttl[i])*(specks[i*2+1]>60 ? .40:1.75);
    }
    geo.attributes.position.needsUpdate=geo.attributes.dust.needsUpdate=true;
    if(r.air>0){samples=0;lastTrack=-1;}
    else if(r.s-lastTrack>.115){
      lines.copyWithin(9,0,lines.length-9);
      const w=.155+r.brake*.255;
      for(let j=0;j<3;j++){
        const x=r.x+(j-1)*w;
        lines[j*3]=x;lines[j*3+1]=h(x,r.s)+.026;lines[j*3+2]=-r.s;
      }
      lastTrack=r.s;samples=Math.min(n,samples+1);
      track.setDrawRange(0,(samples-1)*12);track.attributes.position.needsUpdate=true;
    }
    contact.position.set(r.x,ground+.036,-r.s);
    contact.rotation.set(-Math.PI/2+r.pitch,-r.yaw,0);
    contact.scale.set(1+.48*r.clearance,2.4+.48*r.clearance,1);
    contact.material.uniforms.opacity.value=.52/(1+r.clearance*1.7);
  }
  return {update,reset};
}
