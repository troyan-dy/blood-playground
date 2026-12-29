import * as T from "three";
import {alloc,record,rng,clamp} from "./common.js";
import {HZ} from "./pool-clock.js";

// Blood owns parcel flight, contact, displacement, and film depth. This
// module interpolates those positions and builds the visible water column.
export function reserveStream(e){
  const trailSize=e.pool_trail_size(),cells=e.pool_deck_cells(),width=e.pool_deck_width();
  const jetPtr=alloc(e,e.pool_jet_size()),trailPtr=alloc(e,trailSize*4),deckPtr=alloc(e,cells*8);
  return {jetPtr,trailPtr,deckPtr,trailSize,cells,width};
}

export function stream(scene,renderer,e,grid,gridSize,bp,uniforms,layout){
  const {jetPtr,trailPtr,deckPtr,trailSize,cells,width}=layout;
  const jet=record(e,jetPtr,Float32Array,__JET_FIELDS__,e.pool_jet_size());
  const trail=new Float32Array(e.memory.buffer,trailPtr,trailSize);
  const previous=new Float32Array(trailSize);
  const deck=new Float32Array(e.memory.buffer,deckPtr,cells*2);
  const film=new T.DataTexture(deck.subarray(0,cells),width,cells/width,T.RedFormat,T.FloatType);
  if(renderer.extensions.has("OES_texture_float_linear"))film.minFilter=film.magFilter=T.LinearFilter;
  uniforms.film={value:film};
  uniforms.spray={value:new T.Vector4()}; // impact x, z, intensity and time
  const tube=column(trailSize/5,uniforms.skyMap);
  const nozzle=spout();
  const mist=splashes();
  const cursor=new T.Mesh(new T.RingGeometry(.172,.192,42),
    new T.MeshBasicMaterial({color:0xe6ffff,transparent:true,opacity:.93,depthWrite:false,side:T.DoubleSide}));
  cursor.rotation.x=-Math.PI*.5;cursor.visible=false;
  scene.add(tube.mesh,nozzle,mist.mesh,cursor);

  let aimed=null,flowing=false,wet=false,clock=0,burst=0,impact=0;
  let waterLevel=0;
  function reset(){
    new Float32Array(e.memory.buffer,jetPtr,e.pool_jet_size()/4).fill(0);
    trail.fill(0);previous.fill(0);deck.fill(0);
    wet=false;film.needsUpdate=true;
    burst=0;clock=0;impact=0;waterLevel=0;
    flowing=false;aimed=null;mist.clear();
  }
  function aim(point){aimed=point;}
  function begin(point){
    aimed=point;flowing=true;
    // A quick tap still produces a short, visible slug of water.
    burst=14;
  }
  function end(){flowing=false;}
  function hide(){flowing=false;if(burst===0)aimed=null;}
  function step(litres){
    clock++;
    const emitting=aimed&&(flowing||burst>0);
    if(burst>0)burst--;
    if(emitting||jet.active||jet.impact){
      previous.set(trail);
      const old=jet.deck_l;
      e.pool_pour(grid,gridSize,bp,jetPtr,trailPtr,trailSize,deckPtr,cells*2,
        aimed?.x||0,aimed?.z||0,emitting?litres:0);
      if(jet.deck_l!==old)wet=true;
    }else if(previous[3]||previous[trailSize-2])previous.fill(0);
    if(wet&&clock%6===0){
      wet=e.pool_runoff(deckPtr,cells*2)>0;
      film.needsUpdate=true;
    }
    const strength=clamp(jet.impact/20,0,1.7);
    impact+=(strength-impact)*.16;
    waterLevel=Math.min(.11,jet.basin_l/40000);
    mist.step(jet,strength);
  }
  function draw(blend,enabled,litres){
    const time=(clock+blend)/HZ;
    uniforms.spray.value.set(jet.hit_x,jet.hit_z,impact,time);
    tube.update(trail,previous,blend,time);
    nozzle.visible=trail[3]>0;
    if(nozzle.visible){
      const f=previous[3]?blend:1;
      nozzle.position.set(T.MathUtils.lerp(previous[0],trail[0],f),trail[1],T.MathUtils.lerp(previous[2],trail[2],f));
      nozzle.scale.x=nozzle.scale.z=.74+litres*.011;
    }
    cursor.visible=Boolean(enabled&&aimed&&!flowing&&!burst);
    if(cursor.visible){
      const {x,z,inside}=aimed;
      const curb=Math.abs(x)<4.38&&Math.abs(z)<2.88;
      cursor.position.set(x,inside?waterLevel+.043:curb ? .229:.163,z);
    }
    mist.draw(blend);
  }
  return {jet,reset,step,draw,aim,begin,end,hide};
}

