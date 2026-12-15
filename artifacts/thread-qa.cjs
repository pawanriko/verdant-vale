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
   await shoot(id);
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
   if(id.endsWith('atlas')){
     await page.evaluate(()=>window.__vv.minimap.setOpen(true));
     await shoot('atlas-'+i);
   }
   await page.close();
 }
 }finally{await browser.close(); console.log('errors',errors);assert.equal(errors.length,0)}
})().catch(e=>{console.error(e);process.exitCode=1});
