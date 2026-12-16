// Run with Playwright on NODE_PATH. Seeded saves are isolated browser fixtures.
const { chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const root = 'artifacts/screenshots/thread/';
fs.mkdirSync(root,{recursive:true});
(async()=>{
 const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
 const errors=[];
 try {
 for(const id of process.argv.slice(2)){
   const i=Number(id[0]);
   const high=id.includes('high');
   const page=await browser.newPage({viewport:{width:high?960:844,height:high?540:390},hasTouch:!high,isMobile:!high});
   page.on('pageerror',e=>errors.push(String(e)));
   page.on('console',m=>{if(m.type()==='error'||m.text().includes('[assets] failed'))errors.push(m.text().slice(0,1800))});
   page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith('http://127.0.0.1:')) errors.push(r.url())});
   await page.addInitScript(({i,high})=>{
     if(!localStorage.getItem('verdant-vale-progress-v1')){
       localStorage.setItem('verdant-vale-progress-v1',JSON.stringify({version:3,cape:'scarlet',xp:5,thread:{world:i,knots:i}}));
       localStorage.setItem('verdant-vale-android-settings-v1',JSON.stringify({quality:high?'high':'balanced',renderScale:high?.85:.65,weatherMode:'clear',lockTime:true,timeOfDay:.47}));
       sessionStorage.setItem('wind-arrival','1');
     }
   },{i,high});
   await page.goto(process.env.VALE_URL||'http://127.0.0.1:5174',{waitUntil:'domcontentloaded',timeout:90000});
   await page.waitForFunction(()=>window.__vv?.gameState==='playing'&&!document.querySelector('#loader'),null,{timeout:120000});
   const shoot=async name=>page.screenshot({path:root+name+'.png',timeout:90000});
   const info=await page.evaluate(()=>{
     const v=window.__vv;
     return [v.journey.save.progress.thread.world,!!v.assets.getGLTF('stone-lantern-meshopt'),v.assets.getTexture('terrain-normal')?.mipmaps.length,v.renderer.info.render.calls,v.renderer.info.render.triangles,v.player.position.toArray()];
   });
   console.log(id,info,errors);
   assert.equal(info[0],i);assert.ok(info[1]&&info[2]>1);
   console.log(await page.evaluate(()=>[window.__vv.wildlife.counts,window.__vv.residents.people.length]));
   await shoot(id);
   if(id.includes('story')){
     const move=async key=>page.evaluate(key=>{
       const v=window.__vv, p=v.story.targets[key];
       v.player.teleport(p.x,p.y+1,p.z+2);
       v.camRig.yaw=0;v.camRig.snap(v.player.position,v.world,v.player.collider);
     },key);
     if(i===0){
       await move('moru');
       await page.keyboard.press('e');
       await page.waitForSelector('#wind-book[open]');
       await shoot('moru');
       await page.click('#wind-book button:first-child');
       await page.click('#journal');
       await shoot('journal');
       await page.click('#wind-book button:first-child');
     }
     const snaps=await page.evaluate(i=>{
       const v=window.__vv,{player,story,rides,wildlife,journey,camRig,world}=v;
       const pics={};
       function frame(key,yaw,dist,pitch){
         const cam=camRig.camera;
         camRig.yaw=yaw;camRig.distance=dist;camRig.pitch=pitch;
         camRig.snap(player.position,world,player.collider);
         player.syncVisuals(1);
         rides.update(.5,5);
         v.residents.update(4,.1,player.position,cam);
         wildlife.update(4,.1,player);
         v.terrain.update(player.position);
         v.vegetation.update(player.position,4,1);
         v.skyCycle.update(.1,v.weather.getSnapshot(),v.biome.ambience,player.position);
         v.post.render(v.scene,cam);
         pics[key]=v.renderer.domElement.toDataURL().split(',')[1];
       }
       const start=v.terrain.findSpawn();
       if(i===0){
         wildlife.guide('deer',start,v.sites.capital);
         player.teleport(start.x,start.y+1,start.z+6);
         frame('animals',0,7,.21);
       }
       if(i===1){
         journey.save.progress.thread.flags.push('mount-nila');
         rides.summon('nila');
         player.teleport(start.x,start.y+24,start.z);
         const a=player.position.clone().add({x:0,y:0,z:-10});
         wildlife.guide('flock',a,a.clone().add({x:0,y:0,z:-55}));
         frame('nila',.53,14,.37);
         frame('flock',0,11,.05);
       }
       if(i===4){
         const thread=journey.save.progress.thread;
         thread.flags.push('ready-4',...Array.from({length:4},(_,n)=>'step-4-'+n));
         story.sync();
         const p=v.gate.position;
         player.teleport(p.x,p.y+1,p.z);
         story.interact();
         if(thread.knots!==5)throw Error(story.active);
         story.dialog.close();
         frame('festival',0,14,.38);
       }
       return pics;
     },i);
     for(const [name,bytes] of Object.entries(snaps))fs.writeFileSync(root+name+'.png',Buffer.from(bytes,'base64'));
   }
   if(id.includes('city')){
     const views=[
       ['capital',32,28,65,0,9,-12],
       ['temple',12,11,40,0,8,0],
       ['cave',0,3,12,0,4,-6],
       ['house',6,4,19,0,3,0],
       ['capital',0,3,7,0,6,-24],
     ];
     for(const [j,view] of views.entries()){
       if(i>0 && j>0) break;
       const png=await page.evaluate(([site,x,y,z,a,b,c])=>{
         const v=window.__vv,p=v.sites[site],cam=v.camRig.camera;
         v.player.teleport(p.x,p.y+1,p.z+3);
         v.terrain.update(p);
         v.grass.update(10,p,v.scene.fog,1);
         v.biome.update(10,p);
         v.vegetation.update(p,10,1);
         cam.position.set(p.x+x,p.y+y,p.z+z);cam.lookAt(p.x+a,p.y+b,p.z+c);
         v.river.prepare(v.renderer,v.scene,cam,v.prefs.quality==='high');
         v.post.render(v.scene,cam);
         return v.renderer.domElement.toDataURL();
       },view);
       fs.writeFileSync(root+id+'-'+j+'.png',Buffer.from(png.split(',')[1],'base64'));
     }
   }
   if(id.includes('finish')){
     const frames=async label=>console.log(label,await page.evaluate(async()=>{
       const v=window.__vv,t=[];
       for(let j=0;j<12;j++)t.push(await new Promise(requestAnimationFrame));
       const d=t.slice(2).map((n,k)=>n-t[k+1]).sort((a,b)=>a-b);
       return [v.renderer.info.render.calls,v.renderer.info.render.triangles,d[5],d[9]];
     }));
     if(!id.includes('resume'))await frames('spawn');
     await page.keyboard.press('Control');
     await shoot('controls-'+i);
     await page.evaluate(()=>window.__vv.minimap.setOpen(true));
     await shoot('fit-'+i);
     const r=await page.locator('#full-map-canvas').boundingBox();
     await page.mouse.move(r.x+r.width/2,r.y+r.height/2);
     await page.mouse.wheel(0,-1150);
     await page.waitForFunction(()=>window.__vv.minimap.zoom>8);
     await shoot('zoom-'+i);
     await page.mouse.down();
     await page.mouse.move(r.x+r.width*.62,r.y+r.height*.45,{steps:4});
     await page.mouse.up();
     assert.equal(await page.evaluate(()=>window.__vv.journey.save.progress.waypoint),null);
     await page.mouse.click(r.x+r.width*.8,r.y+r.height*.8);
     assert.ok(await page.evaluate(()=>window.__vv.journey.save.progress.waypoint));
     await page.evaluate(()=>window.__vv.minimap.setOpen(false));
     if(!i){
       await page.setViewportSize({width:390,height:844});
       await shoot('rotate');
       await page.setViewportSize({width:844,height:390});
       for(const [key,t] of Object.entries({dawn:.26,noon:.5,sunset:.73,night:.95})){
         const data=await page.evaluate(t=>{
           const v=window.__vv;
           v.skyCycle.setTimeOfDay(t);
           v.skyCycle.update(.2,v.weather.getSnapshot(),v.biome.ambience,v.player.position);
           v.post.render(v.scene,v.camRig.camera);
           return v.renderer.domElement.toDataURL().split(',')[1];
         },t);
         fs.writeFileSync(root+key+'.png',Buffer.from(data,'base64'));
       }
     }
     for(const key of ['middle','capital']){
       await page.evaluate(key=>{
         const v=window.__vv,p=key==='middle'?{x:32,z:0}:v.sites.capital;
         const z=p.z+(key==='middle'?0:25);
         v.player.teleport(p.x,v.terrain.heightAt(p.x,z)+1,p.z+(key==='middle'?0:25));
         v.camRig.yaw=0;v.camRig.snap(v.player.position,v.world,v.player.collider);
       },key);
       await frames(key);
     }
   }
   if(id.endsWith('atlas')){
     await page.evaluate(()=>window.__vv.minimap.setOpen(true));
     await shoot('atlas-'+i);
   }
   await page.close();
 }
 }finally{await browser.close(); console.log('errors',errors);assert.equal(errors.length,0)}
})().catch(e=>{console.error(e);process.exitCode=1});
