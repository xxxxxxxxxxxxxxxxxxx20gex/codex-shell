import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { screenshot } from './screenshot.mjs';
import { checkFriends } from './pet-friends.mjs';

// Alternating blue/white 2px frames with unequal holds. No external fixture needed.
function gif(count) {
  const head=Buffer.from('474946383961020002008100000000ff000000000000000000','hex');
  const frames=Array.from({length:count},(_,i)=>Buffer.from(i%2
    ? '21f90401120001002c000000000200020081ffffff000000000000000000080600010804101000'
    : '21f90400040000002c000000000200020000080600010804101000','hex'));
  return Buffer.concat([head,...frames,Buffer.from([59])]);
}

async function checkGifMaker(page,panel,button,choose,player) {
  await button('制作与导入').click();
  await panel.getByRole('menuitem',{name:'从 GIF 制作'}).click();
  assert(await button('生成预览').isDisabled());
  await button('待机：从表情库选择').click();
  const dialog=panel.getByRole('dialog',{name:'选择待机动作'});
  await dialog.locator('.pet-gallery button').first().click();
  await dialog.getByRole('button',{name:'确定'}).click();
  await choose('工作：选择本地 GIF',Buffer.from('bad'),true);
  await button('生成预览').click();
  await panel.getByText(/工作：请选择 GIF/).waitFor();
  await choose('工作：选择本地 GIF',gif(240),true);
  await button('生成预览').click();
  await panel.getByText(/动作合计不能超过/).waitFor();
  await choose('待机：选择本地 GIF',gif(50),true);
  await choose('工作：选择本地 GIF',gif(12),true);
  for(const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({width,height});
    await page.locator('.conversation').evaluate(el=>el.style.width=(innerWidth-248)+'px');
    for(const theme of ['light','dark']) {
      await page.evaluate(t=>{document.documentElement.dataset.theme=t;document.querySelector('.app-shell').dataset.theme=t;},theme);
      await panel.evaluate(el=>el.scrollTop=el.scrollHeight);
      assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await screenshot(panel,`${theme}-gif-maker-${width}.png`);
    }
  }
  await button('生成预览').click();
  await button('待机 第 50 帧').waitFor({timeout:20000});
  await button('工作').click();
  const speed=panel.getByLabel('工作时长（秒）');
  assert.equal(await speed.inputValue(),'1.32');
  await button('工作 第 8 帧').click();
  await page.keyboard.press('ArrowRight');
  assert.equal(await button('工作 第 9 帧').getAttribute('aria-pressed'),'true');
  await speed.fill('2.64');
  await button('应用').click();
  await button('招呼').click();
  assert.equal(await panel.getByLabel('招呼时长（秒）').inputValue(),'5.5');
  await panel.getByLabel('招呼时长（秒）').fill('4');
  await button('应用').click();
  await button('待机').click();
  assert.equal(await panel.getByLabel('待机时长（秒）').inputValue(),'5.5');
  await button('工作').click();
  assert.equal(await speed.inputValue(),'2.64');
  const pending=page.waitForEvent('download');
  await button('导出 PNG').click();
  const file=await readFile(await (await pending).path());
  const at=file.indexOf('xzFT');
  assert(at>4);
  const tracks=JSON.parse(file.subarray(at+4,at+4+file.readUInt32BE(at-4)).toString());
  assert.deepEqual(tracks[5],{useIdle:true,duration:4000});
  assert.equal(file.readUInt32BE(20),8*256);
  assert.deepEqual(tracks[1],{delays:Array.from({length:12},(_,i)=>i%2?180:40),duration:2640});
  await button('取消预览').click();
  await choose('导入精灵图',file);
  await button('启用精灵图').click({timeout:20000});
  await player.locator('canvas').waitFor();
  await page.evaluate(()=>window.reportActivity('working'));
  await player.getByRole('img',{name:'工作'}).waitFor();
  await page.evaluate(()=>window.reportActivity('idle'));
  await button('招呼').click();
  assert.equal(await panel.getByLabel('招呼时长（秒）').inputValue(),'4');
  await button('工作').click();
  assert.equal(await speed.inputValue(),'2.64');
  await button('恢复原速').click();
  assert.equal(await speed.inputValue(),'1.32');
  await button('取消预览').click();
  assert.equal(await speed.inputValue(),'2.64');
  await button('移除精灵图').click();
  await button('确认移除').click();
  await player.locator('img').waitFor();
}

