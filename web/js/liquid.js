import * as T from "three";
import {makeReflection} from "./optics.js";

// A depth surface and an optical thickness integral from the same moving
// parcels. No centre line, connectivity, time-based fade or impact decal.
// A third projection follows the sunlight, independent of the camera.
const attributes=`
  attribute vec4 centre;
  attribute vec4 previous;
  attribute vec4 velocity;
  attribute float neighbours;
  uniform float fraction;
  uniform vec3 light;
  vec3 interpolate(){return mix(previous.xyz,centre.xyz,fraction);}
`;

const particleVertex=attributes+`
  uniform vec2 pixels;
  varying vec2 uvDrop;
  varying vec4 shape;
  varying vec3 motion;
  void main(){
    vec4 eye=viewMatrix*vec4(interpolate(),1.);
    vec3 speed=mat3(viewMatrix)*velocity.xyz;
    vec2 axis=speed.xy+vec2(.0001);
    float projected=length(axis);
    axis/=projected;
    float density=smoothstep(.0,.56,neighbours);
    // An anisotropic reconstruction kernel elongates along the flow. Isolated
    // drops receive only a very short exposure and a subpixel coverage floor.
    float pixelSize=2.*max(.01,-eye.z)/(pixels.y*projectionMatrix[1][1]);
    float physical=centre.w*mix(1.05,1.56,density);
    float radius=max(physical,pixelSize*.80);
    float exposure=previous.w==5. ? .0038 : mix(.001,.00185,density);
    float stretch=1.+min(5.,projected*exposure/radius);
    vec2 across=vec2(-axis.y,axis.x);
    vec2 offset=(axis*position.x*stretch+across*position.y)*radius;
    uvDrop=position.xy;
    shape=vec4(radius,physical/radius,stretch,density);
    motion=vec3(axis,eye.z);
    eye.xy+=offset;
    gl_Position=projectionMatrix*eye;
    if(previous.w==6.)gl_Position=vec4(2.,2.,0.,1.);
  }
`;

const particleFragment=`
  varying vec2 uvDrop;
  varying vec4 shape;
  varying vec3 motion;
  uniform mat4 projectionMatrix;
  void main(){
    float rr=dot(uvDrop,uvDrop);
    if(rr>=1.)discard;
    float z=sqrt(1.-rr);
    float coverage=min(1.,shape.y*shape.y*1.6);
    #ifdef THICKNESS
      // Integrate an ellipsoid chord, normalised for the filter footprint
      // and its projected stretch. Optical depth is in units of 16 cm.
      float mass=coverage/(shape.z*pow(mix(1.05,1.56,shape.w),3.));
      gl_FragColor=vec4(2.*shape.x*z*mass/.16,coverage*z*z*z*.58,shape.w*coverage*z*.36,0.);
    #else
      vec2 n=motion.xy*(uvDrop.x/shape.z)+vec2(-motion.y,motion.x)*uvDrop.y;
      vec3 normal=normalize(vec3(n,z));
      float eyeZ=motion.z+shape.x*z;
      float clipZ=eyeZ*projectionMatrix[2][2]+projectionMatrix[3][2];
      gl_FragDepth=.5-.5*clipZ/eyeZ;
      gl_FragColor=vec4(normal.xy*.5+.5,shape.x*40.,coverage);
    #endif
  }
`;

const solarVertex=attributes+`
  uniform vec2 shadowOrigin;
  varying vec2 offset;
  varying float weight;
  void main(){
    vec3 p=interpolate();
    vec2 xz=p.xz-p.y*light.xz/light.y-shadowOrigin;
    float blur=.005+max(0.,p.y)*.005;
    float r=centre.w;
    float support=r*2.7+blur*1.7;
    vec2 uv=xz/vec2(12.,8.)+.5;
    offset=position.xy;
    weight=r*r/(support*support);
    gl_Position=vec4((uv+position.xy*support/vec2(12.,8.))*2.-1.,0.,1.);
    if(previous.w==6.||any(greaterThan(abs(xz),vec2(5.92,3.92))))gl_Position=vec4(2.,2.,0.,1.);
  }`;

const solarFragment=`
  varying vec2 offset;
  varying float weight;
  void main(){
    float r2=dot(offset,offset);
    if(r2>1.)discard;
    // Refraction diverts direct light from the core to a wider penumbra.
    float focus=exp(-19.*abs(r2-.52))*(1.-r2);
    gl_FragColor=vec4(1.24*exp(-5.*r2),2.84*focus,0.,0.)*weight;
  }`;

