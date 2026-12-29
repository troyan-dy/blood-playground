import * as T from "three";

// The displacement map interpolates two consecutive Blood grids in metres.
// Derivatives use the same physical cell spacing in both directions.
const waves=`
  uniform sampler2D field;
  uniform float depth;
  uniform float elapsed;
  uniform float breeze;
  uniform vec3 light;
  const vec2 size=vec2(8.,5.);
  const vec2 pixel=1./vec2(192.,120.);
  vec2 coords(vec2 p){return p/size+.5;}
  float heightAt(vec2 uv){return clamp(texture2D(field,uv).r,-.32,.196);}
  // Fine wind waves influence the reflected and refracted rays together.
  // Time follows the same clock as the solver, including pause and slow motion.
  vec2 windSlope(vec2 p) {
    float t=elapsed;
    vec2 g=p+vec2(.073*sin(2.6*p.y+.52*t)+.042*sin(5.1*p.y-1.1*t),.063*cos(2.3*p.x-.36*t)+.027*sin(6.7*p.x+.47*t));
    vec4 a=cos(g.x*vec4(5.1,-3.3,12.3,10.7)+g.y*vec4(1.9,8.4,4.2,-11.6)-t*vec4(1.2,1.52,1.96,2.1));
    vec4 b=cos(g.x*vec4(21.3,-13.1,18.1,2.2)+g.y*vec4(-7.3,17.7,18.9,13.2)-t*vec4(2.38,2.60,2.97,1.98));
    vec4 c=cos(g.x*vec4(31.3,-7.2,42.7,27.5)+g.y*vec4(12.2,35.6,-13.5,-30.8)-t*vec4(3.12,3.39,3.75,3.52));
    vec2 gradient=vec2(
      dot(a,vec4(.023,-.010,.018,.012))+dot(b,vec4(.012,-.008,.009,.002))+dot(c,vec4(.007,-.001,.005,.004)),
      dot(a,vec4(.009,.021,.006,-.013))+dot(b,vec4(-.004,.012,.009,.014))+dot(c,vec4(.003,.007,-.002,-.005)));
    return gradient*min(1.64,1.96*sqrt(breeze));
  }
  vec3 surfaceNormal(vec2 uv){
    // A wider central difference softens sub-cell changes in refracted light.
    vec2 span=pixel*1.55;
    float dx=heightAt(uv+vec2(span.x,0.))-heightAt(uv-vec2(span.x,0.));
    float dz=heightAt(uv+vec2(0.,span.y))-heightAt(uv-vec2(0.,span.y));
    vec2 slope=vec2(dx,dz)*(24./3.10)+windSlope((uv-.5)*size);
    return normalize(vec3(-slope.x,1.,-slope.y));
  }
`;

