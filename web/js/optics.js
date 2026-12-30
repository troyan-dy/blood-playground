import * as T from "three";

// Some WebGL 2 devices can fetch R32F but cannot filter it in hardware.
export const sampleField=`
  float sampleField(sampler2D heights,vec2 uv){
    #ifdef MANUAL_BILINEAR
      vec2 resolution=vec2(textureSize(heights,0));
      vec2 cell=uv*resolution-.5;
      vec2 base=floor(cell)+.5;
      vec2 f=fract(cell);
      float a=textureLod(heights,base/resolution,0.).r;
      float b=textureLod(heights,(base+vec2(1.,0.))/resolution,0.).r;
      float c=textureLod(heights,(base+vec2(0.,1.))/resolution,0.).r;
      float d=textureLod(heights,(base+1.)/resolution,0.).r;
      return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
    #else
      return textureLod(heights,uv,0.).r;
    #endif
  }
`;

// Both the view rays and the solar pass use these Blood fields. Heights
// are in metres, so gradients stay consistent when ripple resolution changes.
const waves=sampleField+`
  uniform sampler2D field;
  uniform sampler2D ripple;
  uniform sampler2D aeration;
  uniform float depth;
  uniform float elapsed;
  uniform float breeze;
  uniform vec3 light;
  uniform vec4 sphere;
  const vec2 size=vec2(8.,5.);
  const vec2 atlas=vec2(12.5,9.5);
  const float eta=1./1.333;
  const vec3 extinction=vec3(.513,.175,.094);
  vec2 coords(vec2 p){return p/size+.5;}
  float heightAt(vec2 uv){
    return clamp(sampleField(field,uv)+sampleField(ripple,uv),-.32,.196);
  }
  vec2 slope(sampler2D heights,vec2 uv,float radius){
    vec2 h=radius/vec2(textureSize(heights,0));
    vec2 dx=vec2(h.x,0.),dz=vec2(0.,h.y);
    return vec2(sampleField(heights,uv+dx)-sampleField(heights,uv-dx),
                sampleField(heights,uv+dz)-sampleField(heights,uv-dz))/(2.*h*size);
  }
  // Fine, wind-driven waves below the bulk solver's useful bandwidth.
  // Each component follows the dispersion relation w^2=g|k|+sigma|k|^3/rho.
  vec2 windSlope(vec2 p) {
    if(breeze==0.)return vec2(0.);
    float t=elapsed;
    vec2 g=p+vec2(.073*sin(2.6*p.y+.52*t)+.042*sin(5.1*p.y-1.1*t),.063*cos(2.3*p.x-.36*t)+.027*sin(6.7*p.x+.47*t));
    vec4 a=cos(g.x*vec4(5.1,-3.3,12.3,10.7)+g.y*vec4(1.9,8.4,4.2,-11.6)-t*vec4(7.31,9.41,11.31,12.46));
    vec4 b=cos(g.x*vec4(21.3,-13.1,18.1,2.2)+g.y*vec4(-7.3,17.7,18.9,13.2)-t*vec4(14.89,14.73,16.06,11.47));
    vec4 c=cos(g.x*vec4(31.3,-7.2,42.7,27.5)+g.y*vec4(12.2,35.6,-13.5,-30.8)-t*vec4(18.23,18.97,21.12,20.23));
    vec2 gradient=vec2(
      dot(a,vec4(.023,-.010,.018,.012))+dot(b,vec4(.012,-.008,.009,.002))+dot(c,vec4(.007,-.001,.005,.004)),
      dot(a,vec4(.009,.021,.006,-.013))+dot(b,vec4(-.004,.012,.009,.014))+dot(c,vec4(.003,.007,-.002,-.005)));
    return gradient*min(1.64,1.96*sqrt(breeze));
  }
  vec3 surfaceNormal(vec2 uv,vec3 p){
    vec2 grad=slope(field,uv,1.25)+slope(ripple,uv,.85)+windSlope(p.xz);
    // Thin menisci turn the light at solid contacts, even in a still pool.
    vec2 gap=max(.5*size-abs(p.xz),vec2(0.));
    grad+=.30*sign(p.xz)*exp(-185.*gap);
    if(sphere.w>0.){
      vec3 delta=p-sphere.xyz;
      float line=exp(-185.*abs(length(delta)-sphere.w));
      grad-=.31*delta.xz*line/sphere.w;
    }
    return normalize(vec3(-grad.x,1.,-grad.y));
  }
  // Exact unpolarized dielectric reflectance at the air/water boundary.
  float fresnel(float c){
    float t=sqrt(1.-eta*eta*(1.-c*c));
    vec2 r=vec2(eta*c-t,c-eta*t)/vec2(eta*c+t,c+eta*t);
    return dot(r,r)*.5;
  }
  float poolHit(vec3 origin,vec3 ray,out vec3 normal){
    vec2 walls=(.5*size-sign(ray.xz)*origin.xz)/max(abs(ray.xz),vec2(.00001));
    float bed=(depth+origin.y)/max(.00001,-ray.y);
    normal=vec3(0.,1.,0.);
    if(min(walls.x,walls.y)>=bed)return bed;
    if(walls.x<walls.y){
      normal=vec3(-sign(ray.x),0.,0.);
      return walls.x;
    }
    normal=vec3(0.,0.,-sign(ray.z));
    return walls.y;
  }
  // Unfold each wall outwards onto the matching edge of the tiled floor.
  vec2 tileUV(vec3 hit,vec3 normal){
    return .5+(hit.xz-normal.xz*(hit.y+depth))/atlas;
  }
`;

