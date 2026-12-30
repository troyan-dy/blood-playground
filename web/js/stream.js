import * as T from "three";
import {liquid} from "./liquid.js";

export function fieldTexture(renderer,values,width){
  const map=new T.DataTexture(values,width,values.length/width,T.RedFormat,T.FloatType);
  if(renderer.extensions.has("OES_texture_float_linear"))map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  return map;
}

// Upload the bounds of active Blood tiles plus the previous bounds, so a
// tile that just dried is cleared too. The source views stay on the CPU.
function deckMaps(renderer,system,u){
  const {film,wetness,boards,tile,tiles}=system;
  const cols=boards/tile;
  const maps=[[film,"film"],[wetness,"wetness"]].map(([values,name])=>{
    const dst=fieldTexture(renderer,values,boards);
    u[name]={value:dst};
    const src=new T.DataTexture(values,boards,values.length/boards,T.RedFormat,T.FloatType);
    return {src,dst};
  });
  let revision=-1;
  const last=new T.Box2(),area=new T.Box2(),changed=new T.Box2();
  return ()=>{
    if(revision===system.revision)return;
    revision=system.revision;
    area.makeEmpty();
    for(let i=0;i<tiles.length;i++){
      if(!tiles[i])continue;
      const x=(i%cols)*tile,y=Math.floor(i/cols)*tile;
      area.min.x=Math.min(area.min.x,x);area.max.x=Math.max(area.max.x,x+tile);
      area.min.y=Math.min(area.min.y,y);area.max.y=Math.max(area.max.y,y+tile);
    }
    changed.copy(area).union(last);
    last.copy(area);
    if(changed.isEmpty())return;
    for(const {src,dst} of maps)renderer.copyTextureToTexture(src,dst,changed,changed.min);
  };
}

// Input and presentation only. The mesh is just the movable metal outlet.
// All water comes from Blood, including that still airborne after release.
export function stream(scene,renderer,system,u){
  const {jet}=system;
  const updateDeck=deckMaps(renderer,system,u);
  const fluid=liquid(renderer,system,u);
  const outlet=spout(u);
  const cursor=new T.Mesh(new T.RingGeometry(.158,.174,48),
    new T.MeshBasicMaterial({color:0xe6ffff,transparent:true,opacity:.93,depthWrite:false,side:T.DoubleSide}));
  cursor.rotation.x=-Math.PI*.5;cursor.visible=false;
  scene.add(outlet,cursor);
  const before=new T.Vector3(),position=new T.Vector3();
  const up=new T.Vector3(0,1,0),heading=new T.Vector3(),lastAxis=new T.Vector3();
  let aimed=null,flowing=false,burst=0;
  function reset(){
    flowing=false;aimed=null;burst=0;
    system.reset();
  }
  function aim(point){aimed=point;}
  function begin(point){
    aimed=point;flowing=true;
    // A quick tap still produces a short, visible slug of water.
    burst=14;
  }
  function end(){flowing=false;}
  function hide(){flowing=false;if(burst===0)aimed=null;}
  function step(litres,depth,damping){
    const emitting=aimed&&(flowing||burst>0);
    if(burst>0)burst--;
    const open=jet.aperture>0;
    before.set(jet.outlet_x,jet.outlet_y,jet.outlet_z);
    lastAxis.set(-jet.axis_x,-jet.axis_y,-jet.axis_z);
    system.step(aimed?.x??0,aimed?.z??0,emitting?litres:0,depth,damping);
    if(!open){
      before.set(jet.outlet_x,jet.outlet_y,jet.outlet_z);
      lastAxis.set(-jet.axis_x,-jet.axis_y,-jet.axis_z);
    }
  }
  function draw(blend,enabled,camera){
    updateDeck();
    outlet.visible=jet.aperture>0;
    if(outlet.visible){
      position.set(jet.outlet_x,jet.outlet_y,jet.outlet_z);
      outlet.position.lerpVectors(before,position,blend);
      heading.set(-jet.axis_x,-jet.axis_y,-jet.axis_z).lerp(lastAxis,1-blend).normalize();
      outlet.quaternion.setFromUnitVectors(up,heading);
    }
    cursor.visible=Boolean(enabled&&aimed&&!flowing&&!burst);
    if(cursor.visible){
      const {x,z,inside}=aimed;
      const curb=Math.abs(x)<4.375&&Math.abs(z)<2.875;
      const level=Math.min(.11,jet.basin_l/40000);
      cursor.position.set(x,inside?level+.043:(curb ? .229 : .163),z);
    }
    fluid.prepare(camera,blend,outlet,heading);
  }
  return {jet,reset,step,draw,finish:fluid.finish,aim,begin,end,hide};
}

