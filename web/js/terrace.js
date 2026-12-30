import * as T from "three";
import {rng} from "./common.js";
import {sampleField,airborne,projectedLight} from "./optics.js";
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

// Match film_at in Blood. Filter only on the current tread so a wet board
// cannot paint a waterline on the top of an otherwise dry stone.
const filmSampling=sampleField+`
  uniform sampler2D film;
  uniform float kind;
  const vec2 extent=vec2(50.,40.);
  vec2 materialUV(vec2 world,vec2 offset){
    vec2 halfCell=.5*extent/vec2(textureSize(film,0));
    vec2 outer=vec2(4.375,2.875);
    vec2 lip=kind==0.?outer:vec2(4.,2.5);
    vec2 a=abs(world+offset);
    if(kind==1.)a=min(a,outer-halfCell);
    a=max(a,(lip+halfCell)*step(lip,abs(world)));
    return .5+sign(world+offset)*a/extent;
  }
`;

const shader=filmSampling+airborne+projectedLight+`
  varying vec3 p;
  varying vec3 n;
  uniform sampler2D canopy;
  uniform sampler2D skyMap;
  uniform sampler2D teak;
  uniform sampler2D stone;
  uniform sampler2D wetness;
  uniform float elapsed;
  uniform vec3 light;
  const float eta=1./1.333;
  float hash(vec2 p){return fract(sin(dot(mod(p,163.),vec2(13.71,37.13)))*46357.85);}
  float noise(vec2 p){
    vec2 i=floor(p),a=fract(p);a*=a*(3.-2.*a);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),a.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),a.x),a.y);
  }
  float sunlight(){
    vec2 axis=light.xz/light.y;
    float shade=texture2D(canopy,(p.xz-(p.y-.2)*axis)/vec2(14.,10.)+.5).r;
    return shade*directLight(p.xz-p.y*axis);
  }
  vec3 reflectedSky(vec3 ray){
    vec2 q=.5+.485*ray.xz/(.78+max(ray.y,0.)*.29)+p.xz*.014;
    vec3 sky=texture2D(skyMap,clamp(q,vec2(.001),vec2(.999)),.8).rgb;
    vec2 leaf=(p.xz+ray.xz*(2.1/max(.25,ray.y)))/vec2(14.,10.)+.5;
    float opening=texture2D(canopy,leaf,1.4).r;
    vec3 dome=mix(vec3(.026,.066,.059),sky*vec3(3.2,3.8,4.35),opening);
    return mix(vec3(.04,.087,.11),dome,smoothstep(-.15,.22,ray.y));
  }
  float fresnel(float c){
    float t=sqrt(1.-eta*eta*(1.-c*c));
    vec2 r=vec2(eta*c-t,c-eta*t)/vec2(eta*c+t,c+eta*t);
    return dot(r,r)*.5;
  }
  // Slope from the transported sheet, plus short capillary ripples where
  // its curvature changes rapidly. There is no cursor or nozzle coordinate.
  vec3 sheetNormal(vec2 uv,float h,float rim){
    vec2 d=1./vec2(textureSize(film,0));
    vec2 dx=vec2(d.x,0.),dz=vec2(0.,d.y);
    vec4 around=vec4(sampleField(film,uv+dx),sampleField(film,uv-dx),
                     sampleField(film,uv+dz),sampleField(film,uv-dz));
    vec2 slope=(around.xz-around.yw)/(2.*d*extent);
    float bend=abs(4.*h-dot(around,vec4(1.)));
    float broken=smoothstep(.00043,.0052,bend);
    vec2 warp=vec2(noise(p.xz*8.14+elapsed*.31),noise(p.xz*10.1-elapsed*.29));
    vec2 q=p.xz+.093*(warp-.5);
    vec4 phase=cos(q.x*vec4(87.,-50.,117.,167.)+q.y*vec4(37.,109.,-130.,70.)
      -elapsed*vec4(19.2,22.7,32.4,34.8));
    vec2 glints=vec2(dot(phase,vec4(.84,-.36,.41,.38)),dot(phase,vec4(.36,.78,-.46,.16)));
    slope+=glints*(.012+.073*broken)*smoothstep(.00012,.003,h);
    // Surface tension curves the thin leading edge into a meniscus.
    slope+=rim*.24*slope/max(.0008,length(slope));
    return normalize(vec3(-slope.x,1.,-slope.y));
  }
  vec3 albedo(vec2 uv,vec2 edge){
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
      paint=textureGrad(stone,uv/1.53+hash(vec2(floor(coord+.5),9.2))*.25,dFdx(uv)/1.53,dFdy(uv)/1.53).rgb;
      paint*=1.-.53*smoothstep(.491-aa,.503+aa,joint);
      paint*=.65+.35*smoothstep(.0,.09,p.y+.01);
      if(kind==2. || n.y<.55){
        vec2 st=vec2(edge.x>edge.y?p.z:p.x,p.y);
        paint=texture2D(stone,st/1.53).rgb;
        paint*=kind==2.?vec3(.5,.79,.87):vec3(.92);
      }
    }
    return paint;
  }
  void main(){
    vec2 edge=abs(p.xz)-vec2(4.,2.5);
    vec3 eye=normalize(cameraPosition-p);
    float shade=sunlight();
    bool top=kind!=2. && n.y>.55;
    vec2 filmUV=top?materialUV(p.xz,vec2(0.)):p.xz/extent+.5;
    float h=sampleField(film,filmUV);
    float stain=sampleField(wetness,filmUV);
    if(top && h<.001 && stain>0.){
      // Only the contact line follows sub-cell channels in the wood grain.
      vec2 grain=vec2(noise(p.xz*vec2(8.,56.)),noise(p.xz*vec2(14.,42.)))-.5;
      filmUV=materialUV(p.xz,grain*vec2(.036,.015)*(1.-smoothstep(.00024,.001,h)));
      h=sampleField(film,filmUV);
      stain=sampleField(wetness,filmUV);
    }
    float coverage=0.,lip=0.;
    vec3 normal=normalize(n);
    vec2 sampleAt=p.xz;
    if(top && h>.00001){
      // Resolve an uneven contact line below the 4.17 cm simulation grid.
      float grain=noise(p.xz*vec2(21.,79.))*.47+noise(p.xz*vec2(9.,32.))*.53;
      float threshold=(.000032+.00026*grain)*(kind==0.?1.:.56);
      coverage=smoothstep(.36,1.23,h/threshold);
      lip=coverage*(1.-smoothstep(1.,2.8,h/threshold));
      normal=sheetNormal(filmUV,h,lip);
      vec3 through=refract(-eye,normal,eta);
      sampleAt+=through.xz*h/max(.28,-through.y);
    }
    vec3 paint=albedo(sampleAt,edge);
    vec3 c=paint*(vec3(.174,.236,.319)+1.08*max(0.,dot(n,light))*shade*vec3(1.,.936,.82));
    vec2 lamp=vec2(.17,.61);
    for(int i=0;i<2;i++){
      vec2 end=vec2(4.327,.44+float(i)*.78);
      float d=distance(end,p.xz);
      c*=.64+.36*smoothstep(.069,.145,d);
      float projection=clamp(dot(p.xz-end,lamp)/dot(lamp,lamp),0.,1.);
      c*=.68+.32*smoothstep(.018,.056,length(p.xz-end-projection*lamp));
    }
    if(top){
      // Damp fibres remain dark after the free surface has flowed away.
      vec3 absorption=kind==0.?vec3(.37,.32,.28):vec3(.62,.67,.72);
      c*=mix(vec3(1.),absorption,max(coverage,smoothstep(.17,.95,stain)));
      if(coverage>0.){
        vec3 reflection=reflect(-eye,normal);
        float f=fresnel(clamp(dot(normal,eye),0.,1.));
        vec3 sky=reflectedSpray(reflectedSky(reflection),p,reflection,100.);
        vec3 water=mix(c,sky,f);
        float alignment=max(0.,dot(reflection,light));
        float glitter=.12*pow(alignment,99.)+.84*pow(alignment,1310.)+2.6*pow(alignment,6400.);
        water+=vec3(1.,.96,.89)*glitter*shade;
        c=mix(c,water,coverage);
      }
    }else if(kind!=0. && max(edge.x,edge.y)<.05){
      // Spilling over the inner lip, the same film continues down the wall.
      vec2 axis=edge.x>edge.y?vec2(sign(p.x),0.):vec2(0.,sign(p.z));
      float side=edge.x>edge.y?p.z:p.x;
      float runoff=sampleField(film,filmUV+axis*.021/extent);
      float flow=smoothstep(.00012,.0019,runoff);
      if(flow>0.){
        vec2 r=vec2(side*82.,(p.y+elapsed*1.47)*14.);
        float streak=noise(r);
        vec3 curtain=normalize(n+vec3(.12,.22,.07)*(streak-.5));
        vec3 ray=reflect(-eye,curtain);
        vec3 wet=mix(c*.56,reflectedSky(ray),.04+.19*streak);
        c=mix(c,wet,flow*smoothstep(.09,.6,streak));
      }
    }
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }
`;