// Both receivers use the moving atlas. Fade out at the last few texels
// so the edge of a cropped nozzle cannot cast an infinite shadow.
export const projectedLight=`
  uniform sampler2D sunField;
  uniform vec2 shadowOrigin;
  float directLight(vec2 intersection){
    vec2 uv=(intersection-shadowOrigin)/vec2(12.,8.);
    float edge=max(abs(uv.x),abs(uv.y));
    if(edge>=.5)return 1.;
    vec2 beam=textureLod(sunField,uv+.5,0.).rg;
    return 1.+(beam.g-beam.r)*(1.-smoothstep(.475,.5,edge));
  }
`;

const sunlight=projectedLight+`
  uniform sampler2D canopy;
  float sunMask(vec3 p){
    vec2 axis=light.xz/light.y;
    vec2 uv=(p.xz-(p.y-.2)*axis)/vec2(14.,10.)+.5;
    return texture2D(canopy,uv).r*directLight(p.xz-p.y*axis);
  }
  float ballVisibility(vec3 p,vec3 direction,float limit){
    if(sphere.w<=0.)return 1.;
    vec3 d=sphere.xyz-p;
    vec3 nearest=d-direction*clamp(dot(d,direction),0.,limit);
    return smoothstep(sphere.w-.014,sphere.w+.014,length(nearest));
  }
  // The ladder posts continue through the interface and intercept the
  // same reflected, refracted and incident rays as the rest of the pool.
  float ladderHit(vec3 origin,vec3 ray,float limit,out vec3 normal){
    normal=vec3(0.,1.,0.);
    float a=dot(ray.xz,ray.xz);
    if(a>.00001){
      for(int i=0;i<2;i++){
        vec2 delta=origin.xz-vec2(3.78,.44+.78*float(i));
        float b=dot(delta,ray.xz);
        float disc=b*b-a*(dot(delta,delta)-.036*.036);
        if(disc>=0.){
          float t=(-b-sqrt(disc))/a;
          float y=origin.y+t*ray.y;
          if(t>0. && t<limit && y>-.84 && y<.55){
            limit=t;
            vec2 n=normalize(delta+ray.xz*t);
            normal=vec3(n.x,0.,n.y);
          }
        }
      }
    }
    if(ray.y<-.00001){
      for(int i=0;i<3;i++){
        float t=(-.15-.295*float(i)-origin.y)/ray.y;
        vec2 diff=origin.xz+ray.xz*t-vec2(3.78,.83);
        if(t>0. && t<limit && abs(diff.x)<.053 && abs(diff.y)<.39){
          limit=t;normal=vec3(0.,1.,0.);
        }
      }
    }
    return limit;
  }
  float sunAtWater(vec3 p){
    vec3 n;
    if(p.x>3.74 && ladderHit(p,light,2.,n)<2.)return 0.;
    vec2 gap=.5*size-abs(p.xz+(.212-p.y)*light.xz/light.y);
    return sunMask(p)*smoothstep(-.012,.012,min(gap.x,gap.y))*ballVisibility(p,light,4.);
  }
  float intersectSphere(vec3 origin,vec3 ray) {
    vec3 rel=origin-sphere.xyz;
    float b=dot(ray,rel);
    float d=b*b-dot(rel,rel)+sphere.w*sphere.w;
    return d<0. ? -1. : -b-sqrt(d);
  }
  // Store the sunward face of the ball in an unused corner of the atlas.
  vec3 waterLight(){return -refract(-light,vec3(0.,1.,0.),eta);}
  vec2 ballUV(vec3 p){
    vec3 L=waterLight();
    vec3 x=normalize(vec3(L.z,0.,-L.x));
    vec3 y=cross(L,x);
    vec3 rel=p-sphere.xyz;
    return .5+(vec2(5.,3.5)+vec2(dot(rel,x),dot(rel,y)))/atlas;
  }
`;