// The tip follows the initial velocity of the jet, with a chrome ferrule
// and a thin high-visibility band to distinguish it from the aiming ring.
function spout(){
  const group=new T.Group();
  const chrome=new T.ShaderMaterial({
    vertexShader:`varying vec3 n; varying vec3 v;
      void main(){vec4 eye=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;v=eye.xyz;gl_Position=projectionMatrix*eye;}`,
    fragmentShader:`varying vec3 n; varying vec3 v;
      void main(){
        vec3 r=reflect(normalize(v),normalize(n));
        float a=.5+.5*sin(r.x*7.+r.y*2.);
        vec3 color=mix(vec3(.025,.056,.091),vec3(.69,.85,.96),a*a);
        color+=.93*pow(max(0.,r.z),16.);
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`
  });
  const graphite=new T.ShaderMaterial({
    vertexShader:`varying vec3 n; varying float h;
      void main(){n=normalMatrix*normal;h=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 n; varying float h;
      void main(){
        float light=max(0.,dot(normalize(n),normalize(vec3(-1.,1.,.28))));
        float rib=1.-.11*abs(sin(h*95.));
        vec3 c=mix(vec3(.006,.011,.016),vec3(.11,.145,.165),pow(light,1.25))*rib;
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`
  });
  const aqua=new T.MeshBasicMaterial({color:0x55ead8});
  function cylinder(top,bottom,height,y,material){
    const part=new T.Mesh(new T.CylinderGeometry(top,bottom,height,28),material);
    part.position.y=y;group.add(part);
  }
  cylinder(.085,.075,.146,.069,chrome);
  cylinder(.089,.089,.056,.158,graphite);
  cylinder(.092,.092,.032,.19,aqua);
  cylinder(.081,.091,.145,.27,chrome);
  cylinder(.06,.08,.08,.374,graphite);
  cylinder(.042,.049,12,6.41,graphite);
  group.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),new T.Vector3(-1.62,6.7,-2.88).normalize());
  group.visible=false;
  return group;
}

function column(count,skyMap){
  const sides=14;
  const geometry=new T.BufferGeometry();
  const vertices=new Float32Array(count*sides*3),uv=new Float32Array(count*sides*2);
  const indices=new Uint16Array((count-1)*sides*6);
  geometry.setAttribute("position",new T.BufferAttribute(vertices,3).setUsage(T.DynamicDrawUsage));
  geometry.setAttribute("uv",new T.BufferAttribute(uv,2));
  geometry.setIndex(new T.BufferAttribute(indices,1).setUsage(T.DynamicDrawUsage));
  const material=new T.ShaderMaterial({
    uniforms:{secs:{value:0},skyMap,behind:{value:null},resolution:{value:new T.Vector2()}},
    side:T.DoubleSide,transparent:true,depthWrite:false,
    vertexShader:`
      varying vec3 n;varying vec3 v;varying vec2 st;
      void main(){
        vec4 eye=modelViewMatrix*vec4(position,1.);
        n=normalMatrix*normal;v=eye.xyz;st=uv;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying vec3 n;varying vec3 v;varying vec2 st;uniform float secs;
      uniform sampler2D skyMap,behind;
      uniform vec2 resolution;
      void main(){
        vec3 normal=normalize(n),eye=normalize(-v);
        if(dot(normal,eye)<0.)normal=-normal;
        float glancing=pow(1.-clamp(dot(eye,normal),0.,1.),3.);
        float ribbon=sin(st.y*64.-secs*122.+sin(st.y*39.-secs*65.));
        vec3 transmitted=refract(-eye,normal,.7502);
        vec2 uv=gl_FragCoord.xy/resolution;
        vec2 offset=(transmitted.xy+eye.xy)*(.085+.013*ribbon);
        vec3 backdrop=pow(texture2D(behind,uv+offset).rgb,vec3(2.2));
        vec3 ray=reflect(-eye,normal)*mat3(viewMatrix);
        vec3 sky=texture2D(skyMap,clamp(.5+.48*ray.xz,vec2(.01),vec2(.99)),1.).rgb;
        float highlights=pow(abs(sin(ray.x*7.+ray.z*2.+ribbon*.42)),14.);
        vec3 c=mix(backdrop*vec3(.61,.85,.96),sky*1.78,.24+.63*glancing);
        c+=vec3(.93,.985,1.)*(highlights*(.66+.21*ribbon)+.28*glancing);
        gl_FragColor=vec4(c,.79+.2*glancing);
        #include <colorspace_fragment>
      }`
  });
  material.forceSinglePass=true;
  const mesh=new T.Mesh(geometry,material);
  mesh.frustumCulled=false;mesh.visible=false;mesh.renderOrder=4;
  // Copy the opaque scene only while pouring. The jet refracts the actual
  // boards, water or ball behind each fragment, including in the close view.
  mesh.onBeforeRender=renderer=>{
    const {resolution,behind}=material.uniforms;
    const size=renderer.getDrawingBufferSize(resolution.value);
    const old=behind.value;
    if(!old||old.image.width!==size.x||old.image.height!==size.y){
      old?.dispose();
      behind.value=new T.FramebufferTexture(size.x,size.y);
      behind.value.magFilter=behind.value.minFilter=T.LinearFilter;
    }
    renderer.copyFramebufferToTexture(behind.value);
  };
  function jetIsFalling(trail){
    for(let i=3;i<trail.length;i+=5)if(trail[i]>0)return true;
    return false;
  }
  function update(trail,previous,blend,time){
    if(!trail[3]&&!jetIsFalling(trail)){mesh.visible=false;return;}
    let out=0,last=null;
    for(let i=0;i<count;i++){
      const k=i*5,q=trail[k+3];
      if(!q){last=null;continue;}
      const mix=previous[k+3]?blend:1;
      const x=T.MathUtils.lerp(previous[k],trail[k],mix);
      const y=T.MathUtils.lerp(previous[k+1],trail[k+1],mix);
      const z=T.MathUtils.lerp(previous[k+2],trail[k+2],mix);
      const t=i/count;
      const wave=56*t-156*time;
      const radius=Math.sqrt(q/(1000*Math.PI*(6.7+2.9*t)))*1.46;
      for(let j=0;j<sides;j++){
        const a=2*Math.PI*j/sides;
        const rad=radius*(1+.072*Math.sin(wave+2*a)+.048*Math.cos(3*a+wave*.57));
        const idx=i*sides+j;
        vertices[3*idx]=x+Math.cos(a)*rad;
        vertices[3*idx+1]=y;
        vertices[3*idx+2]=z+Math.sin(a)*rad;
        uv[2*idx+1]=t;
      }
      if(last&&(x-last.x)**2+(z-last.z)**2<.24){
        for(let j=0;j<sides;j++){
          const a=(i-1)*sides+j,b=(i-1)*sides+(j+1)%sides;
          indices[out++]=a;indices[out++]=b;indices[out++]=a+sides;
          indices[out++]=b;indices[out++]=b+sides;indices[out++]=a+sides;
        }
      }
      last={x,z};
    }
    mesh.visible=out>0;
    if(!out)return;
    indices.fill(0,out);
    geometry.setDrawRange(0,out);geometry.index.needsUpdate=true;
    geometry.attributes.position.needsUpdate=geometry.attributes.uv.needsUpdate=true;
    geometry.computeVertexNormals();
    material.uniforms.secs.value=time;
  }
  return {mesh,update};
}