const vertexShader=filmSampling+`
  varying vec3 p;
  varying vec3 n;
  void main(){
    p=(modelMatrix*vec4(position,1.)).xyz;
    n=normalize(mat3(modelMatrix)*normal);
    #ifdef WOOD
      // The centre of the terrace is tessellated at the solver's spacing.
      vec2 limit=vec2(8.,6.5)-abs(p.xz);
      float taper=smoothstep(.0,.12,min(limit.x,limit.y));
      p.y+=min(.061,sampleField(film,materialUV(p.xz,vec2(0.))))*taper;
    #endif
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }`;

export function terrace(scene,uniforms){
  const filters=uniforms.film.value.magFilter===T.LinearFilter?{}:{MANUAL_BILINEAR:1};
  const mats=[0,1,2].map(kind=>new T.ShaderMaterial({
    uniforms:{...uniforms,kind:{value:kind}},defines:kind===0?{...filters,WOOD:1}:filters,
    vertexShader,fragmentShader:shader
  }));
  function put(geo,mat,x,y,z){
    const object=new T.Mesh(geo,mat);
    object.position.set(x,y,z);
    scene.add(object);
  }
  function boards(x,z,width,depth,segments=0){
    const sheet=new T.PlaneGeometry(width,depth,segments*width||1,segments*depth||1);
    put(sheet.rotateX(-Math.PI/2),mats[0],x,.147,z);
  }
  for(const side of [-1,1]){
    boards(0,side*13.25,50,13.5);
    boards(side*16.5,0,17,13);
    boards(0,side*4.6875,16,3.625,24);
    boards(side*6.1875,0,3.625,5.75,24);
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
