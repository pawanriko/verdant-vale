import { GATES, type Thread } from '../core/save.ts';

export const CHAPTERS = ["The Kite That Wouldn't Fly",'The Festival Without Birds','Lanterns for the Dark','The Aurora That Slept','The Last Knot'];
export const RIDES:Record<string,string> = {
  deer:'Amber Deer',horse:'Orchard Horse',tortoise:'River Tortoise',nila:'Nila · Sky-Manta',
  owl:'Great Owl',roc:'Frost Roc',serpent:'Snow Serpent',steed:'Winged Steed',
};
export interface Beat {
  title:string;
  target:string;
  prompt:string;
  line:string;
  mount?:string;
}
const beat=(title:string,target:string,prompt:string,line:string,mount?:string):Beat=>({title,target,prompt,line,mount});
const gate=(i:number,line:string,mount?:string)=>beat(GATES[i],'gate',GATES[i],line,mount);
export const ROUTES:Beat[][]=[
  [
    beat('An empty map','moru','Meet Dada Moru','Aira, your grandmother kept this map. One wind once carried birds, songs and people between five worlds. It snapped. Nobody knows why.'),
    beat('An empty map','tila','Show Tila the Wind Map','Blank pages aren’t lost. I’ll draw where you go. Look for Piku’s red kite.'),
    beat('An empty map','piku','Ask Piku about the kite','I’ve run all day. The kite won’t leave my hand! Can we follow the deer to the lost wind?'),
    beat('Hoofprints','deer','Follow the herd to the hidden spring','Hoofprints circle a warm spring. An Amber Deer bows. Call her with the whistle.','deer'),
    beat('The little lantern','bhanu','Bring the springstone to Bhanu in the capital','This stone still hums! Take the repaired lantern back to Piku. I’ve stitched a stronger lining into your cape.','horse'),
    beat('The little lantern','piku','Deliver Bhanu’s lantern to Piku','It’s warm! Light the two valley shrines. I’ll hold the string.'),
    beat('A kite takes wing','shrine0','Kindle the first valley shrine','A curl of air stirs the grass.'),
    beat('A kite takes wing','shrine1','Kindle the second valley shrine','Stand in the rising sparks. Jump and hold to open your cape.'),
    beat('A kite takes wing','thermal','Glide up the warm column with the kite','Piku laughs. “It’s flying! Tell the Great Tree!” A tortoise offers you a lift.','tortoise'),
    gate(0,'The bell rocks once. Leaves turn gold on the other side. Amberfall is open.'),
  ],
  [
    beat('Harvest hush','sona','Meet Sona by the orchard','Without birds the fruit falls unheard. Stay with each flock until it remembers its tree.'),
    ...['swallows','finches','cranes'].map((bird,j)=>beat('Three flights home',`flock${j}`,`Lead the ${bird} home`,['A silver line crosses your map.','Two songs mingle over the trees.','Three trails meet. Something blue is caught in the strings!'][j])),
    beat('A knot of string','nila','Free Nila from the kite strings','A vast blue wing unfolds. Nila waits for you to climb aboard. Hold Jump to rise; release to descend.','nila'),
    beat('Festival of wings','ride','Ride Nila over the orchard','The flock rises behind you. Follow the sunset to the ring.'),
    beat('Festival of wings','sunset','Lead the great flock on Nila at sunset','Every branch is singing again. Ring in the festival.'),
    gate(1,'Lanterns glimmer through the returning birds. The misty way to Umbral Hollow opens.'),
  ],
  [
    beat('A lantern in mist','vesper','Meet Vesper','No need to fear the dark. Follow the glow-moths. A little one is still out there.'),
    beat('A lantern in mist','moths','Follow the living lights','At the end of their trail, a cool flame flickers.'),
    beat('Two small flames','shrine0','Light the violet shrine','The first lantern casts a second shadow.'),
    beat('Two small flames','shrine1','Light the blue shrine','The Great Owl wakes. Gliding after dark, look for a lake beneath the rock.','owl'),
    beat('The missing lantern','cave','Reach the crystal sanctuary at night','“Over here!” A child calls from outside the cave.'),
    beat('The missing lantern','child','Find the child at the cave mouth','Will you walk with me? I know the lights in the market.'),
    beat('Home through the mist','escort','Bring the child to the palace lane','A small lantern joins the procession. Vesper points toward the Hollow Heart.'),
    gate(2,'The Heart lights a thousand windows. Frostmere Reach shines beyond.'),
  ],
  [
    beat('Skating songs','yuki','Meet Yuki','The aurora used to race my skates. Follow the rings over the frozen river. There’s no hurry.'),
    ...[1,2,3,4].map(n=>beat('Skating songs',`ice${n}`,`Cross ice ring ${n} of 4`,n===4?'A great feather drifts down. The Roc is listening.':'')),
    beat('A feather in snow','roc','Befriend the Frost Roc','You warm the frozen feathers in your palms. The Roc lowers a wing.','roc'),
    beat('Light on the peak','temple','Find the peak temple sanctum','A pale serpent rises from the snow. Take the flame to the high shrine.','serpent'),
    beat('Light on the peak','shrine6','Rekindle the northern sky-shrine','Green fire ripples across the snow. Fly to the aurora gate.'),
    gate(3,'The aurora climbs into daylight. Skyhaven Isles is open.'),
  ],
  [
    beat('The sky-sailor','lumo','Find Captain Lumo','Four routes are inked, Aira. Carry them across the sky. Nila knows the way.'),
    beat('Between islands','isle0','Ride Nila to the first island','The blue Thread lifts you higher.'),
    beat('Between islands','isle1','Ride Nila to the high island','A winged steed finds your trail.','steed'),
    beat('The fifth line','temple','Recover the sky route in the floating temple','Five lines cross the page. One knot remains.'),
    gate(4,'Aira ties the ends together. Rivers sing, birds cross the sky, and the map folds itself into a kite. Everyone is waiting at Pearlwind Crown.'),
  ],
];

export function currentBeat(thread:Thread) {
  const i=thread.world;
  if(thread.knots>i)return null;
  const index=ROUTES[i].findIndex((_,n)=>!thread.flags.includes(`step-${i}-${n}`));
  return index<0?null:{...ROUTES[i][index],index};
}
export function finishBeat(thread:Thread,target:string) {
  const b=currentBeat(thread);
  if(!b || b.target!==target || target==='gate')return false;
  thread.flags.push(`step-${thread.world}-${b.index}`);
  if(b.mount)thread.flags.push(`mount-${b.mount}`);
  if(currentBeat(thread)?.target==='gate')thread.flags.push(`ready-${thread.world}`);
  return true;
}
