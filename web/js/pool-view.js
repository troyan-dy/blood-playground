// Raycast the actual horizontal surfaces in front-to-back order. A cast at
// y=0 followed by a height correction misses the near side of the stone rim.
// Return the picked point in 'out' so wheel zoom can keep the same anchor.
export function pickSurface(ray,out,level=0){
  if(ray.direction.y>=-1e-6)return null;
  const at=y=>ray.at((y-ray.origin.y)/ray.direction.y,out);
  const inside=()=>Math.abs(out.x)<4&&Math.abs(out.z)<2.5;
  const wood=()=>Math.abs(out.x)>=4.375||Math.abs(out.z)>=2.875;
  const point=water=>({x:out.x,z:out.z,inside:water});
  at(.212);
  if(!inside()&&!wood())return point(false);
  at(.147);
  if(wood())return point(false);
  at(level);
  if(inside())return point(true);
  // A steep view can expose the vertical inner wall. Aim at its upper
  // lip, on the side of the pool that was visible through the camera.
  const scale=Math.max(Math.abs(out.x)/4,Math.abs(out.z)/2.5);
  out.set(out.x/scale*1.001,.212,out.z/scale*1.001);
  return point(false);
}
