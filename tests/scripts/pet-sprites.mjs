import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { screenshot } from './screenshot.mjs';

export async function checkSprites(page,overlay) {
  const panel=page.locator('.pet-page');
  const player=overlay.locator('.pet-player');
  const rules=()=>page.evaluate(()=>localStorage.getItem('xizhou.desktop-pet.rules.local'));
  const original=await rules();
  const button=name=>panel.getByRole('button',{name,exact:true});
  const png=async mode=>Buffer.from(await page.evaluate(kind=>{
    const c=document.createElement('canvas');
    c.width=kind==='empty'?2048:kind==='legacy'?1024:320;
    c.height=c.width===320?320:1536;
    const ctx=c.getContext('2d');
    ctx.fillStyle='#45809f';
    if(kind==='opaque')ctx.fillRect(0,0,320,320);
    for(let y=0;y+256<=c.height;y+=256)for(let x=0;x+256<=c.width;x+=256){
      if(kind==='empty'&&x===1792&&y===1280)continue;
      ctx.fillRect(x+50,y+50,120,120);
    }
    return c.toDataURL().split(',')[1];
  },mode),'base64');
  async function choose(name,buffer) {
    const pending=page.waitForEvent('filechooser');
    await button(name).click();
    await (await pending).setFiles({name:'pet.png',mimeType:'image/png',buffer});
  }
  await button('精灵图 · AI 制作').press('Enter');
  await panel.getByLabel('制作方式').selectOption({label:'逐帧绘制 · 48 格'});
  await panel.getByLabel('角色描述').fill('戴橘色围巾的灰蓝小海豹');
  await button('复制制作指令').click();
  await panel.getByText(/已复制，返回会话/).waitFor();
  await choose('从立绘生成',await png('opaque'));
  await panel.getByText(/缺少透明背景/).waitFor();
  await choose('导入精灵图',await png('empty'));
  await panel.getByText(/第 6 行第 8 格为空/).waitFor();
  await choose('从立绘生成',await png('portrait'));
  const canvas=panel.locator('.pet-sheet canvas');
  await canvas.waitFor();
  await button('GIF 表情').click();
  await button('精灵图 · AI 制作').click();
  await canvas.waitFor();
  assert.equal(await panel.getByLabel('角色描述').inputValue(),'戴橘色围巾的灰蓝小海豹');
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
  await button('取消预览').click();
  await canvas.waitFor({state:'detached'});
  await button('试用小海豹').click();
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
  await button('切回 GIF').click();
  await player.locator('img').waitFor();
  assert.equal(await rules(),original);
  await button('启用精灵图').click();
  await player.locator('canvas').waitFor();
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