function sampling(uniforms){
  return uniforms.field.value.magFilter===T.LinearFilter?{}:{MANUAL_BILINEAR:1};
}

// Each photon packet travels from a fixed surface cell to its first
// intersection with a tile or the ball. Additive splats sum folds, including
// the four walls, with a compact kernel whose integral is one. The atlas and
// the emission lattice use the same samples/metre. 8-bit storage leaves room
// for six times the irradiance on calm water without float-blending extensions.
export function lightPass(uniforms){
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,3);
  const density=128;
  const target=new T.WebGLRenderTarget(12.5*density,9.5*density,{depthBuffer:false});
  const material=new T.ShaderMaterial({
    uniforms:{...uniforms,photonsPerMetre:{value:density}},
    defines:sampling(uniforms),
    depthTest:false,depthWrite:false,transparent:true,
    blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor,blendEquation:T.AddEquation,
    vertexShader:waves+sunlight+`
      uniform float photonsPerMetre;
      varying vec3 energy;
      void main(){
        int width=int(size.x*photonsPerMetre);
        vec2 cell=vec2(gl_VertexID%width,gl_VertexID/width);
        vec2 uv=(cell+.5)/(size*photonsPerMetre);
        vec2 xz=(uv-.5)*size;
        vec3 p=vec3(xz.x,heightAt(uv),xz.y);
        vec3 n=surfaceNormal(uv,p);
        float c=clamp(dot(n,light),0.,1.);
        vec3 ray=refract(-light,n,eta);
        vec3 normal;
        float t=poolHit(p,ray,normal);
        float ball=intersectSphere(p,ray);
        bool onBall=sphere.w>0. && ball>=0. && ball<t;
        if(onBall)t=ball;
        vec3 hit=p+t*ray;
        float flux=sunAtWater(p);
        vec3 post;
        if(max(p.x,hit.x)>3.74 && ladderHit(p,ray,t,post)<t)flux=0.;
        flux*=c/(light.y*n.y)*(1.-fresnel(c));
        flux*=1.-.81*sampleField(aeration,uv);
        // A finite solar disc and unresolved ripples soften distant foci.
        float radius=1.94+t*.00465*photonsPerMetre;
        energy=exp(-extinction*t)*flux*(3./(6.*3.14159265*radius*radius));
        vec2 destination=onBall?ballUV(hit):tileUV(hit,normal);
        gl_Position=vec4(destination*2.-1.,0.,1.);
        gl_PointSize=2.*radius;
      }`,
    fragmentShader:`
      varying vec3 energy;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float weight=max(0.,1.-dot(p,p));
        gl_FragColor=vec4(energy*weight*weight,0.);
      }`
  });
  const photons=new T.BufferGeometry();
  photons.setDrawRange(0,8*5*density*density);
  const sheet=new T.Points(photons,material);
  sheet.frustumCulled=false;scene.add(sheet);
  uniforms.caustics={value:target.texture};
  return renderer=>{
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(target);renderer.setClearColor(0,0);
    renderer.render(scene,camera);
    renderer.setRenderTarget(previous);
  };
}

// Project the same airborne particles from a camera mirrored in the mean
// waterline. Four height slices allow the actual wave normal to displace the
// reflection of the top of a jet farther than that of the spray at its base.
const mirrorGrid=`
  const vec2 mirrorExtent=vec2(14.,10.);
  uniform vec2 mirrorOrigin;
  const float slab=.65;
  vec2 mirrorUV(vec2 p,float k){
    return .5*(p/mirrorExtent+.5+vec2(mod(k,2.),floor(.5*k)));
  }
`;