// Project the emitter onto the same irradiance map as its water. Widen
// the penumbra with distance to the receiver using the solar half angle.
const tapVertex=`
  uniform vec3 light,axis;
  uniform vec4 tap;
  uniform vec2 shadowOrigin;
  varying vec2 uvMetric;
  varying vec2 segment;
  void main(){
    vec2 shift=light.xz/light.y;
    vec2 origin=tap.xz-tap.y*shift-shadowOrigin;
    segment=13.29*(axis.xz-axis.y*shift);
    uvMetric=segment*.5+position.xy*(abs(segment)*.5+.2);
    gl_Position=vec4((origin+uvMetric)*2./vec2(12.,8.),0.,1.);
    if(tap.w==0.)gl_Position=vec4(2.,2.,0.,1.);
  }`;
const tapFragment=`
  uniform vec4 tap;
  uniform vec3 axis;
  varying vec2 uvMetric,segment;
  void main(){
    float t=clamp(dot(uvMetric,segment)/max(.0001,dot(segment,segment)),0.,1.);
    float r=t<.022 ? .058 : .037;
    float w=.004+.00465*(tap.y+t*axis.y*13.29);
    float d=length(uvMetric-t*segment);
    float shade=(1.-smoothstep(r-w,r+w,d))*min(1.,r/w);
    gl_FragColor=vec4(shade,0.,0.,0.);
  }`;