// The steel rim and dark bore make the air/water boundary legible. The
// outlet axis matches the initial velocity used by the Blood solver.
function spout(u){
  const group=new T.Group();
  const chrome=new T.ShaderMaterial({
    uniforms:{skyMap:u.skyMap,light:u.light},
    vertexShader:`
      varying vec3 n,p;
      void main(){
        p=(modelMatrix*vec4(position,1.)).xyz;
        n=normalize(normalMatrix*normal)*mat3(viewMatrix);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      uniform sampler2D skyMap;
      uniform vec3 light;
      varying vec3 n,p;
      void main(){
        vec3 r=reflect(normalize(p-cameraPosition),normalize(n));
        vec3 sky=texture2D(skyMap,clamp(.5+.47*r.xz,vec2(.01),vec2(.99)),1.).rgb;
        vec3 metal=mix(vec3(.021,.071,.085),vec3(.69,.76,.73),smoothstep(-.55,-.16,r.y));
        metal=mix(metal,vec3(.009,.022,.035),smoothstep(-.22,.04,r.y));
        metal=mix(metal,sky*1.35+.12,smoothstep(.04,.31,r.y));
        metal+=vec3(1.,.92,.86)*2.*pow(max(0.,dot(r,light)),86.);
        gl_FragColor=vec4(metal,1.);
        #include <colorspace_fragment>
      }`
  });
  const graphite=new T.ShaderMaterial({
    uniforms:{skyMap:u.skyMap,light:u.light,canopy:u.canopy},
    vertexShader:`
      varying vec3 n,p;
      varying vec2 weave;
      void main(){
        p=(modelMatrix*vec4(position,1.)).xyz;
        n=normalize(normalMatrix*normal)*mat3(viewMatrix);
        weave=vec2(uv.x*31.,position.y*72.);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      uniform sampler2D skyMap,canopy;
      uniform vec3 light;
      varying vec3 n,p;
      varying vec2 weave;
      void main(){
        vec3 N=normalize(n),eye=normalize(cameraPosition-p);
        vec3 r=reflect(-eye,N);
        float visibility=texture2D(canopy,(p.xz-(p.y-.2)*light.xz/light.y)/vec2(14.,10.)+.5).r;
        vec3 sky=textureLod(skyMap,clamp(.5+.47*r.xz,vec2(.01),vec2(.99)),4.).rgb;
        vec3 environment=mix(vec3(.026,.078,.099),sky,smoothstep(.03,.38,r.y));
        float direct=visibility*max(0.,dot(N,light));
        float fresnel=pow(1.-clamp(dot(N,eye),0.,1.),4.);
        float glint=pow(max(0.,dot(r,light)),63.)*visibility;
        float thread=cos(weave.x*6.283)*cos(weave.y*6.283);
        float grain=thread*(1.-smoothstep(.15,.55,length(fwidth(weave))));
        vec3 c=vec3(.014,.025,.031)*(.55+direct*1.6)*(1.+grain*.18)
          +environment*(.031+.36*fresnel)+.3*glint;
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`
  });
  const band=new T.MeshBasicMaterial({color:0x4fe3d1});
  function cylinder(top,bottom,height,y,material){
    const mesh=new T.Mesh(new T.CylinderGeometry(top,bottom,height,48),material);
    mesh.position.y=y;group.add(mesh);
  }
  // The valve changes the jet cross-section. The sleeve stays rigid.
  cylinder(.051,.057,.127,.063,chrome);
  cylinder(.052,.052,.004,-.001,graphite);
  cylinder(.059,.059,.018,.012,chrome);
  cylinder(.055,.055,.013,.087,graphite);
  cylinder(.061,.056,.086,.16,graphite);
  cylinder(.062,.062,.015,.187,band);
  cylinder(.041,.06,.09,.246,chrome);
  cylinder(.035,.038,13,6.79,graphite);
  group.visible=false;
  return group;
}
