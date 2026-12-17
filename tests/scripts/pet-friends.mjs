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
        for (const [frame, delay] of sheet.tracks[i].delays.entries()) {
          if (!(delay > 0)) throw Error(pose.tag);
          const left = frameLeft(pose, frame);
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
  assert.equal(result.count, 73);
  assert.equal(result.frames, 825);
  console.log(`Verified ${result.count} sources and ${result.frames} extension frames, including registration and page bounds`);
}

export async function checkFriends(page, panel, button, choose, player) {
  await button('试用双狗联动').press('Enter');
  const showing = name => panel.locator(`.pet-sheet canvas[aria-label="${name}"][aria-busy="false"]`).waitFor({timeout:8000});
  await showing('工作');
  const select = panel.getByLabel('试播扩展动作');
  assert.equal(await select.locator('optgroup option').count(),66);
  const yellow = select.locator('optgroup[label="小黄"] option');
  const labels = await yellow.allTextContents();
  assert.equal(labels.length, 23);
  assert(!labels.includes('看看') && !labels.includes('翘脚脚'));
  for (const name of ['思考','一起读书','写字','击掌']) await showing(name);
  await button('打个盹').click();
  for (const name of ['工作','犯困','睡觉']) await showing(name);
  await button('来贴贴').click();
  await showing('挥手');
  await showing('跑来抱抱');
  await select.selectOption({value: await yellow.filter({hasText:'晃脚脚'}).getAttribute('value')});
  await showing('晃脚脚');
  await panel.getByText('小黄 · 晃脚脚', {exact:true}).waitFor();
  await select.selectOption({label:'盖被子'});
  await showing('盖被子');
  await button('动作连播').click();
  for (const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({width,height});
    await page.locator('.conversation').evaluate(el=>el.style.width=(innerWidth-248)+'px');
    for (const theme of ['light','dark']) {
      await page.evaluate(t=>{document.documentElement.dataset.theme=t;document.querySelector('.app-shell').dataset.theme=t;},theme);
      await panel.evaluate(el=>el.scrollTop=el.scrollHeight);
      assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
      assert(await select.evaluate(el=>{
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
  await select.waitFor();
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