const composite=`
  varying vec2 screenUV;
  uniform sampler2D background,front,depthMap,volume,skyMap,canopy;
  uniform vec2 pixels;
  uniform vec3 light;
  uniform bool oversample;
  uniform mat4 projectionMatrix;
  vec3 sceneAt(vec2 st){
    return sRGBTransferEOTF(textureLod(background,clamp(st,vec2(.001),vec2(.999)),0.)).rgb;
  }
  float viewDistance(float d){
    return projectionMatrix[3][2]/(d*2.-1.+projectionMatrix[2][2]);
  }
  vec2 project(vec3 v){
    return .5-.5*v.xy*vec2(projectionMatrix[0][0],projectionMatrix[1][1])/min(-.01,v.z);
  }
  // Estimate the tangent plane from neighbours near the front surface.
  // Distance rejection protects gaps and occluding contours. The slope of
  // integrated thickness contributes curvature where the silhouette turns.
  vec3 surface(vec2 st,vec3 sphere,float distance,float pixel,float r,vec3 integral){
    float occupancy=smoothstep(.04,.40,integral.b);
    if(occupancy<=0.)return sphere;
    float stride=clamp(.52*r/pixel,1.,4.);
    vec2 slope=vec2(0.),moments=vec2(.001),edge=vec2(0.);
    float weights=.001;
    for(int y=-2;y<=2;y++){
      for(int x=-2;x<=2;x++){
        vec2 o=vec2(float(x),float(y));
        vec2 coord=st+o*stride/pixels;
        float z=viewDistance(textureLod(depthMap,coord,0.).r);
        float dz=(z-distance)/max(.0001,r);
        float w=exp(-.30*dot(o,o));
        float a=w*exp(-.37*dz*dz);
        slope+=o*dz*a;
        moments+=o*o*a;
        edge-=o*textureLod(volume,coord,0.).g*w;
        weights+=w;
      }
    }
    vec2 gradient=slope/moments*(r/(pixel*stride))+edge/weights*2.8;
    vec3 normal=normalize(vec3(gradient,1.));
    return normalize(mix(sphere,normal,occupancy*.90));
  }
  vec3 environment(vec3 ray,vec3 p){
    vec2 q=.5+.485*ray.xz/(.78+max(ray.y,0.)*.29)+p.xz*.014;
    vec3 sky=textureLod(skyMap,clamp(q,vec2(.001),vec2(.999)),2.8).rgb;
    float leaves=textureLod(canopy,(p.xz+ray.xz*1.5)/vec2(14.,10.)+.5,1.6).r;
    vec3 land=mix(vec3(.051,.28,.315),vec3(.29,.173,.077),smoothstep(.18,.67,length(p.xz/vec2(8.,5.))));
    vec3 horizon=mix(land,vec3(.019,.046,.048),smoothstep(-.4,.03,ray.y));
    return mix(horizon,sky*mix(.68,2.4,leaves),smoothstep(-.04,.24,ray.y));
  }
  vec4 trace(vec2 st,inout float nearest){
    vec4 particle=textureLod(front,st,0.);
    if(particle.a==0.)return vec4(0.);
    float d=textureLod(depthMap,st,0.).r;
    nearest=min(nearest,d);
    float dist=viewDistance(d);
    vec3 p=vec3((st*2.-1.)/vec2(projectionMatrix[0][0],projectionMatrix[1][1]),-1.)*dist;
    vec3 incident=normalize(p);
    vec3 world=cameraPosition+p*mat3(viewMatrix);
    float pixel=dist*2./(pixels.y*projectionMatrix[1][1]);
    float r=particle.b/40.;
    vec2 xy=particle.rg*2.-1.;
    vec3 ball=normalize(vec3(xy,sqrt(max(.001,1.-dot(xy,xy)))));
    vec3 integral=textureLod(volume,st,0.).rgb;
    vec3 n=surface(st,ball,dist,pixel,r,integral);
    n=normalize(n-incident*max(.0,dot(n,incident)+.03));
    float ndv=clamp(dot(n,-incident),0.,1.);
    float thickness=integral.r*.16;
    vec3 reflected=reflect(incident,n)*mat3(viewMatrix);
    vec3 transmitted=refract(incident,n,1./1.333);
    // Second interface of a curved water layer. A small isolated droplet
    // acts as a spherical lens; connected water is less strongly curved.
    vec3 exitNormal=normalize(n-2.*dot(n,transmitted)*transmitted);
    exitNormal=normalize(mix(exitNormal,transmitted,.41*smoothstep(.009,.051,thickness)));
    vec3 outgoing=refract(transmitted,-exitNormal,1.333);
    vec3 outgoingWorld=outgoing*mat3(viewMatrix);
    float path=clamp((world.y-.05)/max(.13,-outgoingWorld.y),.04,3.8);
    vec2 q=project(p+transmitted*thickness+outgoing*path);
    float onScreen=1.-smoothstep(.42,.497,max(abs(q.x-.5),abs(q.y-.5)));
    vec3 through=mix(environment(outgoingWorld,world),sceneAt(q),onScreen*smoothstep(.0,.23,-outgoing.z));
    float fresnel=.02037+.97963*pow(1.-ndv,5.);
    fresnel=1.-(1.-fresnel)*(1.-fresnel);
    if(dot(outgoing,outgoing)<.01)fresnel=1.;
    vec3 sky=environment(reflected,world);
    vec3 color=mix(through*exp(-vec3(.6,.21,.08)*thickness),sky,fresnel);
    // Sun glitter depends on the reflected and refracted directions,
    // the actual light occluders and the angular footprint of this drop.
    float sun=textureLod(canopy,(world.xz-(world.y-.2)*light.xz/light.y)/vec2(14.,10.)+.5,1.4).r;
    float radiusPixels=r/pixel;
    float exponent=clamp(35.*radiusPixels*radiusPixels,42.,4600.);
    float glint=pow(max(0.,dot(reflected,light)),exponent);
    float focus=pow(max(0.,dot(outgoingWorld,light)),.28*exponent);
    float sparkle=pow(max(0.,dot(reflected,light)),26.);
    color+=sun*vec3(1.,.98,.93)*(.43*sparkle+glint*min(10.,.026*exponent)+2.1*focus);
    float mist=(1.-smoothstep(.35,2.7,radiusPixels))*(1.-smoothstep(.016,.052,thickness));
    color+=sun*mist*vec3(.19,.205,.211)*(.4+.6*ndv);
    vec3 hot=max(color-.80,vec3(0.));
    color=min(color,.80)+.2*(1.-exp(-hot*5.));
    float alpha=max(particle.a,smoothstep(.03,.33,integral.g));
    return vec4(color*alpha,alpha);
  }
  void main(){
    // Supersample the thin refracting layer without rendering the pool
    // or its caustics four times. Average radiance before sRGB conversion.
    float nearest=1.;
    vec4 layer;
    if(oversample){
      vec2 h=.25/pixels;
      layer=trace(screenUV-h,nearest);
      layer+=trace(screenUV+h,nearest);
      layer+=trace(screenUV+vec2(h.x,-h.y),nearest);
      layer+=trace(screenUV+vec2(-h.x,h.y),nearest);
      layer*=.25;
    }else{
      layer=trace(screenUV,nearest);
    }
    if(layer.a<=.001)discard;
    gl_FragDepth=nearest;
    gl_FragColor=vec4(layer.rgb/layer.a,layer.a);
    #include <colorspace_fragment>
  }`;

function batch(geometry,material){
  const scene=new T.Scene(),mesh=new T.Mesh(geometry,material);
  mesh.frustumCulled=false;
  scene.add(mesh);
  return scene;
}