export function makeReflection(geometry,uniforms,u){
  const scene=new T.Scene();
  const target=new T.WebGLRenderTarget(2016,1440,{depthBuffer:false});
  const material=new T.ShaderMaterial({
    uniforms:{...uniforms,skyMap:u.skyMap,canopy:u.canopy},
    transparent:true,depthTest:false,depthWrite:false,
    blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor,blendEquation:T.AddEquation,
    vertexShader:mirrorGrid+`
      attribute vec4 centre;
      attribute vec4 previous;
      uniform float fraction;
      varying vec3 eye;
      varying vec3 tangent;
      varying vec2 offset;
      varying float weight;
      varying vec3 p;
      void main(){
        p=mix(previous.xyz,centre.xyz,fraction);
        float distanceY=max(.001,cameraPosition.y+p.y);
        float scale=cameraPosition.y/distanceY;
        vec2 q=mix(cameraPosition.xz,p.xz,scale)-mirrorOrigin;
        vec2 axis=(cameraPosition.xz-p.xz)/distanceY;
        float aspect=sqrt(1.+dot(axis,axis));
        float radius=centre.w*scale;
        float support=max(.017,radius*2.45);
        eye=vec3(axis.x,-1.,axis.y)/aspect;
        vec2 along=normalize(axis+vec2(.000001,0.));
        tangent=vec3(along.x,length(axis),along.y)/aspect;
        offset=position.xy;
        weight=.59*radius*radius/(support*support);
        vec2 d=(along*offset.x*aspect+vec2(-along.y,along.x)*offset.y)*support;
        float k=clamp(floor((p.y+.14)/slab),0.,3.);
        gl_Position=vec4(mirrorUV(q+d,k)*2.-1.,0.,1.);
        if(previous.w==6.||any(greaterThan(abs(q),.5*mirrorExtent-support*aspect)))gl_Position=vec4(2.,2.,0.,1.);
      }`,
    fragmentShader:`
      uniform sampler2D skyMap,canopy;
      uniform vec3 light;
      varying vec3 eye;
      varying vec3 tangent;
      varying vec2 offset;
      varying float weight;
      varying vec3 p;
      void main(){
        float z=1.-dot(offset,offset);
        if(z<=0.)discard;
        vec3 n=eye*sqrt(z)+tangent*offset.x+cross(eye,tangent)*offset.y;
        vec3 inside=refract(-eye,n,1./1.333);
        vec3 exitNormal=reflect(n,inside);
        vec3 ray=refract(inside,-exitNormal,1.333);
        vec2 q=.5+.485*ray.xz/(.78+max(ray.y,0.)*.29)+p.xz*.014;
        vec3 sky=textureLod(skyMap,clamp(q,vec2(.001),vec2(.999)),2.).rgb;
        vec3 color=mix(vec3(.045,.15,.19),sky*2.6,smoothstep(.0,.25,ray.y));
        float sun=textureLod(canopy,.5+(p.xz-(p.y-.2)*light.xz/light.y)/vec2(14.,10.),1.).r;
        color+=sun*vec3(1.,.98,.93)*5.*pow(max(0.,dot(ray,light)),63.);
        gl_FragColor=vec4(color*.25,1.)*weight*z;
      }`
  });
  const droplets=new T.Mesh(geometry,material);
  droplets.frustumCulled=false;scene.add(droplets);
  u.reflectedDrops={value:target.texture};
  u.hasDrops={value:false};
  return (renderer,camera,active)=>{
    u.hasDrops.value=active>0;
    if(!active)return;
    renderer.setRenderTarget(target);renderer.render(scene,camera);
  };
}

