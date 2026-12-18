import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { screenshot } from './screenshot.mjs';

// Check the real bundled drawings with the same WebCodecs and IPC reader as
// the player. Do not keep every decoded RGBA page alive just for verification.
async function verifyPages(page) {
  const result = await page.evaluate(async () => {
    const { pages, baseSources, frameLeft } = await import('../../src/features/desktopPet/dogAtlas.ts');
    const { decodeGifs } = await import('../../src/features/desktopPet/gifSprite.ts');
    const { gifBlob } = await import('../../src/features/desktopPet/PetImage.tsx');
    const { curated } = await import('../../src/features/desktopPet/petCatalog.ts');
    const used = new Set(baseSources.map(name => `小白/${name}`));
    let frames = 0;
    for (const poses of Object.values(pages)) {
      const tags = poses.map(p => p.tag);
      const files = await Promise.all(tags.map(gifBlob));
      const sheet = await decodeGifs(files, new AbortController().signal, tags);
      const ctx = sheet.canvas.getContext('2d');
      let index = 0;
      for (const [i, pose] of poses.entries()) {
        used.add(pose.tag);
        const left = frameLeft(pose);
        for (const delay of sheet.tracks[i].delays) {
          if (!(delay > 0)) throw Error(pose.tag);
          const pixels = ctx.getImageData(index % 8 * 256 + 8, Math.floor(index / 8) * 256 + 8, 240, 240).data;
          for (let n = 3; n < pixels.length; n += 4) {
            if (pixels[n] < 16) continue;
            const x = left + (n >> 2) % 240 * pose.scale;
            const y = 209 + (Math.floor(n / 960) - pose.y) * pose.scale;
            if (x < 0 || x >= 255 || y < 0 || y >= 255) throw Error(`Clipped: ${pose.tag} ${x}, ${y}`);
          }
          index++;
        }
      }
      if (index > 64) throw Error(`Oversize page: ${tags}`);
      frames += index;
      sheet.canvas.width = 0;
    }
    return { frames, missing: [...curated].filter(tag => !used.has(tag)), count: used.size };
  });
  assert.deepEqual(result.missing, []);
  assert.equal(result.count, 72);
  assert.equal(result.frames, 816);
  console.log(`Verified ${result.count} sources and ${result.frames} extension frames, including registration and page bounds`);
}

