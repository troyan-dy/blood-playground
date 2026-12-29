import * as T from "three";
import {rng,clamp} from "./common.js";

const point=(x,y,z)=>new T.Vector3(x,y,z);
const vec=point(0,0,0),up=point(0,1,0);
function group(parent,x=0,y=0,z=0){
  const g=new T.Group();g.position.set(x,y,z);parent.add(g);return g;
}
function mesh(parent,geo,mat,x=0,y=0,z=0) {
  const part=new T.Mesh(geo,mat);
  part.position.set(x,y,z);part.castShadow=part.receiveShadow=true;
  parent.add(part);return part;
}
const material=(color,roughness=.69,extra={})=>new T.MeshStandardMaterial({color,roughness,...extra});
function makeCloth(color) {
  const noise=new Uint8Array(128*128);
  const random=rng(774);
  for(let i=0;i<noise.length;i++)noise[i]=60+random()*112;
  const map=new T.DataTexture(noise,128,128,T.RedFormat);
  map.needsUpdate=true;map.wrapS=map.wrapT=T.RepeatWrapping;
  map.repeat.set(3,3);
  const fabric=material(color,.77,{bumpMap:map,bumpScale:.0016});
  fabric.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace("#include <map_fragment>",`
      vec2 fabricUv=vBumpMapUv/3.;
      float angle=fabricUv.x*6.283185;
      float height=fabricUv.y;
      float weave=texture2D(bumpMap,vBumpMapUv).r;
      float creases=sin(47.*height+3.*sin(angle)+1.6*cos(3.*angle))*sin(4.*angle+height*16.);
      float gathers=.42+.58*pow(abs(height-.5)*2.,2.);
      float cavity=smoothstep(-.87,.55,creases);
      float opening=smoothstep(.02,.2,height)*(1.-smoothstep(.76,1.,height));
      float stitch=smoothstep(.014,.053,abs(cos(angle)));
      diffuseColor.rgb*=(.73+.24*opening)*(.91+.16*weave)*(.79+.21*stitch);
      diffuseColor.rgb*=1.-gathers*(1.-cavity)*.41;
    `);
  };
  return fabric;
}