export function liquid(renderer,system,u){
  const {parcels,stride,jet}=system;
  if(stride!==16)throw new Error("Не совпадают размеры частиц Blood и WebGL");
  const buffer=new T.InstancedInterleavedBuffer(parcels,stride).setUsage(T.DynamicDrawUsage);
  const quad=new T.PlaneGeometry(2,2);
  const geometry=new T.InstancedBufferGeometry();
  geometry.index=quad.index;
  geometry.setAttribute("position",quad.attributes.position);
  for(const [name,n,start] of [["centre",4,0],["previous",4,4],["velocity",4,8],["neighbours",1,13]]){
    geometry.setAttribute(name,new T.InterleavedBufferAttribute(buffer,n,start));
  }
  const pixels=new T.Vector2(),fraction={value:0};
  const front=new T.WebGLRenderTarget(1,1,{
    magFilter:T.NearestFilter,minFilter:T.NearestFilter,depthTexture:new T.DepthTexture(1,1,T.UnsignedIntType)
  });
  const volume=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
  const sun=new T.WebGLRenderTarget(1536,1024,{depthBuffer:false});
  u.sunField={value:sun.texture};
  const shadowOrigin=u.shadowOrigin={value:new T.Vector2()};
  const mirrorOrigin=u.mirrorOrigin={value:new T.Vector2()};
  const uniforms={fraction,pixels:{value:pixels},light:u.light,shadowOrigin,mirrorOrigin};
  const sum={
    transparent:true,depthTest:false,depthWrite:false,blending:T.CustomBlending,
    blendSrc:T.OneFactor,blendDst:T.OneFactor,blendEquation:T.AddEquation
  };
  const shader={uniforms,vertexShader:particleVertex,fragmentShader:particleFragment};
  const shell=batch(geometry,new T.ShaderMaterial(shader));
  const thickness=batch(geometry,new T.ShaderMaterial({...shader,...sum,defines:{THICKNESS:1}}));
  const projected=batch(geometry,new T.ShaderMaterial({uniforms,...sum,vertexShader:solarVertex,fragmentShader:solarFragment}));
  const tap={value:new T.Vector4()},axis={value:new T.Vector3()};
  const shadow=new T.Mesh(quad,new T.ShaderMaterial({
    uniforms:{...uniforms,tap,axis},...sum,vertexShader:tapVertex,fragmentShader:tapFragment
  }));
  shadow.frustumCulled=false;
  projected.add(shadow);
  const mirror=makeReflection(geometry,uniforms,u);
  const background={value:null},oversample={value:false};
  const overlay=batch(quad,new T.ShaderMaterial({
    uniforms:{...uniforms,background,oversample,canopy:u.canopy,skyMap:u.skyMap,front:{value:front.texture},
      depthMap:{value:front.depthTexture},volume:{value:volume.texture}},
    vertexShader:`varying vec2 screenUV;void main(){screenUV=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:composite,transparent:true,depthWrite:false
  }));
  let clear=true;
  function prepare(camera,alpha,outlet,heading){
    if(!jet.active&&!clear)return;
    const auto=renderer.autoClear;
    renderer.autoClear=true;
    renderer.setClearColor(0,0);
    geometry.instanceCount=jet.active;
    fraction.value=alpha;
    shadow.visible=outlet.visible;
    tap.value.set(outlet.position.x,outlet.position.y,outlet.position.z,jet.aperture);
    axis.value.copy(heading);
    if(jet.active){
      // Centre both atlases on the water in flight, not the mouse. Even at
      // maximum zoom a pour on the outer boards receives the same light.
      // Snap to texels to keep the optical pattern still between uploads.
      let x=0,z=0;
      const step=Math.max(1,Math.floor(jet.active/192));
      const size=Math.ceil(jet.active/step);
      for(let i=0;i<jet.active;i+=step){x+=parcels[i*stride];z+=parcels[i*stride+2];}
      x/=size;z/=size;
      shadowOrigin.value.set(Math.round(x*128)/128,Math.round(z*128)/128);
      mirrorOrigin.value.set(Math.round(x*864/14)*14/864,Math.round(z*576/10)*10/576);
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0,jet.active*stride);
      buffer.needsUpdate=true;
    }
    renderer.setRenderTarget(sun);
    if(jet.active)renderer.render(projected,camera);else renderer.clear();
    mirror(renderer,camera,jet.active);
    clear=jet.active>0;
    if(jet.active){
      renderer.getDrawingBufferSize(pixels);
      const old=background.value;
      if(!old||old.image.width!==pixels.x||old.image.height!==pixels.y){
        old?.dispose();
        background.value=new T.FramebufferTexture(pixels.x,pixels.y);
        background.value.magFilter=background.value.minFilter=T.LinearFilter;
        oversample.value=pixels.x*pixels.y<=2150000&&
          2*Math.max(pixels.x,pixels.y)<=renderer.capabilities.maxTextureSize;
        const k=oversample.value?2:1;
        front.setSize(pixels.x*k,pixels.y*k);
        volume.setSize(pixels.x*k,pixels.y*k);
      }
      renderer.setRenderTarget(front);renderer.render(shell,camera);
      renderer.setRenderTarget(volume);renderer.render(thickness,camera);
    }
    renderer.setRenderTarget(null);
    renderer.autoClear=auto;
  }
  function finish(camera){
    if(!jet.active)return;
    renderer.copyFramebufferToTexture(background.value);
    const auto=renderer.autoClear;
    renderer.autoClear=false;
    renderer.render(overlay,camera);
    renderer.autoClear=auto;
  }
  return {prepare,finish};
}