export async function checkFriends(page, panel, button, choose, player) {
  const packs = button('素材包');
  await packs.press('Enter');
  await panel.getByRole('menuitem',{name:'双狗联动'}).press('Enter');
  const showing = name => panel.locator(`.pet-sheet canvas[aria-label="${name}"][aria-busy="false"]`).waitFor({timeout:8000});
  await showing('工作');
  const categories = panel.getByRole('group',{name:'动作分类'});
  const cast = name => categories.getByRole('button',{name:new RegExp('^'+name)});
  const actions = panel.locator('.pet-pose-groups button');
  assert.deepEqual(await categories.locator('button span').allTextContents(),['13','18','23','24']);
  assert.equal(await panel.getByText(/内置素材|示例链|PNG 第/).count(),0);
  for (const name of ['思考','一起读书','写字','击掌']) await showing(name);
  await button('打个盹').click();
  for (const name of ['工作','犯困','睡觉']) await showing(name);
  await button('来贴贴').click();
  await showing('挥手');
  await showing('跑来抱抱');
  await button('查看第 3 步：蹭蹭').press('Enter');
  await showing('蹭蹭');
  assert.equal(await cast('双狗').getAttribute('aria-pressed'),'true');
  assert.equal(await actions.count(),24);
  assert(!(await actions.allTextContents()).includes('探出头'));
  assert.equal(await panel.locator('.pet-frame-preview').getByText(/\.gif/).count(),0);
  await cast('小黄').press('Enter');
  const labels = await actions.allTextContents();
  assert.equal(labels.length, 23);
  assert(!labels.includes('看看') && !labels.includes('翘脚脚'));
  await button('晃脚脚').click();
  await showing('晃脚脚');
  await panel.getByText('小黄 · 晃脚脚', {exact:true}).waitFor();
  await cast('小白').click();
  assert.equal(await actions.count(),18);
  await button('晃脚脚').click();
  await showing('晃脚脚');
  await panel.getByText('小白 · 晃脚脚', {exact:true}).waitFor();
  await button('盖被子').click();
  await showing('盖被子');
  await cast('基础').click();
  await button('新建').press('Enter');
  await panel.getByRole('button',{name:'素材包',disabled:true}).waitFor({timeout:2000});
  assert.equal(await cast('基础').getAttribute('aria-pressed'),'true');
  const name = panel.getByLabel('动作链名称');
  assert(await name.evaluate(el => document.activeElement === el));
  await name.fill('午后');
  assert(await button('保存').isDisabled());
  await button('伸懒腰').click();
  await cast('双狗').click();
  await button('击掌').click();
  await button('击掌').click();
  await button('前移一步').click();
  await button('前移一步').click();
  await button('查看第 1 步：击掌').waitFor();
  await button('后移一步').click();
  await button('移除这一步').click();
  await button('试播').click();
  await showing('伸懒腰');
  await showing('击掌');
  await button('保存').click();
  assert(await button('午后').evaluate(el=>document.activeElement===el));
  await button('编辑').click();
  await name.fill('一起工作');
  await button('保存').click();
  await panel.getByText(/名称已使用/).waitFor();
  await name.press('Escape');
  await button('午后').waitFor();
  await button('动作连播').click();
  for (const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({width,height});
    await page.locator('.conversation').evaluate(el=>el.style.width=(innerWidth-248)+'px');
    for (const theme of ['light','dark']) {
      await page.evaluate(t=>{document.documentElement.dataset.theme=t;document.querySelector('.app-shell').dataset.theme=t;},theme);
      await panel.evaluate(el=>el.scrollTop=el.scrollHeight);
      assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
      assert(await panel.locator('.pet-frame-layout').evaluate(layout=>{
        const box = selector=>layout.querySelector(selector).getBoundingClientRect();
        const preview = box('.pet-sheet'), tools = box('.pet-chain-tools');
        const scenes = box('.pet-sequences'), steps = box('.pet-chain'), library = box('.pet-categories');
        return preview.right<=scenes.left && box('.pet-sheet-title').bottom<=box('canvas').top &&
          tools.height<=28 && tools.bottom<=scenes.top && scenes.bottom<=steps.top && steps.bottom<library.top &&
          library.bottom<=box('.pet-pose-groups').top && box('.pet-transport').right<=preview.right;
      }),`Overlapping sprite controls at ${width} / ${theme}`);
      assert(await cast('小白').evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.height>=28 && document.elementFromPoint(r.left+5,r.top+8)===el;
      }));
      await screenshot(panel,`${theme}-friends-${width}.png`);
    }
  }
  await button('停止连播').click();
  await verifyPages(page);
  const pending = page.waitForEvent('download');
  await button('导出 PNG').click();
  const file = await readFile(await (await pending).path());
  assert(file.includes('friends-v1'));
  await button('取消预览').click();
  await choose('导入精灵图', file);
  await categories.waitFor();
  await button('午后').click();
  await button('查看第 2 步：击掌').press('Enter');
  await button('编辑').click();
  await button('删除动作链').click();
  await button('取消删除').click();
  await button('删除动作链').click();
  await button('确认删除').click();
  assert.equal(await button('午后').count(),0);
  await button('启用精灵图').click();
  const seen = name => player.locator(`canvas[aria-label="${name}"][aria-busy="false"]`).waitFor({timeout:8000});
  const send = kind => page.evaluate(event=>window.reportActivity(event),kind);
  await player.locator('canvas').waitFor();
  await send('working'); await seen('工作');
  await send('considering'); await seen('思考');
  await send('producing'); await seen('工作');
  await player.press('Enter'); await seen('探头'); await seen('回应');
  await send('working'); await seen('工作');
  await send('idle'); await seen('待机');
  await button('移除精灵图').click();
  await button('确认移除').click();
  await player.locator('img').waitFor();
}
