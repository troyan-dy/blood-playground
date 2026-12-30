import test from "node:test";
import assert from "node:assert/strict";
import {Vector3,PerspectiveCamera,Raycaster} from "three";
import {pickSurface} from "../web/js/pool-view.js";

test("zoomed and wide views pick the visible coping before the water behind it",()=>{
  for(const [x,y,z,lookY,lookZ] of [[2.62,8.43,6.84,0,0],[5.15/4.7,5.63/4.7+.21,7.18/4.7+2.38,.21,2.38]]){
    const camera=new PerspectiveCamera(42,1.6,.05,110);
    camera.position.set(x,y,z);camera.lookAt(0,lookY,lookZ);camera.updateMatrixWorld();
    const ray=new Raycaster();
    for(const [height,depth] of [[.212,2.56],[.212,2.81],[.147,2.96],[0,2.05],[.095,2.1]]){
      const target=new Vector3(0,height,depth),anchor=new Vector3();
      ray.setFromCamera(target.clone().project(camera),camera);
      const point=pickSurface(ray.ray,anchor,height<.1?height:0);
      assert.ok(point);
      assert.equal(point.inside,height<.1);
      assert.ok(anchor.distanceTo(target)<1e-5,`miss at ${height} m, z=${depth}`);
    }
  }
});

test("rays above the horizon cannot create a stream through the floor",()=>{
  const ray=new Raycaster(new Vector3(0,3,2),new Vector3(1,.01,0).normalize());
  assert.equal(pickSurface(ray.ray,new Vector3()),null);
});