// Trace sunlight through the displaced surface onto the floor. Caustic
// brightness is proportional to the change of projected triangle area.
// Additive blending sums energy where multiple rays converge.
export function lightPass(uniforms){
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,3);
  const target=new T.WebGLRenderTarget(1024,640,{depthBuffer:false});
  const material=new T.ShaderMaterial({
    uniforms,depthTest:false,depthWrite:false,transparent:true,side:T.DoubleSide,
    blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor,blendEquation:T.AddEquation,
    vertexShader:waves+`
      varying vec2 incoming;
      varying vec2 outgoing;
      void main(){
        incoming=uv;
        vec3 n=surfaceNormal(uv);
        vec3 ray=refract(-light,n,.7502);
        outgoing=uv-ray.xz*(depth+heightAt(uv))/(min(-.04,ray.y)*size);
        gl_Position=vec4(outgoing*2.-1.,0.,1.);
      }`,
    fragmentShader:`
      varying vec2 incoming;
      varying vec2 outgoing;
      float area(vec2 uv){
        vec2 a=dFdx(uv),b=dFdy(uv);
        return abs(a.x*b.y-a.y*b.x);
      }
      void main(){
        float gain=area(incoming)/max(area(outgoing),.000000001);
        gl_FragColor=vec4(.185*min(5.,gain));
      }`
  });
  material.forceSinglePass=true;
  const sheet=new T.Mesh(new T.PlaneGeometry(1,1,384,240),material);
  sheet.frustumCulled=false;scene.add(sheet);
  uniforms.caustics={value:target.texture};
  return renderer=>{
    renderer.setRenderTarget(target);renderer.setClearColor(0,0);
    renderer.render(scene,camera);
    renderer.setRenderTarget(null);
  };
}
const shared=`
  uniform vec4 sphere;
  uniform mat3 ballRotation;
  uniform sampler2D canopy;
  uniform sampler2D skyMap;
  uniform sampler2D stone;

  vec3 environment(vec3 ray,vec3 p){
    // Project the hemispherical reflection onto the photographed sky.
    // Nearby palms shift a little across the pool, distant clouds much less.
    vec2 q=.5+.485*ray.xz/(.78+max(ray.y,0.)*.29)+p.xz*.014;
    vec3 sky=texture2D(skyMap,clamp(q,vec2(.001),vec2(.999)),1.28).rgb;
    float horizon=smoothstep(-.28,.08,ray.y);
    return mix(vec3(.028,.147,.175),sky*vec3(1.52,1.62,1.76),horizon);
  }
  float sunMask(vec3 p){
    vec2 uv=(p.xz-(p.y-.2)*light.xz/light.y)/vec2(14.,10.)+.5;
    return texture2D(canopy,uv).r;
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
    float exposure=smoothstep(-.12,.1,p.y);
    float lambert=max(0.,dot(N,light))*sunMask(p);
    vec3 viewSpec=reflect(ray,N);
    float spec=pow(max(0.,dot(viewSpec,light)),240.);
    float rim=pow(1.-clamp(dot(N,-ray),0.,1.),4.);
    vec3 ambient=mix(vec3(.033,.179,.221),vec3(.345,.406,.475),smoothstep(-.9,.56,N.y));
    vec3 radiance=color*(ambient+vec3(1.05,.97,.84)*lambert);
    radiance+=vec3(.81)*spec+environment(viewSpec,p)*(.042+.28*rim);
    return radiance*mix(vec3(.33,.85,.98),vec3(1.),exposure);
  }
`;
export function ballMaterial(uniforms){
  return new T.ShaderMaterial({
    uniforms,vertexShader:`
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
  uniform sampler2D caustics;
  uniform vec4 spray;
  float irradiance(vec2 uv){
    vec2 d=vec2(.0018,.0029);
    float c=texture2D(caustics,uv).r*2.;
    c+=texture2D(caustics,uv+d).r+texture2D(caustics,uv-d).r;
    c+=texture2D(caustics,uv+vec2(d.x,-d.y)).r+texture2D(caustics,uv+vec2(-d.x,d.y)).r;
    return min(2.65,c/(6.*.185));
  }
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
    vec3 marble=texture2D(stone,st/1.53+variation*.12).rgb;
    vec3 glaze=marble*vec3(.736,.868,1.)*(.95+variation*.112);
    glaze*=1.-grout*.155;
    if(!floorTile){
      glaze*=vec3(.79,.88,.94);
      if(hit.y>-.205&&hit.y<-.137)glaze*=vec3(.28,.44,.55);
    }
    float shade=1.;
    if (floorTile){
      vec2 edge=vec2(4.,2.5)-abs(hit.xz);
      shade=.42+.58*smoothstep(.0,.67,min(edge.x,edge.y));
    }else{
      shade=.56+.44*smoothstep(0.,.47,hit.y+depth);
    }
    vec3 fromSun=refract(-light,vec3(0.,1.,0.),.7502);
    vec3 surface=hit-fromSun*(hit.y/fromSun.y);
    vec2 lit=vec2(4.,2.5)-abs(surface.xz+light.xz*.19/light.y);
    float sun=sunMask(surface)*smoothstep(-.075,.075,min(lit.x,lit.y));
    vec3 toBall=sphere.xyz-hit;
    float along=dot(toBall,-fromSun);
    if(sphere.w>0. && along>0.) {
      float d=length(toBall+along*fromSun);
      sun*=.13+.87*smoothstep(sphere.w-.07,sphere.w+.07,d);
    }
    float energy=floorTile?irradiance(coords(hit.xz)):irradiance(fract(st/size+.5));
    float caustic=.276+.53*energy+.58*max(energy-1.42,0.);
    vec3 ambient=vec3(.089,.206,.255)*(.82+.18*shade);
    vec3 solar=sun*vec3(1.14,1.07,.965)*(.06+caustic)*(.29+.71*max(0.,dot(normal,light)));
    float travel=max(0.,-hit.y)/max(.1,-fromSun.y);
    vec3 filtered=exp(-vec3(.461,.156,.078)*travel);
    return glaze*(ambient+solar*filtered)*shade;
  }
  float intersectSphere(vec3 origin,vec3 ray) {
    vec3 rel=origin-sphere.xyz;
    float b=dot(ray,rel);
    float d=b*b-dot(rel,rel)+sphere.w*sphere.w;
    return d<0. ? -1. : -b-sqrt(d);
  }
  vec3 refracted(vec3 origin,vec3 ray){
    vec2 limits=sign(ray.xz)*vec2(4.,2.5);
    vec2 walls=(limits-origin.xz)/ray.xz;
    float floorDist=(-depth-origin.y)/min(-.0001,ray.y);
    if(abs(ray.x)<.00001)walls.x=100.;
    if(abs(ray.z)<.00001)walls.y=100.;
    float t=min(floorDist,min(walls.x,walls.y));
    vec3 normal=vec3(0.,1.,0.);
    if(t==walls.x)normal=vec3(-sign(ray.x),0.,0.);
    if(t==walls.y)normal=vec3(0.,0.,-sign(ray.z));
    vec3 p=origin+t*ray;
    vec3 color=tiles(p,normal);
    float ball=intersectSphere(origin,ray);
    if(sphere.w>0. && ball>=0. && ball<t){
      t=ball;p=origin+t*ray;
      color=rubber(p,ray);
    }
    // Continue the two steel handrails and their steps below the water.
    if(max(origin.x,p.x)>3.71){
      float ladder=t;
      for(int i=0;i<2;i++){
        vec2 delta=origin.xz-vec2(3.78,.44+.78*float(i));
        float a=dot(ray.xz,ray.xz),b=dot(delta,ray.xz);
        float disc=b*b-a*(dot(delta,delta)-.036*.036);
        if(disc>=0.&&a>.0001){
          float l=(-b-sqrt(disc))/a;
          if(l>0. && origin.y+l*ray.y>-.84)ladder=min(ladder,l);
        }
      }
      for(int i=0;i<3;i++){
        float l=(-.15-.295*float(i)-origin.y)/ray.y;
        vec2 stepPoint=origin.xz+ray.xz*l;
        if(l>0. && abs(stepPoint.x-3.78)<.069 && abs(stepPoint.y-.83)<.39)ladder=min(ladder,l);
      }
      if(ladder<t){
        t=ladder;
        vec3 rail=origin+t*ray;
        float metal=.5+.5*cos(31.*rail.x+12.*rail.z+5.*rail.y);
        float highlight=pow(metal,7.);
        color=vec3(.035,.128,.145)+vec3(.19,.26,.28)*metal+.32*highlight;
        color*=.44+.56*min(1.6,irradiance(coords(rail.xz)));
      }
    }
    vec3 absorption=exp(-vec3(.575,.218,.14)*t);
    vec3 scatter=vec3(.013,.161,.206);
    return mix(scatter,color,absorption);
  }
`;

export function waterMaterial(uniforms){
  return new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,
    vertexShader:waves+`
      varying vec3 p;
      void main(){
        vec2 coord=vec2(uv.x,1.-uv.y);
        vec2 xz=(coord-.5)*size;
        p=vec3(xz.x,heightAt(coord),xz.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:waves+shared+ceramic+`
      varying vec3 p;
      void main(){
        vec2 uv=coords(p.xz);
        vec3 n=surfaceNormal(uv);
        vec3 eye=normalize(cameraPosition-p);
        vec3 ray=refract(-eye,n,.7502);
        vec3 bounce=reflect(-eye,n);
        vec3 color=refracted(p,ray);
        float cosEye=clamp(dot(n,eye),0.,1.);
        float fresnel=.0204+.9796*pow(1.-cosEye,5.);
        float sun=max(0.,dot(bounce,light));
        vec3 sky=environment(bounce,p);
        float ball=intersectSphere(p,bounce);
        if(ball>0.&&sphere.w>0.)sky=rubber(p+bounce*ball,bounce);
        color=mix(color,sky*3.1,fresnel);
        if(sphere.w>0.){
          float gap=abs(length(p-sphere.xyz)-sphere.w);
          float line=1.-smoothstep(.0,.015,gap);
          color*=.67+.33*smoothstep(.0,.107,gap);
          color+=vec3(.09,.17,.17)*line;
        }
        color+=sunMask(p)*vec3(1.,.978,.92)*(.046*pow(sun,63.)+.157*pow(sun,720.)+1.32*pow(sun,8400.));
        vec2 offset=p.xz-spray.xy;
        float radius=length(offset);
        float noise=hash(floor(offset*246.+vec2(spray.w*31.,0.)));
        float froth=.62+.29*cos(radius*82.-spray.w*25.+sin(48.*offset.x)+cos(37.*offset.y));
        float foam=(1.-smoothstep(.043,.281,radius))*froth*(.23+1.3*noise);
        color=mix(color,vec3(.88,.985,1.),clamp(spray.z*foam,0.,.85));
        vec2 edge=(.5-abs(uv-.5))*size;
        color+=vec3(.32,.54,.59)*(1.-smoothstep(.0,.016,min(edge.x,edge.y)));
        // Soft highlight rolloff keeps detail in the brightest sun glitter.
        vec3 hot=max(color-.76,vec3(0.));
        color=min(color,.76)+.24*(1.-exp(-hot/.24));
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`
  });
}
