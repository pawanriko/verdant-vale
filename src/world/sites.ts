import * as THREE from 'three';

export const CAPITALS = ['Linden Court','Marigold Mahal','Violet Watch','Rimebell Hall','Pearlwind Crown'];
// All approaches face south. Keep the original meadow, river and portal anchors intact.
const locations = [
  [[340,14,30],[365,38,-465],[710,54,-225],[495,23,298]],
  [[-310,15,-104],[-356,34,-510],[-720,46,-140],[-430,20,245]],
  [[282,19,224],[535,29,32],[765,45,260],[314,22,560]],
  [[-295,19,135],[-335,42,-340],[-770,67,120],[-340,29,525]],
  [[640,119,20],[370,32,-380],[735,156,-320],[388,20,272]],
];
export function planSites(i:number) {
  const [capital,cave,temple,house] = locations[i].map(([x,y,z])=>new THREE.Vector3(x,y,z));
  const pads = [capital,cave,temple,house].map((p,k)=>({
    p, radius:[76,49,40,38][k], floating:i===4 && (k===0 || k===2),
  }));
  return {capital,cave,temple,house,pads};
}
export type Sites = ReturnType<typeof planSites>;