function splashes(){
  const max=620,rand=rng(9431);
  const position=new Float32Array(max*3),velocity=new Float32Array(max*3);
  const state=new Float32Array(max*3);
  const geo=new T.BufferGeometry();
  for(const [name,data] of [["position",position],["velocity",velocity],["life",state]]){
    geo.setAttribute(name,new T.BufferAttribute(data,3).setUsage(T.DynamicDrawUsage));
  }
  const material=new T.ShaderMaterial({
    uniforms:{secs:{value:0}},transparent:true,depthWrite:false,
    vertexShader:`
      attribute vec3 velocity;attribute vec3 life;uniform float secs;
      varying float strength;
      void main(){
        float t=secs-life.x;
        vec3 p=position+velocity*t-vec3(0.,4.905*t*t,0.);
        vec4 mv=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(life.z/max(.1,-mv.z),1.1,7.);
        strength=life.y>0.&&t>=0.?1.-smoothstep(life.y*.6,life.y,t):0.;
      }`,
    fragmentShader:`
      varying float strength;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;float d=dot(p,p);
        float sparkle=1.-smoothstep(.02,.72,length(p+vec2(.31)));
        vec3 color=mix(vec3(.12,.28,.36),vec3(.97,.995,1.),sparkle+d*.53);
        gl_FragColor=vec4(color,strength*(.44+.56*sparkle)*(1.-smoothstep(.52,1.,d)));
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.Points(geo,material);
  mesh.frustumCulled=false;mesh.visible=false;mesh.renderOrder=5;
  let time=0,last=-2,head=0,count=0;
  function step(jet,strength){
    time+=1/HZ;
    if(strength===0)return;
    last=time;count+=strength*5.4;
    while(count>=1){
      count--;
      const i=3*(head++%max);
      const angle=rand()*6.283,dx=Math.cos(angle),dz=Math.sin(angle);
      const radial=.23+rand()*1.55,up=.35+rand()**1.5*2.15;
      position[i]=jet.hit_x+dx*.034;position[i+1]=jet.hit_y+.024;position[i+2]=jet.hit_z+dz*.034;
      velocity[i]=dx*radial+.17;velocity[i+1]=up;velocity[i+2]=dz*radial+.24;
      state[i]=time;state[i+1]=up*2/9.81;state[i+2]=12+rand()**3*29;
    }
    for(const a of Object.values(geo.attributes))a.needsUpdate=true;
  }
  function draw(blend){
    mesh.visible=time-last<.64;
    material.uniforms.secs.value=time+(blend-1)/HZ;
  }
  return {mesh,step,draw,clear(){state.fill(0);count=head=0;last=-2;mesh.visible=false;}};
}