export const airborne=mirrorGrid+`
  uniform sampler2D reflectedDrops;
  uniform bool hasDrops;
  vec3 reflectedSpray(vec3 base,vec3 p,vec3 ray,float limit){
    if(!hasDrops || ray.y<.03)return base;
    vec2 slope=ray.xz/ray.y;
    vec2 origin=p.xz-slope*p.y;
    vec2 shift=cameraPosition.xz-origin+cameraPosition.y*slope;
    vec4 lightSum=vec4(0.);
    for(int i=0;i<4;i++){
      float k=float(i);
      float h=slab*(k+.5)-.14;
      vec2 q=origin+shift*(h/(cameraPosition.y+h))-mirrorOrigin;
      if(h<p.y+limit*ray.y && all(lessThan(abs(q),.5*mirrorExtent))){
        lightSum+=textureLod(reflectedDrops,mirrorUV(q,k),0.);
      }
    }
    vec3 color=lightSum.rgb*4./max(lightSum.a,.012);
    return mix(base,color,1.-exp(-lightSum.a*8.));
  }
`;

const shared=sunlight+`
  uniform mat3 ballRotation;
  uniform sampler2D skyMap;
  uniform sampler2D stone;
  uniform sampler2D caustics;

  vec3 irradiance(vec2 uv){
    // The filter weights sum to six, undoing the encoding in the light pass.
    vec2 d=1.1/vec2(textureSize(caustics,0));
    vec3 c=texture2D(caustics,uv).rgb*2.;
    c+=texture2D(caustics,uv+d).rgb+texture2D(caustics,uv-d).rgb;
    c+=texture2D(caustics,uv+vec2(d.x,-d.y)).rgb+texture2D(caustics,uv+vec2(-d.x,d.y)).rgb;
    return c;
  }

  vec3 environment(vec3 ray,vec3 p){
    // Project the hemispherical reflection onto the photographed sky.
    // Nearby palms shift a little across the pool, distant clouds much less.
    vec2 q=.5+.485*ray.xz/(.78+max(ray.y,0.)*.29)+p.xz*.014;
    vec3 sky=texture2D(skyMap,clamp(q,vec2(.001),vec2(.999)),1.28).rgb;
    float horizon=smoothstep(-.28,.08,ray.y);
    return mix(vec3(.028,.147,.175),sky*vec3(1.52,1.62,1.76),horizon);
  }
  float hash(vec2 p){
    vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
    a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }
  vec3 rubber(vec3 p,vec3 ray){
    vec3 N=normalize(p-sphere.xyz);
    vec3 local=ballRotation*N;
    float phi=atan(local.x,local.z)+.41*local.y;
    float band=fract(phi*.95492966);
    float index=mod(floor(phi*.95492966),6.);
    vec3 color=vec3(.908,.892,.755);
    if(index==0.)color=vec3(.79,.037,.008);
    if(index==2.)color=vec3(.93,.355,.013);
    if(index==4.)color=vec3(.022,.14,.53);
    if(abs(local.y)>.941)color=vec3(.812,.111,.023);
    float seam=min(band,1.-band);
    float seamSlope=cos(band*6.28318)*min(1.,abs(local.y));
    color*=.67+.33*smoothstep(0.,.042,seam);
    vec3 tangent=normalize(cross(transpose(ballRotation)*vec3(0.,1.,0.),N)+vec3(.00001));
    N=normalize(N+tangent*(.068*sin(band*6.28318)+.035*seamSlope));
    float exposure=smoothstep(-.015,.008,p.y-heightAt(coords(p.xz)));
    vec3 direct=max(0.,dot(N,light))*sunMask(p)*vec3(1.05,.97,.84);
    vec3 filtered=max(0.,dot(N,waterLight()))*irradiance(ballUV(p))*vec3(.91,.853,.797);
    vec3 viewSpec=reflect(ray,N);
    float spec=pow(max(0.,dot(viewSpec,light)),240.)*sunMask(p);
    float rim=pow(1.-clamp(dot(N,-ray),0.,1.),4.);
    vec3 ambient=mix(vec3(.033,.179,.221),vec3(.345,.406,.475),smoothstep(-.9,.56,N.y));
    vec3 radiance=color*(ambient*mix(vec3(.44,.67,.78),vec3(1.),exposure)+mix(filtered,direct,exposure));
    radiance+=exposure*(vec3(.81)*spec+environment(viewSpec,p)*(.042+.28*rim));
    return radiance;
  }
`;
export function ballMaterial(uniforms){
  return new T.ShaderMaterial({
    uniforms,defines:sampling(uniforms),vertexShader:`
      varying vec3 p;
      void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}
    `,
    fragmentShader:waves+shared+`
      varying vec3 p;
      void main(){
        if(p.y<heightAt(coords(p.xz)))discard;
        gl_FragColor=vec4(rubber(p,normalize(p-cameraPosition)),1.);
        #include <colorspace_fragment>
      }`
  });
}

