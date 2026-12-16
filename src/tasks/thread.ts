import * as THREE from 'three';
import { CHAPTERS, RIDES, ROUTES, currentBeat, finishBeat } from './chapters.ts';
import type { Residents } from '../world/residents.ts';
import type { Wildlife } from '../world/wildlife.ts';
import type { Companions } from '../gameplay/companions.ts';
import type { Journey } from './journey.ts';
import type { Exploration } from '../world/exploration.ts';
import type { Player } from '../gameplay/player.ts';
import type { Terrain } from '../world/terrain.ts';
import type { Sites } from '../world/sites.ts';
import type { WindGate } from '../world/wind-gate.ts';
import type { MapMarker } from '../ui/minimap.ts';
import type { Input } from '../core/input.ts';
import './thread.css';

const errands=['Find the letter in the silent manor','Visit the crystal sanctuary','Gather three golden light seeds','Visit the temple sanctum'];
const principals=['moru','tila','piku','bhanu','sona','vesper','child','yuki','lumo'];
type Person=Residents['people'][number];
interface Setup {
  journey:Journey; player:Player; residents:Residents; wildlife:Wildlife; rides:Companions;
  sites:Sites; terrain:Terrain; scene:THREE.Scene; exploration:Exploration; input:Input;
  gate:WindGate; islands:THREE.Vector3[];
  award:(xp:number,money:number)=>void; sky:(time:number|null)=>void;
  shop:()=>void; canOpen:()=>boolean; chime:()=>void;
}

