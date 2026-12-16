const { chromium }=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
  try{
    const url='http://127.0.0.1:4187/';
    const page=await browser.newPage({viewport:{width:740,height:360},hasTouch:true,isMobile:true});
    page.setDefaultTimeout(120000);
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('console',m=>{if(m.type()==='error'||m.text().includes('[assets] failed'))errors.push(m.text())});
    page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))errors.push(r.url())});
    const shot=name=>page.screenshot({path:`artifacts/screenshots/thread/release-${name}.png`});
    await page.goto(url);
    await page.waitForSelector('#home-screen.visible');
    assert.equal(await page.evaluate(()=>typeof window.__vv),'undefined');
    await shot('home');
    await page.evaluate(()=>localStorage.setItem('verdant-vale-progress-v1',JSON.stringify({version:3,xp:246})));
    await Promise.all([page.waitForEvent('domcontentloaded'),page.selectOption('#save-slot','2')]);
    await page.waitForSelector('#home-screen.visible');
    assert.equal(await page.inputValue('#save-slot'),'2');
    await page.click('#home-play');
    await page.waitForSelector('.stick-zone');
    await page.context().setOffline(true);
    const client=await page.context().newCDPSession(page);
    const touch=(type,...touchPoints)=>client.send('Input.dispatchTouchEvent',{type,touchPoints});
    await touch('touchStart',{x:135,y:240});
    await touch('touchMove',{x:180,y:207});
    assert.ok((await page.locator('.touch-knob').evaluate(e=>e.style.transform)).includes('translate'));
    await shot('stick');
    await touch('touchEnd');
    // Faded HUD requires a wake tap; send real touch coordinates even when
    // CSS redirects that first tap to the underlying game.
    const tapHud=async selector=>{
      const box=await page.locator(selector).boundingBox();
      const tap=()=>page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
      if(await page.evaluate(()=>document.body.classList.contains('ui-idle')))await tap();
      await tap();
    };
    await tapHud('#minimap');
    await page.waitForSelector('#full-map-canvas');
    const r=await page.locator('#full-map-canvas').boundingBox();
    const finger=(id,d)=>({id,x:r.x+r.width/2+d,y:r.y+r.height/2});
    await touch('touchStart',finger(1,-12),finger(2,12));
    await touch('touchMove',finger(1,-75),finger(2,75));
    await touch('touchEnd');
    await shot('pinch');
    await page.click('.full-map-close');
    await tapHud('#home-button');
    await page.click('#home-continue');
    await page.click('#journal');
    await page.waitForSelector('#wind-book[open]');
    const saves=await page.evaluate(()=>['','-slot-2'].map(s=>JSON.parse(localStorage.getItem('verdant-vale-progress-v1'+s))));
    assert.equal(saves[0].xp,246);
    assert.ok(saves[1].position);
    assert.deepEqual(errors,[]);
    console.log('Production: no debug hook, slot isolation, offline movement, pinch, Continue, journal; no console or remote request errors');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