const ceramic=`
  vec3 tiles(vec3 hit,vec3 normal){
    bool floorTile=normal.y>.5;
    vec2 st=floorTile?hit.xz:vec2(abs(normal.x)>.5?hit.z:hit.x,hit.y);
    // Large-format limestone under the water, with narrow sanded joints.
    vec2 q=st*vec2(1.6,2.4);
    vec2 dist=abs(fract(q)-.5);
    float variation=hash(floor(q))-.5;
    float border=max(dist.x,dist.y);
    float aa=clamp(.65*fwidth(border),.002,.08);
    float grout=smoothstep(.494-aa,.502+aa,border);
    vec3 marble=textureGrad(stone,st/1.53+variation*.12,dFdx(st)/1.53,dFdy(st)/1.53).rgb;
    vec3 glaze=marble*vec3(.736,.868,1.)*(.95+variation*.112);
    glaze*=1.-grout*.155;
    if(!floorTile){
      glaze*=vec3(.79,.88,.94);
      if(hit.y>-.205&&hit.y<-.137)glaze*=vec3(.28,.44,.55);
    }
    vec2 edge=.5*size-abs(hit.xz);
    float shade=floorTile ? .42+.58*smoothstep(.0,.67,min(edge.x,edge.y)) : .56+.44*smoothstep(0.,.47,hit.y+depth);
    if(sphere.w>0.)shade*=.45+.55*smoothstep(.0,.165,distance(hit,sphere.xyz)-sphere.w);
    vec3 sun=irradiance(tileUV(hit,normal));
    vec3 ambient=vec3(.12,.249,.307)*(.82+.18*shade);
    vec3 solar=sun*vec3(.916,.86,.784);
    return glaze*(ambient+solar)*shade;
  }

  vec3 refracted(vec3 origin,vec3 ray){
    vec3 normal;
    float t=poolHit(origin,ray,normal);
    vec3 p=origin+t*ray;
    vec3 color=tiles(p,normal);
    float ball=intersectSphere(origin,ray);
    if(sphere.w>0. && ball>=0. && ball<t){
      t=ball;p=origin+t*ray;
      color=rubber(p,ray);
    }
    if(max(origin.x,p.x)>3.71){
      vec3 N;
      float ladder=ladderHit(origin,ray,t,N);
      if(ladder<t){
        t=ladder;
        vec3 rail=origin+t*ray;
        vec3 r=reflect(ray,N);
        float highlight=pow(max(0.,dot(r,light)),68.);
        color=mix(vec3(.029,.086,.117),vec3(.57,.74,.79),smoothstep(-.44,.32,r.y))+.6*highlight;
        if(N.y>.9){
          float grip=1.-smoothstep(.028,.038,abs(rail.x-3.78));
          color*=1.-grip*(.68+.11*cos((rail.x-3.78)*290.));
        }
        color*=.58+.42*sunMask(rail);
      }
    }
    vec3 transmission=exp(-extinction*t);
    vec3 scatter=vec3(.012,.158,.205);
    return mix(scatter,color,transmission);
  }
  vec3 reflected(vec3 p,vec3 ray){
    vec2 walls=(.5*size-sign(ray.xz)*p.xz)/max(abs(ray.xz),vec2(.00001));
    float t=min(walls.x,walls.y);
    vec3 sky=environment(ray,p)*2.65;
    vec3 rim=p+ray*t;
    float edge=clamp(.65*fwidth(rim.y),.004,.085);
    if(rim.y<.212+edge){
      vec2 st=vec2(walls.x<walls.y?rim.z:rim.x,rim.y);
      vec3 stoneSide=textureLod(stone,st/1.53,2.).rgb*vec3(.28,.43,.49);
      vec3 wall=mix(vec3(.03,.16,.18),stoneSide,smoothstep(-.14,.04,rim.y));
      sky=mix(wall,sky,smoothstep(.212-edge,.212+edge,rim.y));
    }
    if(rim.y>.212)t=100.;
    if(rim.x>3.74 || p.x>3.74){
      vec3 N;
      float rail=ladderHit(p,ray,t,N);
      if(rail<t){
        t=rail;
        sky=environment(reflect(ray,N),p+ray*t);
      }
    }
    float ball=intersectSphere(p,ray);
    if(ball>0. && ball<t && sphere.w>0.){
      t=ball;sky=rubber(p+ray*ball,ray);
    }
    return reflectedSpray(sky,p,ray,t);
  }
`;

