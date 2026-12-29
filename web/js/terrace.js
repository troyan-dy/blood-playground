import * as T from "three";
import {rng} from "./common.js";
import {RoundedBoxGeometry} from "three/addons/geometries/RoundedBoxGeometry.js";

// A shadow mask for fronds above the patio, projected in world space onto
// deck, coping, water and tiles so all four receive the same light.
export function palmShadows(){
  const c=document.createElement("canvas");c.width=2048;c.height=1464;
  const g=c.getContext("2d");g.fillStyle="white";g.fillRect(0,0,c.width,c.height);
  const rand=rng(731);
  function frond(x,y,angle,length){
    g.save();g.translate(x,y);g.rotate(angle);g.scale(length,length);
    g.strokeStyle="#141414";g.fillStyle="#151515";g.lineWidth=.009;
    g.beginPath();g.moveTo(0,0);g.quadraticCurveTo(.47,-.063,1,.177);g.stroke();
    for(let i=0;i<50;i++){
      const u=.09+(i+rand())*.0167;
      const h=.208*Math.pow(Math.sin(Math.PI*u),.7);
      const y=.303*u*u-.126*u;
      for(const sign of [-1,1]){
        const end=(.67+rand()*.45)*h*sign;
        const w=.009+rand()*.008;
        g.beginPath();g.moveTo(u,y);
        g.quadraticCurveTo(u+.071,y+end*.47,u+.111+rand()*.102,y+end+u*.14);
        g.quadraticCurveTo(u+.091+w,y+end*.5,u+w,y+.002);
        g.fill();
      }
    }
    g.restore();
  }
  for(const [x,y,theta,len] of [[85,1400,-.4,760],[1874,163,2.5,815],[-77,258,.5,710],[1920,1210,3.54,381]]){
    for(let i=0;i<7;i++)frond(x,y,theta+(i-3)*.51+rand()*.18,len*(.65+.54*rand()));
  }
  const softened=document.createElement("canvas");softened.width=c.width;softened.height=c.height;
  const ctx=softened.getContext("2d");ctx.filter="blur(3px)";ctx.drawImage(c,0,0);
  const texture=new T.CanvasTexture(softened);texture.anisotropy=4;
  return texture;
}

const shader=`
  varying vec3 p;
  varying vec3 n;
  uniform sampler2D canopy;
  uniform sampler2D skyMap;
  uniform sampler2D teak;
  uniform sampler2D stone;
  uniform sampler2D film;
  uniform vec4 spray;
  uniform vec3 light;
  uniform float kind;
  float hash(vec2 p){return fract(sin(dot(mod(p,163.),vec2(13.71,37.13)))*46357.85);}
  float noise(vec2 p){
    vec2 i=floor(p),a=fract(p);a*=a*(3.-2.*a);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),a.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),a.x),a.y);
  }
  void main(){
    vec2 uv=p.xz;
    float shade=texture2D(canopy,(p.xz-(p.y-.2)*light.xz/light.y)/vec2(14.,10.)+.5).r;
    vec2 edge=abs(p.xz)-vec2(4.,2.5);
    float rim=max(edge.x,edge.y);
    vec3 paint;
    if(kind==0.){
      // Change the offset row by row to break up repeated wood grain.
      vec2 tex=vec2(uv.x/3.8,uv.y/2.42);
      float row=floor(tex.y*16.);
      vec2 offset=vec2(hash(vec2(row,3.737))*2.,0.);
      vec3 wood=textureGrad(teak,tex+offset,dFdx(tex),dFdy(tex)).rgb;
      float sunBleach=noise(uv*.57)*.25+.045;
      paint=mix(wood,vec3(dot(wood,vec3(.31,.53,.16))),sunBleach);
      paint*=1.08+noise(uv*1.52)*.1;
      paint*=.48+.52*smoothstep(.374,.483,rim);
    }else{
      vec2 q=uv*1.6;
      float coord=edge.x>edge.y?q.y:q.x;
      float joint=abs(fract(coord+.5)-.5);
      float aa=max(.004,.56*fwidth(coord));
      paint=texture2D(stone,uv/1.53+hash(vec2(floor(coord+.5),9.2))*.25).rgb;
      paint*=1.-.53*smoothstep(.491-aa,.503+aa,joint);
      paint*=.65+.35*smoothstep(.0,.09,p.y+.01);
      if(kind==2.){
        vec2 st=vec2(edge.x>edge.y?p.z:p.x,p.y);
        paint=texture2D(stone,st/1.53).rgb*vec3(.5,.79,.87);
      }
    }
    vec3 c=paint*(vec3(.174,.236,.319)+1.08*max(0.,dot(n,light))*shade*vec3(1.,.936,.82));
    vec2 lamp=vec2(.17,.61);
    for(int i=0;i<2;i++){
      vec2 end=vec2(4.327,.44+float(i)*.78);
      float d=distance(end,uv);
      c*=.64+.36*smoothstep(.069,.145,d);
      float projection=clamp(dot(uv-end,lamp)/dot(lamp,lamp),0.,1.);
      c*=.68+.32*smoothstep(.018,.056,length(uv-end-projection*lamp));
    }
    // The thin film follows the deck in world space, including after a
    // camera change. Wet wood is darker; deeper puddles reflect the sky.
    if(kind!=2. && n.y>.55){
      vec2 uvFilm=uv/vec2(50.,40.)+.5;
      float water=texture2D(film,uvFilm).r;
      float rough=noise(uv*16.)*.48+noise(uv*5.)*.52;
      float wet=smoothstep(.000015,.00026,water*(.63+rough));
      if(wet>.001){
        vec2 d=1./vec2(400.,320.);
        vec2 slope=vec2(
          texture2D(film,uvFilm+vec2(d.x,0.)).r-texture2D(film,uvFilm-vec2(d.x,0.)).r,
          texture2D(film,uvFilm+vec2(0.,d.y)).r-texture2D(film,uvFilm-vec2(0.,d.y)).r);
        vec2 rel=uv-spray.xy;
        float range=length(rel);
        float ripples=sin(range*34.-spray.w*22.)*spray.z*exp(-range*3.1);
        vec2 turb=rel/max(.03,range)*ripples*.28+vec2(rough-.5)*.043;
        vec3 surface=normalize(vec3(turb.x-slope.x*2.7,1.,turb.y-slope.y*2.7));
        vec3 reflected=reflect(normalize(p-cameraPosition),surface);
        float gleam=pow(max(0.,dot(reflected,light)),98.);
        float leaf=texture2D(canopy,(uv+reflected.xz*1.72)/vec2(14.,10.)+.5).r;
        vec3 sky=texture2D(skyMap,clamp(.5+.465*reflected.xz,vec2(.002),vec2(.998))).rgb*(.5+.75*leaf);
        float deep=smoothstep(.00023,.0016,water*(.74+.55*rough));
        vec3 puddle=mix(c*vec3(.33,.41,.47),sky,.10+.34*deep);
        puddle+=vec3(.81,.94,1.)*(gleam*.79+abs(ripples)*.51);
        puddle+=.045*vec3(.7,.89,1.)*(1.-smoothstep(.00016,.00043,water));
        c=mix(c,puddle,wet);
      }
    }
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }
`;