// Ring cross-sections stay elliptical. Vary seams and folds along the limb
// without changing its end points, so both boots stay locked in bindings.
function garment(profile,depth=1,wrinkles=.04) {
  const pos=[],uv=[],faces=[],ns=32;
  const n=profile.length-1,rows=n*4;
  for(let j=0;j<=rows;j++){
    const v=j/rows,k=Math.min(n-1,Math.floor(v*n)),f=v*n-k;
    const [y0,r0,dx0=0]=profile[k],[y1,r1,dx1=0]=profile[k+1];
    const y=T.MathUtils.lerp(y0,y1,f),r=T.MathUtils.lerp(r0,r1,f);
    for(let i=0;i<=ns;i++){
      const u=i/ns,theta=u*2*Math.PI;
      const seam=Math.sin(theta),fold=Math.sin(47*v+3*seam+1.6*Math.cos(3*theta))*Math.sin(4*theta+v*16);
      const scale=1+wrinkles*(fold+.56*Math.sin(30*v+5*theta)+.36*Math.cos(15*theta));
      pos.push(r*scale*Math.cos(theta)*depth+T.MathUtils.lerp(dx0,dx1,f),y,r*seam*scale);
      uv.push(u,v);
      if(j<rows&&i<ns){
        const p=j*(ns+1)+i;
        faces.push(p,p+ns+1,p+1,p+1,p+ns+1,p+ns+2);
      }
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(pos,3));
  geo.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
  geo.setIndex(faces);geo.computeVertexNormals();
  return geo;
}

function deckShape() {
  const pos=[],faces=[],index=[];
  const sides=[1,-1],rows=72;
  for(let j=0;j<=rows;j++){
    const t=j/rows*2-1;
    const end=clamp((Math.abs(t)-.785)/.215,0,1);
    const top=.031+.103*end*end+.008*Math.cos(t*Math.PI);
    const w=(.136+.023*t*t)*Math.sqrt(1-end*end);
    for(const dy of [0,-.021])for(const side of sides)pos.push(side*w,top+dy,t*.862);
    if(j<rows){
      const k=j*4;
      for(const [a,b] of [[0,1],[1,3],[3,2],[2,0]]){
        faces.push(k+a,k+b,k+a+4,k+b,k+b+4,k+a+4);
        index.push(a===0?(t<-.78||t>.9?1:0):a===3?1:2);
      }
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(pos,3));
  geo.setIndex(faces);geo.computeVertexNormals();
  let first=0;
  // Assign the top, edge and base materials in three draws.
  const sorted=[];
  for(let i=0;i<3;i++){
    for(let j=0;j<index.length;j++)if(index[j]===i)sorted.push(...faces.slice(j*6,j*6+6));
    geo.addGroup(first,sorted.length-first,i);first=sorted.length;
  }
  geo.setIndex(sorted);return geo;
}

export function makeRider(){
  const frame=new T.Group(),root=group(frame),board=group(root),torso=group(root);
  const orange=makeCloth(0xff590c),orangeDark=makeCloth(0xb7380b);
  const pant=makeCloth(0x182338),leather=material(0x151c29,.45),dark=material(0x090f17);
  const shell=material(0x1d2839,.36,{metalness:.09}),silver=material(0xa6bacd,.36,{metalness:.56});
  const amber=material(0xff5614,.42);
  const sphere=new T.SphereGeometry(1,28,20),box=new T.BoxGeometry(1,1,1);
  function oval(parent,mat,x,y,z,w,h,d){
    const part=mesh(parent,sphere,mat,x,y,z);part.scale.set(w,h,d);return part;
  }
  function block(parent,mat,x,y,z,w,h,d){
    const part=mesh(parent,box,mat,x,y,z);part.scale.set(w,h,d);return part;
  }
  const deck=mesh(board,deckShape(),[shell,amber,silver]);
  deck.name="FIRN 162";
  for(const z of [.58,.61,.64]) block(board,amber,0,.033,z,.229,.003,.012).rotation.y=.24;
  const torsoGeo=garment([[0,.133],[.02,.198],[.063,.207],[.11,.2],[.14,.213],[.25,.214],[.4,.202],[.51,.238],[.568,.209],[.617,.128],[.64,0]],.744,.044);
  mesh(torso,torsoGeo,orange);
  oval(torso,orangeDark,.033,.564,0,.154,.107,.194);
  const hoodShape=garment([[0,0],[.025,.082],[.098,.159],[.174,.19],[.214,.172],[.242,.12],[.256,0]],.54,.093);
  const hood=mesh(torso,hoodShape,orange,.174,.349,0);
  hood.rotation.z=.29;
  oval(torso,orangeDark,.136,.56,0,.099,.057,.159);
  // Contrasting yoke seams, an embroidered alpine mark and cuff tabs.
  function piping(parent,material,coordinates,radius=.004) {
    const line=new T.CatmullRomCurve3(coordinates.map(a=>point(...a)));
    return mesh(parent,new T.TubeGeometry(line,18,radius,6),material);
  }
  for(const z of [-1,1]){
    piping(torso,orangeDark,[[.131,.46,.161*z],[.148,.398,.109*z],[.161,.352,.021*z]]);
    piping(torso,orangeDark,[[.08,.046,.179*z],[.113,.22,.141*z],[.106,.394,.164*z]]);
    piping(torso,silver,[[.162,.333,.04*z],[.17,.302,.015*z],[.173,.294,0]],.003);
    piping(torso,leather,[[.096,.076,.172*z],[.08,.034,.189*z],[.074,.007,.21*z]],.003);
    oval(torso,dark,.076,.009,.212*z,.007,.014,.007);
  }
  oval(torso,orangeDark,.136,.37,0,.036,.055,.12);
  // Piping, waterproof zipper, hem drawcord and side pocket.
  block(torso,dark,-.156,.335,0,.013,.534,.011).rotation.z=.023;
  block(torso,orangeDark,.079,.186,.188,.021,.252,.01).rotation.z=-.38;
  block(torso,dark,.077,.186,.196,.012,.203,.009).rotation.z=-.38;
  block(torso,silver,.115,.276,.193,.018,.037,.011).rotation.z=-.33;
  oval(torso,leather,0,.024,0,.15,.026,.202);
  oval(torso,dark,-.021,.631,0,.108,.103,.115);

  const head=group(torso,-.061,.722,0);
  oval(head,dark,-.025,-.033,0,.131,.148,.113);
  oval(head,shell,.017,.041,0,.166,.146,.146);
  const band=mesh(head,new T.CylinderGeometry(.151,.15,.046,48,1,true),dark,.018,.019,0);
  band.scale.x=1.114;
  block(head,leather,.184,.023,0,.009,.062,.047);
  for(const offset of [-.018,.018])block(head,silver,.19,.021,offset,.002,.006,.026);
  for(const z of [-.069,-.041,.041,.069]){
    oval(head,dark,.139,.118,z,.012,.007,.008);
  }
  oval(head,shell,-.067,.067,0,.141,.029,.145);
  oval(head,dark,-.131,-.009,0,.065,.076,.148);
  const lens=new T.ShaderMaterial({
    vertexShader:`varying vec3 n; varying vec3 d;
      void main(){n=normalMatrix*normal;vec4 p=modelViewMatrix*vec4(position,1.);d=p.xyz;gl_Position=projectionMatrix*p;}`,
    fragmentShader:`varying vec3 n;varying vec3 d;
      void main(){vec3 v=reflect(normalize(d),normalize(n));
      float m=smoothstep(.04,.078,v.y+.1*sin(16.*v.x)+.05*sin(25.*v.x));
      vec3 c=mix(vec3(.016,.039,.102),vec3(.045,.5,.95),m);
      c+=vec3(.17,.57,.53)*pow(abs(v.x),5.);
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
      }`
  });
  oval(head,lens,-.148,-.006,0,.066,.059,.14);
  for(const sign of [-1,1]){
    oval(head,leather,.032,-.043,.111*sign,.068,.084,.032);
    block(head,silver,.013,.006,sign*.15,.041,.013,.004).rotation.z=-.2;
    oval(head,dark,.01,.175,.038*sign,.061,.006,.009);
  }
  const legs=[],arms=[];
  const thigh=garment([[0,0],[.07,.102],[.26,.116],[.56,.127],[.84,.137],[1,.105],[1.08,0]],1.025,.066);
  const shin=garment([[-.16,0],[-.12,.117],[-.09,.112],[.07,.123],[.13,.106],[.33,.115],[.62,.106],[.89,.113],[1,.109],[1.1,.083],[1.18,0]],.97,.082);
  const upper=garment([[-.1,0],[-.01,.087],[.19,.095],[.61,.092],[.82,.094],[1,.093],[1.21,.049],[1.29,0]],1,.060);
  const lower=garment([[0,0],[.02,.06],[.09,.067],[.16,.077],[.52,.083],[.79,.084],[1,.09],[1.17,.055],[1.23,0]],1.03,.074);
  for(const sign of [-1,1]){
    const boot=group(board,0,.041,.282*sign);
    boot.rotation.y=.27*sign;
    block(boot,dark,0,.028,0,.304,.051,.133);
    oval(boot,leather,-.029,.079,0,.145,.07,.07);
    oval(boot,leather,.046,.138,0,.089,.129,.072);
    block(boot,shell,.132,.136,0,.026,.213,.14).rotation.z=-.16;
    for(const x of [-.09,.027]){
      const strap=oval(boot,dark,x,x<0 ? .108:.153,0,.035,.057,.086);
      strap.rotation.z=x<0?-.44:-.67;
      block(boot,silver,x,.106,.08,.037,.023,.009);
    }
    legs.push({sign,thigh:mesh(root,thigh,pant),shin:mesh(root,shin,pant)});
    const sleeve=mesh(root,upper,orange);
    const patch=block(sleeve,leather,.003,.65,.089*sign,.078,.152,.013);
    patch.rotation.y=sign*.06;
    block(sleeve,silver,.003,.65,.098*sign,.048,.025,.004);
    const glove=group(root);
    oval(glove,dark,0,-.042,0,.06,.098,.052);
    oval(glove,leather,-.049,-.018,.025*sign,.03,.067,.027).rotation.z=-.58;
    oval(glove,leather,0,.024,0,.072,.052,.065);
    block(glove,dark,.006,.03,.063*sign,.081,.031,.013);
    arms.push({sign,upper:sleeve,lower:mesh(root,lower,orange),glove});
  }
  function limb(part,a,b) {
    vec.subVectors(b,a);
    part.position.copy(a);part.scale.y=vec.length();
    part.quaternion.setFromUnitVectors(up,vec.normalize());
  }
  const shoulder=point(0,0,0),elbow=point(0,0,0),hand=point(0,0,0);
  const boot=point(0,0,0),knee=point(0,0,0),hip=point(0,0,0);
  let stance=1;
  function pose(r,t,fall,kick,held,dt) {
    if(r.s===0)stance=1;
    stance=T.MathUtils.lerp(stance,r.stance,1-Math.exp(-dt*8));
    const lean=r.edge,carve=Math.abs(lean);
    const grab=held&&kick?kick:0;
    const crouch=.15+.36*r.tuck+.26*carve+.13*r.brake+.41*kick+.14*grab;
    const bob=Math.sin(t*5.2)*.012+Math.cos(t*9.1)*.008;
    const hipY=.805-.20*crouch-.115*fall+bob;
    const hipX=.095+.062*crouch+lean*.172*stance;
    frame.position.set(r.x,r.y+.021+kick*.08,-r.s);
    frame.rotation.order="YXZ";
    frame.rotation.set(clamp(r.pitch,-.59,.48)+kick*.14,-r.yaw,fall*.77);
    root.rotation.y=r.spin+r.correction+(r.stance<0?Math.PI:0)-.34*stance-r.brake*.64-lean*.27;
    board.rotation.z=-lean*.244*stance+kick*.19;
    board.rotation.x=kick*.16;
    torso.position.set(hipX,hipY-.06,0);
    torso.rotation.order="YZX";
    torso.rotation.set((-.065-r.tuck*.21-grab*.62)*stance,-.63*stance-lean*.2-r.brake*.28,.24+crouch*.48-lean*.38*stance+grab*.3);
    head.rotation.set((.13+crouch*.16)*stance,-.83*stance+lean*.4,-.14-crouch*.19);
    for(const leg of legs){
      const side=leg.sign;
      boot.set(.044,.17,.282*side).applyQuaternion(board.quaternion);
      knee.set(-.11-crouch*.123+lean*.078,.441-.049*crouch,.292*side-.036);
      hip.set(hipX,hipY,.116*side);
      limb(leg.shin,boot,knee);limb(leg.thigh,knee,hip);
    }
    for(const arm of arms){
      const side=arm.sign;
      const swing=Math.sin(t*3.3+side)*.035+lean*side*.17;
      shoulder.set(.003,.505,.188*side).applyQuaternion(torso.quaternion).add(torso.position);
      elbow.copy(shoulder);
      const front=side*stance<0;
      elbow.x+=front ? .145+.09*carve:carve*.12;
      elbow.z+=side*(.23+.06*kick+.062*carve);
      elbow.y+=-.214+swing+.083*kick;
      hand.copy(elbow);hand.z+=side*(.192+.064*carve+.065*kick);
      hand.x+=front ? .022:-.176;hand.y+=-.127+swing+.09*kick;
      if(front && grab){
        hand.lerp(vec.set(-.14,.118,.47*side),grab);
        elbow.lerp(vec.set(-.38,.50,.43*side),grab);
      }
      limb(arm.upper,elbow,shoulder);limb(arm.lower,hand,elbow);
      arm.glove.position.copy(hand);
      arm.glove.quaternion.copy(arm.lower.quaternion);
    }
  }
  return {root:frame,pose};
}