export function bindThread(s:Setup) {
  const {journey,player,residents,wildlife,rides,sites,terrain,scene,exploration,input,gate,islands}=s;
  const p=journey.save.progress;
  const i=p.thread.world;
  const spawn=terrain.findSpawn();
  const people=residents.people;
  const locals=people.filter(n=>!principals.includes(n.id));
  const at=(x:number,z:number,h=1)=>new THREE.Vector3(x,terrain.heightAt(x,z)+h,z);
  const field=(x:number,z:number,h=1)=>at(spawn.x+x,spawn.z+z,h);
  const lane=sites.capital.clone().add(new THREE.Vector3(0,1,25));
  const targets:Record<string,THREE.Vector3>={
    gate:gate.position, deer:exploration.shrines[0].position,
    thermal:exploration.shrines[1].position.clone().add(new THREE.Vector3(0,4,0)),
    flock0:field(38,-36),flock1:field(88,-55),flock2:field(150,-20),
    nila:field(165,-25),ride:field(215,10,14),sunset:gate.position,
    moths:exploration.shrines[0].position,cave:sites.cave,escort:lane,
    roc:at(-42,-22),temple:sites.temple.clone().add(new THREE.Vector3(0,i===4?4.8:2.4,0)),
    isle0:islands[0],isle1:islands[5],
  };
  for(let n=1;n<=4;n++)targets['ice'+n]=new THREE.Vector3(12*Math.sin(n*1.5),2.7,40-16*n);
  for(const n of people)targets[n.id]=n.position;
  exploration.shrines.forEach((sh,n)=>targets['shrine'+n]=sh.position);
  const guideStart:Record<string,string>={deer:'piku',moths:'vesper',flock0:'sona',flock1:'flock0',flock2:'flock1',sunset:'ride'};
  const markers:MapMarker[]=people.map(n=>({x:n.position.x,z:n.position.z,id:'npc-'+n.id,label:n.name,color:'#9debe0'}));
  const objective:MapMarker={x:NaN,z:NaN,id:'thread',label:'',active:true,color:'#ffe254'};
  markers.push(objective);
  const dialog=document.createElement('dialog');
  dialog.id='wind-book';
  const launch=(id:string,label:string,key:string,action:()=>void)=>{
    const button=document.createElement('button');
    button.id=id;button.textContent=label;button.title=label+' · '+key;
    button.onclick=()=>{if(s.canOpen())action()};
    document.body.append(button);
    window.addEventListener('keydown',e=>{
      if(!e.repeat&&e.code==='Key'+key&&!dialog.open&&s.canOpen())action();
    });
  };
  document.body.append(dialog);
  const close=()=>dialog.close();
  dialog.onclose=()=>{input.reset();input.suspended=false};
  function text(tag:string,value:string){
    const node=document.createElement(tag);node.textContent=value;dialog.append(node);return node;
  }
  function button(label:string,fn:()=>void){
    const b=document.createElement('button');b.textContent=label;b.onclick=fn;dialog.append(b);
  }
  function open(type:string,heading:string){
    document.exitPointerLock?.();
    input.reset(); input.suspended=true;
    dialog.className=type;dialog.replaceChildren();
    button('Close',close);
    text('small',`THREAD OF WINDS   /   ${i+1} OF 5`);
    text('h2',heading);
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
  }
  function say(name:string,line:string){
    open('dialogue',name);text('p',line);button('Continue',close);
  }
  function whistle(){
    open('stable','Travelling companions');
    if(rides.riding)button('Dismount',()=>{rides.summon('');close()});
    const owned=Object.keys(RIDES).filter(id=>p.thread.flags.includes('mount-'+id));
    if(!owned.length)text('p','Follow Piku’s herd to befriend your first mount.');
    else text('p','Steer as usual. On a winged friend, hold Jump to rise and release to descend.');
    for(const id of owned)button(RIDES[id],()=>{rides.summon(id);close()});
    if(!owned.length)return;
    text('h3','A little friend');
    const name=document.createElement('input');
    name.placeholder='Name your pet';name.maxLength=16;name.value=p.thread.petName;
    dialog.append(name);
    for(const pet of ['fox','moth',''])button(pet==='fox'?'Befriend fox':pet?'Befriend moth':'Let rest',()=>{
      p.thread.pet=pet;p.thread.petName=name.value.trim()|| (pet==='fox'?'Pip':'Glim');
      journey.save.persist();close();
    });
  }
  const key=(j:number)=>`errand-${i}-${j}`;
  function journal(){
    open('journal',CHAPTERS[i]);
    const b=currentBeat(p.thread);
    text('p',b?b.prompt:'Route restored · explore freely or open the Wind Map.');
    const titles=[...new Set(ROUTES[i].map(v=>v.title))];
    for(const title of titles){
      const done=!b || titles.indexOf(title)<titles.indexOf(b.title);
      text('div',`${done?'✓':title===b?.title?'◆':'◇'}   ${title}`);
    }
    text('h3','Village requests');
    errands.forEach((line,j)=>text('div',`${p.thread.flags.includes(key(j)+'-done')?'✓':p.thread.flags.includes(key(j))?'◆':'◇'}  ${locals[j].name} · ${line}`));
    text('h3','Wind gardens');
    text('div',`${journey.lightCount} light seeds · ${journey.completed}/4 gardens · ${p.shrines.length}/9 shrines`);
    button('Companions',whistle);
  }
  launch('journal','Journal','J',journal);
  launch('whistle','Call','C',whistle);
  function talk(n:Person){
    const j=locals.indexOf(n);
    if(j>=0&&j<4&&!p.thread.flags.includes(key(j)+'-done')){
      const ready=[p.discoveries.includes('site-3'),p.discoveries.includes('site-1'),p.lights.length>=3,p.discoveries.includes('site-2')][j];
      if(!p.thread.flags.includes(key(j)))p.thread.flags.push(key(j));
      if(ready){
        p.thread.flags.push(key(j)+'-done');s.award(70,35);
        say(n.name,'The road feels a little shorter now. Thank you!  +35 sunshards');
      }else{
        journey.save.persist();say(n.name,`${n.line} ${errands[j]}, then come back to me.`);
      }
    } else {
      say(n.name,n.line);
      if(n.id==='bhanu'||/merchant|vendor/i.test(n.role)||n===locals[4])button('Cape shop',()=>{close();s.shop()});
    }
  }

  // One generous rotating ring leads each challenge. Only the active route animates.
  const gold=new THREE.MeshBasicMaterial({color:'#ffe26d'});
  const ring=new THREE.Mesh(new THREE.TorusGeometry(3,.12,7,42),gold);
  const star=new THREE.Mesh(new THREE.OctahedronGeometry(.6),gold);
  const kite=new THREE.Group();
  const silk=new THREE.Mesh(new THREE.OctahedronGeometry(1),new THREE.MeshStandardMaterial({color:'#fa452b'}));
  silk.scale.set(.86,1.32,.085);kite.add(silk);
  for(let j=0;j<6;j++){
    const tail=new THREE.Mesh(new THREE.OctahedronGeometry(.14),gold);
    tail.position.y=-1.25-j*.32;kite.add(tail);
  }
  scene.add(star,ring,kite);
  let active='', beat=currentBeat(p.thread);
  function sync(){
    beat=currentBeat(p.thread);
    active=beat?.target??'';
    const target=targets[active];
    if(active&&!target)throw new Error(`Unplaced mission: ${active}`);
    const start=guideStart[active];
    wildlife.guide(start?(active==='deer'||active==='moths'?active:'flock'):'',targets[start]??spawn,target??spawn);
    residents.escort(active==='escort');
    rides.setRescue(active==='roc'?'roc':'nila',active==='roc'||active==='nila'?target:null);
    if(active==='sunset'||(i===1&&active==='gate'))s.sky(.72);
    else if(i===2&&active)s.sky(.94);
    else if(i===3&&active==='gate')s.sky(.02);
    else s.sky(null);
    if(i===4&&p.thread.knots===5){residents.festival();wildlife.festival()}
    while(markers.length<=people.length) {
      const n=people[markers.length-1];
      markers.splice(markers.length-1,0,{id:'npc-'+n.id,x:n.position.x,z:n.position.z,label:n.name,color:'#9debe0'});
    }
    ring.visible=/^(ice|ride|isle|thermal)/.test(active);
    star.visible=!!active;
    kite.visible=i===0;
    objective.label=beat?.prompt??'';
    if(!active)objective.x=objective.z=NaN;
  }
  function complete(){
    if(!beat)return;
    const b=beat;
    if(active==='gate'){
      if(!gate.activate(p))return;
    }else if(!finishBeat(p.thread,active))return;
    if(b.target==='bhanu')p.talents.wings=Math.min(3,p.talents.wings+1);
    s.award(50,b.target==='gate'?100:15);player.rechargeCape(1);s.chime();
    sync();
    if(b.target==='nila')rides.summon('nila');
    if(b.target==='gate'&&i===4){
      rides.summon('');
      player.teleport(lane.x,lane.y+.5,lane.z);
    }
    if(b.line)say(people.find(n=>n.id===b.target)?.name??b.title,b.line);
  }
  function interact(){
    const pos=player.position;
    if(beat&&pos.distanceTo(targets[active])<6 && (principals.includes(active)||['nila','roc','gate'].includes(active))){
      complete();return true;
    }
    const npc=people.find(n=>n.position.distanceToSquared(pos)<16);
    if(npc){talk(npc);return true}
    return false;
  }
  function update(t:number){
    const pos=player.position;
    people.forEach((n,j)=>{
      const m=markers[j];
      m.x=n.position.x;m.z=n.position.z;
      const a=locals.indexOf(n);
      if(a>=0&&a<4)m.color=p.thread.flags.includes(key(a)+'-done')?'#9debe0':'#f1a3ff';
    });
    if(kite.visible){
      const flying=active==='gate'||!active;
      kite.position.copy(flying?targets.thermal:targets.piku);
      kite.position.y+=(flying?6:1.8)+.4*Math.sin(t*1.9);
      kite.position.x+=1.4+Math.sin(t*.9)*.43;
      kite.rotation.z=.28*Math.sin(t*1.4);
      kite.children.forEach((tail,n)=>{if(n)tail.position.x=n*.085*Math.sin(2.5*t-n*.45)});
    }
    if(!beat)return;
    const target=targets[active];
    const dist=target.distanceTo(pos);
    const guide=!!guideStart[active];
    const point=guide&&wildlife.guidePosition.distanceTo(target)>12?wildlife.guidePosition:target;
    objective.x=point.x;objective.z=point.z;objective.active=true;
    star.position.copy(point);star.position.y+=3.6+Math.sin(t*2)*.24;
    star.rotation.y=t;star.scale.setScalar(Math.min(9,.62+dist*.018));
    ring.position.copy(target);ring.rotation.y=active.startsWith('ice')?0:t*.35;
    if(active.startsWith('isle'))ring.position.y+=3;
    const use=principals.includes(active)||['nila','roc','gate'].includes(active);
    const hint=dist<6&&use?'Interact · ':'';
    journey.objective=`${hint}${beat.prompt} · ${Math.ceil(pos.distanceTo(point))} m`;
    if(use||dialog.open)return;
    if(active.startsWith('shrine')){
      if(p.shrines.includes(active.replace('shrine','shrine-')))complete();
      return;
    }
    if(guide&&wildlife.guidePosition.distanceTo(target)>20)return;
    if(active==='thermal'&&(player.isGrounded||pos.y<target.y-1||rides.riding||!input.jumpHeldDown)){
      if(rides.riding)journey.objective='Call → Dismount, then hold Jump in the sparks';
      return;
    }
    if(active==='escort'&&targets.child.distanceTo(lane)>15)return;
    if((active==='ride'||active==='sunset'||active.startsWith('isle'))&&rides.riding!=='nila'){
      journey.objective='Call Nila · select the blue Sky-Manta';
      return;
    }
    if(dist<(active.startsWith('ice')?4:guide?18:active==='ride'||active.startsWith('isle')?14:7))complete();
  }
  return {markers,objective,dialog,interact,update,sync,targets,journal,whistle,get active(){return active}};
}