const vertexShader=`
  varying vec3 p;
  varying vec3 n;
  void main(){
    p=(modelMatrix*vec4(position,1.)).xyz;
    n=normalize(mat3(modelMatrix)*normal);
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }`;

export function terrace(scene,uniforms){
  const mats=[0,1,2].map(kind=>new T.ShaderMaterial({
    uniforms:{...uniforms,kind:{value:kind}},vertexShader,fragmentShader:shader
  }));
  function put(geo,mat,x,y,z){
    const object=new T.Mesh(geo,mat);
    object.position.set(x,y,z);
    scene.add(object);
  }
  for(const side of [-1,1]){
    put(new T.BoxGeometry(50,.16,17),mats[0],0,.067,side*11.37);
    put(new T.BoxGeometry(18,.16,5.75),mats[0],side*13.37,.067,0);
    put(new RoundedBoxGeometry(8.76,.109,.385,2,.014),mats[1],0,.157,side*2.687);
    put(new RoundedBoxGeometry(.385,.109,5.,2,.014),mats[1],side*4.187,.157,0);
    put(new T.BoxGeometry(8,.59,.12),mats[2],0,-.15,side*2.56);
    put(new T.BoxGeometry(.12,.59,5.25),mats[2],side*4.06,-.15,0);
  }
  const steel=new T.ShaderMaterial({
    uniforms:{skyMap:uniforms.skyMap},vertexShader,fragmentShader:`varying vec3 p;varying vec3 n;uniform sampler2D skyMap;
      void main(){
        vec3 r=reflect(normalize(p-cameraPosition),normalize(n));
        float a=smoothstep(-.25,.04,r.y);
        vec3 reflected=mix(vec3(.08,.27,.31),vec3(.81,.7,.52),a);
        reflected=mix(reflected,vec3(.008,.022,.04),smoothstep(.0,.08,r.y));
        vec3 sky=texture2D(skyMap,clamp(.5+.49*r.xz,vec2(.002),vec2(.998))).rgb;
        reflected=mix(reflected,sky*1.2+.034,smoothstep(.12,.29,r.y));
        float spec=pow(max(0.,dot(r,normalize(vec3(-.25,1.,-.6)))),30.);
        gl_FragColor=vec4(reflected*.91+spec,1.);
        #include <colorspace_fragment>
      }`
  });
  const V=(x,y)=>new T.Vector3(x,y,0);
  const curve=new T.CatmullRomCurve3([V(3.78,-.34),V(3.78,.53),V(3.81,.73),V(3.99,.89),V(4.17,.89),V(4.31,.76),V(4.33,.2)]);
  const rail=new T.TubeGeometry(curve,48,.036,16,false);
  for(const z of [.44,1.22]){
    put(rail,steel,0,0,z);
    put(new T.CylinderGeometry(.076,.097,.04,36),steel,4.329,.229,z);
  }
}