async function installBundled(page) {
  await page.evaluate(()=>{
    window.readTags=[];
    const invoke=window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke=async(cmd,args)=>{
      if(cmd!=='plugin:desktop-pet|clip_media'||!/^(小白|小金毛|双狗)\//.test(args.name))return invoke(cmd,args);
      window.readTags.push(args.name);
      if(window.failNext){window.failNext=false;throw Error('暂不可用');}
      const blob=await (await fetch('/bundled/desktop-pets/'+args.name+'.gif')).blob();
      const src=await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(blob);});
      return {src,durationMs:2000};
    };
  });
}

async function checkTransitions(page,panel,button,choose,player) {
  const packs=button('素材包');
  const menu=panel.getByRole('menu',{name:'试用素材包'});
  const white=menu.getByRole('menuitem',{name:/^小白/});
  await packs.click();
  await white.click();
  await panel.getByRole('alert').filter({hasText:'素材已移除'}).waitFor({timeout:4000});
  await installBundled(page);
  await installBundled(player.page());
  await packs.press('Enter');
  await page.keyboard.press('End');
  assert(await menu.getByRole('menuitem').last().evaluate(el=>el===document.activeElement));
  await page.keyboard.press('Escape');
  await menu.waitFor({state:'hidden'});
  assert(await packs.evaluate(el=>el===document.activeElement));
  await packs.press('Enter');
  await white.press('Enter');
  const canvas=panel.locator('.pet-sheet canvas');
  await canvas.waitFor({timeout:20000}).catch(async error=>assert.fail(`${error.message} ${await panel.innerText()}`));
  const showing=label=>panel.locator(`.pet-sheet canvas[aria-label="${label}"]`).waitFor({timeout:5500});
  for(const name of ['工作','思考','工作','欢呼','待机','伸懒腰','犯困','睡觉','待机','工作','探头','回应','工作'])await showing(name);
  await button('休息链').press('Enter');
  await showing('伸懒腰');
  await button('互动链').click();
  await showing('探头');
  assert.equal(await button('互动链').getAttribute('aria-pressed'),'true');
  assert.equal(await panel.getByRole('progressbar',{name:'连播进度'}).getAttribute('max'),'4');
  await packs.click();
  await white.getByText('预览中').waitFor();
  await white.click();
  await panel.locator('.pet-run-progress[max="14"]').waitFor({timeout:20000});
  assert.equal(await button('动作连播').getAttribute('aria-pressed'),'true');
  for(const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({width,height});
    await page.locator('.conversation').evaluate(el=>el.style.width=(innerWidth-248)+'px');
    for(const theme of ['light','dark']) {
      await page.evaluate(t=>{document.documentElement.dataset.theme=t;document.querySelector('.app-shell').dataset.theme=t;},theme);
      await panel.evaluate(el=>el.scrollTop=el.scrollHeight);
      const groups=panel.locator('.pet-pose-groups');
      assert.equal(await groups.getByRole('button').count(),13);
      assert(await groups.evaluate(el=>[...el.children].every(group=>{
        const rects=[...group.querySelectorAll('button')].map(b=>b.getBoundingClientRect());
        return rects.every(r=>r.top===rects[0].top && r.height===28 && r.width>=28);
      })));
      assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await screenshot(panel,`${theme}-playback-${width}.png`);
    }
  }
  await button('停止连播').click();
  assert.equal(await panel.getByRole('progressbar').count(),0);
  assert.equal(await page.evaluate(()=>window.readTags.length),7);
  await page.evaluate(()=>{ window.failNext=true; });
  await button('联动').click();
  // The injected failure is the third action, after two full loops and their entrances.
  await showing('工作');
  await showing('睡觉');
  await panel.getByRole('alert').filter({hasText:'无法加载'}).waitFor({timeout:5500});
  assert.equal(await page.evaluate(()=>window.failNext),false);
  assert.equal(await panel.getByRole('progressbar').count(),0);
  await button('联动').click();
  for(const label of ['工作','睡觉','睡眼惺忪','趴着听','待机','甩耳朵','晃脚脚','期待','疑问','惊讶','吓一跳','工作']) {
    await panel.locator(`.pet-sheet canvas[aria-label="${label}"][aria-busy="false"]`).waitFor({timeout:8500});
    if(label==='趴着听')assert.equal(await page.evaluate(()=>new Set(window.readTags).size),9);
  }
  assert.equal(await page.evaluate(()=>new Set(window.readTags).size),15);
  assert.equal(await page.evaluate(()=>window.readTags.length),16);
  await button('停止连播').click();
  const timings=await page.evaluate(async()=>{
    const {decodeGifs}=await import('../../src/features/desktopPet/gifSprite.ts');
    const {pages}=await import('../../src/features/desktopPet/dogAtlas.ts');
    const {gifBlob}=await import('../../src/features/desktopPet/PetImage.tsx');
    const values=[];
    for(const page of [pages.seated,pages.lying,pages.whiteRest]) {
      const files=await Promise.all(page.map(({tag})=>gifBlob(tag)));
      const {tracks}=await decodeGifs(files,new AbortController().signal,page.map(item=>item.label));
      for(const t of tracks)values.push(t.delays);
    }
    return values;
  });
  // Frame holds from the original GIF graphic-control blocks, in milliseconds.
  assert.deepEqual(timings,[Array(16).fill(80),[500,...Array(6).fill(80),1000],
    [500,...Array(8).fill(80),1000],[500,100,100,100,100,1000],[500,...Array(7).fill(80),1500],
    [90,1000,90,90,90,800,90,90,1000,90,90,90,90,90,500,90,800],Array(14).fill(100),Array(12).fill(90)]);
  await button('睡觉').click();
  await button('工作').click();
  await panel.locator('.pet-frame-toggle').click();
  await button('工作 第 16 帧').click();
  await button('设为循环起点').click();
  await button('工作 第 24 帧').click();
  await button('设为循环终点').click();
  assert.equal(await panel.getByLabel('工作时长（秒）').inputValue(),'0.72');
  for(const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({width,height});
    await page.locator('.conversation').evaluate(el=>el.style.width=(innerWidth-248)+'px');
    for(const theme of ['light','dark']) {
      await page.evaluate(t=>{document.documentElement.dataset.theme=t;document.querySelector('.app-shell').dataset.theme=t;},theme);
      await panel.evaluate(el=>el.scrollTop=el.scrollHeight);
      assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await screenshot(panel,`${theme}-transition-${width}.png`);
    }
  }
  const pending=page.waitForEvent('download');
  await button('导出 PNG').click();
  const png=await readFile(await (await pending).path());
  const timing=png.indexOf('xzFT');
  assert(timing>4);
  const tracks=JSON.parse(png.subarray(timing+4,timing+4+png.readUInt32BE(timing-4)).toString());
  const tired=tracks[12];
  assert.equal(tracks[1].customTiming,true);
  assert.deepEqual(tired.delays.slice(tired.enter,-tired.exit),[700,...Array(10).fill(100),500,...Array(8).fill(100)]);
  assert.equal(tired.duration,3000);
  await button('取消预览').click();
  await choose('导入精灵图',png);
  await canvas.waitFor({timeout:20000}).catch(async error=>assert.fail(`${error.message} ${await panel.innerText()}`));
  await button('联动').waitFor();
  await button('工作').click();
  await panel.locator('.pet-frame-toggle').click();
  await panel.getByText(/循环第 16–24 帧/).waitFor();
  await button('动作连播').click();
  await button('停止连播').click();
  await showing('待机');
  await button('启用精灵图').click();
  await player.locator('canvas').waitFor();
  await page.evaluate(()=>window.reportActivity('working'));
  await player.getByRole('img',{name:'工作'}).waitFor();
  const seen=name=>player.getByRole('img',{name,exact:true}).waitFor({timeout:4500});
  const send=kind=>page.evaluate(event=>window.reportActivity(event),kind);
  await send('considering'); await seen('思考');
  await send('producing'); await seen('工作');
  await player.click(); await seen('探头'); await seen('回应'); await seen('工作');
  await send('waitingOnApproval'); await seen('探头');
  await send('working'); await seen('工作');
  await player.press('Enter'); await seen('探头');
  await send('turnCompleted'); await seen('欢呼');
  await page.evaluate(()=>window.reportActivity('idle'));
  await player.getByRole('img',{name:'待机'}).waitFor();
  await player.page().evaluate(()=>{ window.failNext=true; });
  await send('undo');
  await player.locator('canvas[aria-description*="读取失败"]').waitFor();
  await send('working'); await seen('工作');
  await send('idle'); await send('undo');
  await player.locator('canvas[aria-label="疑问"][aria-busy="false"]').waitFor();
  await send('working'); await seen('工作');
  await send('idle'); await seen('待机');
  await player.dispatchEvent('pointerdown',{button:0,buttons:1});
  await seen('疑问');
  await player.dispatchEvent('pointerup',{button:0});
  await send('working'); await seen('工作');
  await send('idle'); await seen('待机');
  for(const clientX of [7,60,10,70])await player.dispatchEvent('pointermove',{buttons:0,clientX});
  await seen('期待');
  await send('working'); await seen('工作');
  await send('idle'); await seen('待机');
  await button('思考').click();
  await panel.locator('.pet-frame-toggle').click();
  await choose('替换循环帧',png);
  await panel.getByText(/请选择 2048×256/).waitFor();
  await showing('思考');
  const strip=Buffer.from(await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=2048;c.height=256;
    for(let i=0;i<8;i++)c.getContext('2d').fillRect(256*i+20+i,32,140,160);
    return c.toDataURL().split(',')[1];
  }),'base64');
  await choose('替换循环帧',strip);
  await panel.getByText(/已替换思考循环帧/).waitFor();
  await showing('思考');
  await panel.locator('.pet-frame-toggle').click();
  await panel.getByText(/循环第 3–10 帧/).waitFor();
  await button('思考 第 5 帧').click();
  const speed=panel.getByLabel('思考时长（秒）');
  const original=await speed.inputValue();
  await speed.fill('8');
  await page.route('**/spritePng.worker.ts*',route=>route.abort(),{times:1});
  await choose('替换循环帧',strip);
  await panel.getByText(/无法启动精灵图编码/).waitFor();
  assert.equal(await button('思考 第 5 帧').getAttribute('aria-pressed'),'true');
  assert.equal(await speed.inputValue(),'8');
  await choose('替换循环帧',strip);
  await button('暂停').waitFor();
  await showing('思考');
  await panel.locator('.pet-frame-toggle[aria-expanded=false]').click();
  assert.equal(await speed.inputValue(),original);
  await button('取消预览').click();
  await button('移除精灵图').click();
  await button('确认移除').click();
  await canvas.waitFor({state:'detached'});
  await player.locator('img').waitFor();
}

