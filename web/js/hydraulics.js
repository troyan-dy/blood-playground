import {alloc,record} from "./common.js";

// Blood owns every parcel, impact, splash and flux. Allocate *everything*
// before constructing any JS view: Wasm memory.grow invalidates old views.
export function hydraulics(e,ballFields=__BALL_FIELDS__,jetFields=__JET_FIELDS__){
  const size=e.pool_size(),cells=e.pool_cells(),width=e.pool_width();
  const deckSize=e.pool_deck_size(),area=e.pool_deck_cells(),boards=e.pool_deck_width();
  const capacity=e.pool_capacity(),stride=e.pool_parcel_size()/4,work=e.pool_scratch();
  const grid=alloc(e,4*size),bp=alloc(e,e.pool_ball_size()),jp=alloc(e,e.pool_jet_size());
  const dp=alloc(e,4*deckSize),pp=alloc(e,4*capacity*stride),sp=alloc(e,4*work);
  const buffer=e.memory.buffer;
  const ball=record(e,bp,Float32Array,ballFields,e.pool_ball_size());
  const jet=record(e,jp,Float32Array,jetFields,e.pool_jet_size());
  const memory=new Float32Array(buffer,grid,size),deck=new Float32Array(buffer,dp,deckSize);
  const parcels=new Float32Array(buffer,pp,capacity*stride);
  const heights=memory.subarray(0,cells);
  const aeration=memory.subarray(e.pool_aeration(),e.pool_aeration()+cells);
  const scale=e.pool_ripple_scale();
  const ripple=memory.subarray(e.pool_ripple(),e.pool_ripple()+scale*scale*cells);
  const film=deck.subarray(0,area),wetness=deck.subarray(area,area*2);
  const tile=e.pool_deck_tile(),offset=e.pool_deck_active();
  const tiles=deck.subarray(offset,offset+area/(tile*tile));
  let tick=0,wet=false,revision=0,retained=0;
  function reset(){
    memory.fill(0);deck.fill(0);
    new Float32Array(buffer,bp,e.pool_ball_size()/4).fill(0);
    new Float32Array(buffer,jp,e.pool_jet_size()/4).fill(0);
    // Parcel slots are initialized at birth. jet.active gates all reads.
    tick=0;wet=false;revision++;retained=0;
  }
  function splash(x,z,r,a){
    e.pool_splash(grid,size,jp,pp,capacity,x,z,r,a);
  }
  function rain(wind){
    e.pool_rain(jp,pp,capacity,wind);
  }
  function step(x,z,litres,depth,damping){
    tick++;
    e.pool_pour(grid,size,bp,jp,pp,capacity,sp,work,dp,deckSize,x,z,litres);
    if(jet.landed_on_deck)wet=true;
    if(wet&&tick%2===0){
      retained=e.pool_drain(dp,deckSize,grid,size,jp);
      wet=retained>0;
      revision++;
    }
    e.pool_step(grid,size,bp,depth,damping);
  }
  reset();
  return {memory,heights,aeration,ripple,film,wetness,parcels,stride,grid,size,bp,width,cells,scale,boards,
    ball,jet,tile,tiles,splash,rain,step,reset,get revision(){return revision;},get retained(){return retained;},
    seepage:()=>e.pool_seepage(dp,deckSize)};
}