const foam=`
  float valueNoise(vec2 p){
    vec2 i=floor(p),a=fract(p);
    a*=a*(3.-2.*a);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),a.x),
               mix(hash(i+vec2(0.,1.)),hash(i+1.),a.x),a.y);
  }
  // Only actual entrained air scatters here. The Blood field carries both
  // the wake and the decaying remnants of earlier impacts across the pool.
  vec3 whitewater(vec3 color,vec3 p,vec3 normal,vec3 ray,float sun){
    vec2 uv=coords(p.xz);
    float air=sampleField(aeration,uv);
    // Sample along the refracted sightline to separate the hazy submerged
    // plume from the bright patches bursting on the surface.
    float beneath=sampleField(aeration,coords(p.xz+ray.xz*.115));
    if(air+beneath<.001)return color;
    float deeper=sampleField(aeration,coords(p.xz+ray.xz*.235));
    float haze=1.-exp(-1.16*beneath-.71*deeper);
    sun=min(sun,1.06);
    color=mix(color,vec3(.139,.452,.515)*(.7+.30*sun),haze);
    vec2 flow=p.xz+normal.xz*.057;
    float body=valueNoise(flow*8.+elapsed*vec2(.76,-.85));
    float curl=valueNoise(flow*13.+elapsed*vec2(.43,1.1));
    flow+=.115*(vec2(body,curl)-.5);
    air=mix(air,sampleField(aeration,coords(flow)),.8);
    float lace=valueNoise(flow*34.+vec2(body*1.1+elapsed*.99,-curl));
    float bead=valueNoise(flow*97.+normal.xz+vec2(.92,1.7)*elapsed);
    float clump=body*.25+curl*.20+lace*.31+bead*.24;
    float density=air*(.58+.59*clump)+(clump-.54)*1.78;
    float coverage=smoothstep(.07,.67,density)*smoothstep(.0,.14,air);
    // At active impacts the surface is punctured. In these depressions
    // we see more of the suspended plume between the rafts of bubbles.
    float cavity=smoothstep(.00035,.0021,-sampleField(ripple,uv));
    coverage*=1.-.72*cavity;
    vec3 froth=vec3(.82,.958,1.)*(vec3(.21,.30,.34)+vec3(.55,.48,.42)*sun);
    froth*=.55+.53*bead+.25*lace;
    return mix(color,froth,.83*coverage);
  }
`;

export function waterMaterial(uniforms){
  return new T.ShaderMaterial({
    uniforms,defines:sampling(uniforms),side:T.DoubleSide,
    vertexShader:waves+`
      varying vec3 p;
      void main(){
        vec2 coord=vec2(uv.x,1.-uv.y);
        vec2 xz=(coord-.5)*size;
        p=vec3(xz.x,heightAt(coord),xz.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:waves+shared+airborne+ceramic+foam+`
      varying vec3 p;
      void main(){
        vec2 uv=coords(p.xz);
        vec3 n=surfaceNormal(uv,p);
        vec3 eye=normalize(cameraPosition-p);
        vec3 ray=refract(-eye,n,eta);
        vec3 bounce=reflect(-eye,n);
        float cosEye=clamp(dot(n,eye),0.,1.);
        vec3 color=mix(refracted(p,ray),reflected(p,bounce),fresnel(cosEye));
        if(sphere.w>0.){
          float gap=abs(length(p-sphere.xyz)-sphere.w);
          color*=.67+.33*smoothstep(.0,.107,gap);
        }
        float sunlight=sunAtWater(p);
        float sun=clamp(dot(bounce,light),0.,1.);
        color+=sunlight*vec3(1.,.978,.92)*(.043*pow(sun,60.)+.212*pow(sun,860.)+1.92*pow(sun,13500.));
        color=whitewater(color,p,n,ray,sunlight);
        // Soft highlight rolloff keeps detail in the brightest sun glitter.
        vec3 hot=max(color-.76,vec3(0.));
        color=min(color,.76)+.24*(1.-exp(-hot/.24));
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`
  });
}