export async function checkSprites(page,overlay) {
  const panel=page.locator('.pet-page');
  const player=overlay.locator('.pet-player');
  const rules=()=>page.evaluate(()=>localStorage.getItem('xizhou.desktop-pet.rules.local'));
  const original=await rules();
  const button=name=>panel.getByRole('button',{name,exact:true});
  const png=async mode=>Buffer.from(await page.evaluate(kind=>{
    const c=document.createElement('canvas');
    c.width=['empty','pack','sheet'].includes(kind)?2048:kind==='legacy'?1024:320;
    c.height=kind==='pack'?3328:c.width===320?320:1536;
    const ctx=c.getContext('2d');
    ctx.fillStyle='#45809f';
    if(kind==='opaque')ctx.fillRect(0,0,320,320);
    for(let y=0;y+256<=c.height;y+=256)for(let x=0;x+256<=c.width;x+=256){
      if(kind==='empty'&&x===1792&&y===1280)continue;
      if(kind==='sheet')ctx.fillStyle=`hsl(${(y/32+x/256)*7} 55% 55%)`;
      ctx.fillRect(x+50,y+50,120,120);
    }
    return c.toDataURL().split(',')[1];
  },mode),'base64');
  async function choose(name,buffer,animated=false) {
    const fromMenu = name==='导入精灵图' || name==='从立绘生成';
    if (fromMenu) await button('制作与导入').click();
    const pending=page.waitForEvent('filechooser');
    await (fromMenu ? panel.getByRole('menuitem',{name}) : button(name)).click();
    await (await pending).setFiles({name:animated?'test.gif':'pet.png',mimeType:animated?'image/gif':'image/png',buffer});
  }
  await button('精灵图').press('Enter');
  assert.equal(await panel.getByText('图片规格',{exact:true}).count(),0);
  await checkGifMaker(page,panel,button,choose,player);
  await checkTransitions(page,panel,button,choose,player);
  await checkFriends(page,panel,button,choose,player);
  await choose('导入精灵图',await png('pack'));
  await button('工作').click({timeout:15000});
  assert.equal(await button('联动').count(),0);
  await panel.getByText(/循环第 3–6 帧/).waitFor();
  await button('睡觉').click();
  await panel.getByText(/循环第 3–6 帧/).waitFor();
  await button('工作链').click();
  await button('停止连播').click();
  await panel.getByText('启用精灵图后可在工坊编排').waitFor();
  await button('取消预览').click();
  await choose('从立绘生成',await png('opaque'));
  await panel.getByText(/缺少透明背景/).waitFor();
  await choose('导入精灵图',await png('empty'));
  await panel.getByText(/第 6 行第 8 格为空/).waitFor();
  await choose('从立绘生成',await png('portrait'));
  const canvas=panel.locator('.pet-sheet canvas');
  await canvas.waitFor();
  await button('GIF 表情').click();
  await button('精灵图').click();
  await canvas.waitFor();
  for(const name of ['工作','等待','完成','失落','招呼','待机']) {
    await button(name).click();
    assert.equal(await canvas.getAttribute('aria-label'),name);
  }
  const pending=page.waitForEvent('download');
  await button('导出 PNG').click();
  const file=await pending;
  const sheet=await readFile(await file.path());
  assert.equal(sheet.readUInt32BE(16),2048);
  assert.equal(sheet.readUInt32BE(20),1536);
  await button('工作 第 4 帧').click();
  await panel.getByLabel('工作时长（秒）').fill('8');
  await choose('导入精灵图',await png('sheet'));
  await button('暂停').waitFor();
  assert.equal(await canvas.getAttribute('aria-label'),'待机');
  await button('工作').click();
  assert.equal(await panel.getByLabel('工作时长（秒）').inputValue(),'0.64');
  await button('取消预览').click();
  await canvas.waitFor({state:'detached'});
  await choose('导入精灵图',await png('sheet'));
  await canvas.or(panel.getByRole('alert')).first().waitFor({timeout:15000});
  assert(await canvas.isVisible(), await panel.innerText());
  const grid=panel.getByRole('table',{name:'动作帧表'});
  const cells=grid.locator('td button');
  assert.equal(await cells.count(),48);
  assert.equal(await cells.evaluateAll(nodes=>new Set(nodes.map(n=>n.querySelector('canvas').toDataURL())).size),48);
  await button('招呼 第 8 帧').click();
  assert.equal(await canvas.getAttribute('aria-label'),'招呼');
  const still=await canvas.evaluate(el=>el.toDataURL());
  await page.keyboard.press('ArrowRight');
  assert(await button('招呼 第 8 帧').evaluate(el=>el===document.activeElement));
  await page.keyboard.press('ArrowUp');
  assert.equal(await button('失落 第 8 帧').getAttribute('aria-pressed'),'true');
  assert(await button('失落 第 8 帧').evaluate(el=>el.matches(':focus-visible') && getComputedStyle(el).outlineStyle!=='none'));
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await button('逐帧预览 · 8 列 × 6 行').click();
  assert(await grid.isHidden());
  await button('逐帧预览 · 8 列 × 6 行').click();
  assert.equal(await canvas.evaluate(el=>el.toDataURL()),still);
  await button('播放').click();
  await page.waitForFunction(img=>document.querySelector('.pet-sheet canvas').toDataURL()!==img,still);
  await button('暂停').click();
  await button('完成 第 5 帧').click();
  for(const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({width,height});
    await page.locator('.conversation').evaluate(el=>el.style.width=(innerWidth-248)+'px');
    for(const theme of ['light','dark']) {
      await page.evaluate(t=>{document.documentElement.dataset.theme=t;document.querySelector('.app-shell').dataset.theme=t;},theme);
      await panel.evaluate(el=>el.scrollTop=el.scrollHeight);
      assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
      assert(await cells.evaluateAll(nodes=>nodes.every(n=>{
        const rect=n.getBoundingClientRect();
        return rect.width>=28 && rect.height>=28 && document.elementFromPoint(rect.right-4,rect.bottom-4)===n;
      })));
      assert(await grid.evaluate(el=>{
        const luminance=color=>color.match(/\d+/g).slice(0,3).reduce((sum,value,i)=>{
          const s=value/255;
          return sum+[.2126,.7152,.0722][i]*(s<=.04045?s/12.92:((s+.055)/1.055)**2.4);
        },.05);
        const contrast=(a,b)=>Math.max(a,b)/Math.min(a,b);
        const label=getComputedStyle(el.querySelector('th'));
        const active=getComputedStyle(el.querySelector('[data-current=true]'));
        return contrast(luminance(label.color),luminance(getComputedStyle(el.closest('.conversation')).backgroundColor))>=4.5 &&
          contrast(luminance(active.boxShadow),luminance(active.backgroundColor))>=3;
      }));
      await screenshot(panel,`${theme}-sprite-${width}.png`);
    }
  }
  await button('取消预览').click();
  await player.locator('img').waitFor();
  await choose('导入精灵图',await png('legacy'));
  await grid.waitFor();
  assert.equal(await cells.count(),24);
  await button('启用精灵图').click();
  await player.locator('canvas').waitFor();
  await overlay.reload();
  await player.locator('canvas').waitFor();
  await choose('导入精灵图',sheet);
  await button('招呼 第 8 帧').waitFor({timeout:15000});
  await button('取消预览').click();
  assert.equal(await cells.count(),24);
  await choose('导入精灵图',sheet);
  await button('替换并启用').click({timeout:15000});
  const action=async (event,label)=>{
    await page.evaluate(kind=>window.reportActivity(kind),event);
    await player.getByRole('img',{name:label}).waitFor();
  };
  await player.locator('canvas').waitFor();
  await action('working','工作');
  await overlay.waitForFunction(()=>{
    const img=document.querySelector('.pet-player canvas').toDataURL();
    window.firstFrame??=img;
    return img!==window.firstFrame;
  });
  await action('waitingOnApproval','等待');
  await action('turnCompleted','完成');
  await action('turnFailed','失落');
  await overlay.reload();
  await player.locator('canvas').waitFor();
  await choose('导入精灵图',Buffer.from('broken'));
  await panel.getByText('请选择 PNG 图片').waitFor();
  await overlay.evaluate(()=>{
    const decode=window.createImageBitmap;
    window.sheetReads=0;
    window.createImageBitmap=(...args)=>{window.sheetReads++;return decode(...args);};
  });
  await button('切回 GIF').click();
  await player.locator('img').waitFor();
  assert.equal(await overlay.evaluate(()=>window.sheetReads),0);
  assert.equal(await rules(),original);
  // Leave before IndexedDB can finish. The floating player must still get the committed image.
  await panel.evaluate(el=>{
    const click=label=>[...el.querySelectorAll('button')].find(b=>b.textContent===label).click();
    click('启用精灵图');
    click('返回会话');
  });
  await panel.waitFor({state:'detached'});
  await player.locator('canvas').waitFor();
  assert.equal(await overlay.evaluate(()=>window.sheetReads),1);
  await page.evaluate(()=>window.mount('main',-1));
  await panel.locator('.pet-sheet canvas').waitFor();
  await button('窗口内').click();
  await button('返回会话').click();
  await page.locator('.pet-player canvas').waitFor();
  await page.evaluate(()=>window.mount('main',1));
  await page.locator('.pet-docked canvas').waitFor();
  await page.evaluate(()=>window.mount('main',-1));
  await button('移除精灵图').click();
  await button('确认移除').click();
  await player.locator('img').waitFor();
  await button('GIF 表情').click();
  console.log('Sprite PNG generation, round-trip, bad frames, reactions, two windows and GIF restoration passed');
}
