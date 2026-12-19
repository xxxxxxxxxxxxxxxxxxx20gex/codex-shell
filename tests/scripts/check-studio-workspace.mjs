import { screenshot } from './screenshot.mjs';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

// Mount the complete frontend without a native Runtime; never send a task.
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const browser = await chromium.launch({ executablePath: process.argv[3] });
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  for (const [width, height] of [[1920,1080],[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1435}`);
    await page.evaluate(async () => {
      const { APP_VERSION } = await import(new URL('/src/appVersion.ts', location.origin).href);
      localStorage.setItem('xizhou.update-check', JSON.stringify({appVersion:APP_VERSION,checkedAt:Date.now(),version:'1.2.3'}));
    });
    await page.reload();
    await page.locator('.app-shell').waitFor();
    const nav = page.getByRole('navigation', { name: '主要操作' });
    const draft = page.getByRole('textbox', { name: '任务内容' });
    for (const theme of ['light','dark']) {
      await page.evaluate(t => { document.documentElement.dataset.theme=t; document.querySelector('.app-shell').dataset.theme=t; }, theme);
      for (const side of ['sidebar','inspector']) {
        const toggle = page.locator('.drawer-toggle-right');
        if (side === 'inspector') await toggle.click();
        const divider = page.locator(`.${side}-resizer`);
        await divider.waitFor({state:'visible'});
        const left = (await divider.boundingBox()).x;
        await divider.focus();
        await page.keyboard.press('ArrowRight');
        assert.equal((await divider.boundingBox()).x, left + 16);
        await page.keyboard.press('ArrowLeft');
        assert.equal((await divider.boundingBox()).x, left);
        const grip = await divider.boundingBox();
        const start = grip.x + grip.width - 2;
        const y = grip.y + grip.height / 2;
        await page.mouse.move(start,y);
        await page.mouse.down();
        await page.mouse.move(start+16,y);
        await page.mouse.up();
        assert.equal((await divider.boundingBox()).x,left+16);
        await divider.focus();
        await page.keyboard.press('ArrowLeft');
        assert.equal((await divider.boundingBox()).x,left);
        if (side === 'inspector') await (width < 1180 ? page.getByRole('button',{name:'收起功能区'}) : toggle).click();
      }
      await draft.fill('保留这份草稿');
      await page.getByRole('radio',{name:/直接开始/}).check();
      await page.getByRole('radio',{name:/直接开始/}).focus();
      await page.keyboard.press('ArrowRight');
      assert(await page.getByRole('radio',{name:/制定计划/}).isChecked());
      assert.match(await draft.getAttribute('placeholder'),/规划/);
      await page.getByRole('radio',{name:/设定目标/}).check();
      assert.match(await draft.getAttribute('placeholder'),/目标/);
      const skills = nav.getByRole('button',{name:'技能'});
      assert.equal(await page.getByRole('button',{name:'工作台',exact:true}).count(),0);
      const newRow = await nav.getByRole('button',{name:'新建对话'}).boundingBox();
      const skillRow = await skills.boundingBox();
      assert.equal(skillRow.x,newRow.x);
      assert(skillRow.y >= newRow.y + newRow.height);
      await skills.focus();
      await page.keyboard.press('Enter');
      assert.equal(await skills.getAttribute('aria-current'),'page');
      await page.getByPlaceholder('搜索技能').waitFor();
      await page.getByRole('button',{name:'返回会话'}).click();
      assert.equal(await skills.getAttribute('aria-current'),null);
      assert.equal(await draft.inputValue(),'保留这份草稿');
      const pet=nav.getByRole('button',{name:'桌宠'});
      const petRow=await pet.boundingBox();
      assert(petRow.y>=skillRow.y+skillRow.height && petRow.x===skillRow.x);
      await pet.click();
      await page.getByRole('region',{name:'桌宠管理'}).waitFor();
      assert.equal(await pet.getAttribute('aria-current'),'page');
      await page.getByRole('button',{name:'返回会话'}).click();
      assert.equal(await draft.inputValue(),'保留这份草稿');
      assert(await page.getByRole('radio',{name:/设定目标/}).isChecked());
      const cards = await page.locator('.workspace-modes').boundingBox();
      const input = await draft.boundingBox();
      assert(cards.x >= 0 && cards.x+cards.width <= width && cards.y+cards.height <= input.y);
      const composer = await page.locator('.composer').boundingBox();
      assert(Math.abs(cards.x + cards.width/2 - composer.x - composer.width/2) < 1);
      assert(composer.y - cards.y - cards.height <= 64 && composer.y + composer.height < height * .85);
      assert.equal(await page.locator('.context-usage').count(), 0);
      await draft.fill('/');
      const slashMenu = await page.locator('.slash-command-menu').boundingBox();
      assert(slashMenu.y >= 40 && slashMenu.y + slashMenu.height <= height);
      await page.keyboard.press('Escape');
      assert.equal(await draft.inputValue(), '/');
      assert.equal(await page.locator('.slash-command-menu').count(), 0);
      for (const label of await page.locator('.workspace-modes label').all()) {
        const box = await label.boundingBox(), icon = await label.locator('svg').boundingBox(), text = await label.locator('strong').boundingBox();
        assert(Math.abs((icon.x + text.x + text.width) / 2 - (box.x + box.width / 2)) < 1, 'mode icon and text must be centered as a group');
        assert(Math.abs(text.y + text.height / 2 - (box.y + box.height / 2)) < 1, 'mode label must be vertically centered');
      }
      await screenshot(page.locator('.conversation-empty'), `${theme}-${width}.png`);
      const settingsButton = page.getByRole('button',{name:'打开设置，有新版本'});
      assert(await settingsButton.locator('.update-notice').isVisible());
      assert(await settingsButton.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await settingsButton.click();
      const dialog = page.getByRole('dialog',{name:'设置'});
      await dialog.getByText('新版本 v1.2.3').waitFor();
      await dialog.getByRole('button',{name:'外观'}).click();
      await dialog.getByRole('radio',{name:/浅色/}).check();
      await dialog.getByRole('radio',{name:/浅色/}).focus();
      await page.keyboard.press('ArrowRight');
      assert(await dialog.getByRole('radio',{name:/深色/}).isChecked());
      assert.equal(await dialog.getByText('预览宽度').count(),0);
      const motion = dialog.getByRole('switch',{name:'界面动画'});
      assert.equal(await motion.getAttribute('aria-checked'),'true');
      await motion.press('Space');
      assert.equal(await motion.getAttribute('aria-checked'),'false');
      await page.keyboard.press('Escape');
      assert(!await dialog.count());
      assert(await settingsButton.evaluate(e=>e===document.activeElement));
      const mode = page.locator('.workspace-modes label').first();
      assert(await mode.evaluate(el=>parseFloat(getComputedStyle(el).transitionDuration)>0));
      for (const enabled of [false,true]) {
        await settingsButton.click();
        await dialog.getByRole('button',{name:'外观'}).click();
        assert.equal(await motion.getAttribute('aria-checked'),String(!enabled));
        await motion.click();
        await dialog.getByRole('button',{name:'保存',exact:true}).click();
        await dialog.waitFor({state:'detached'});
        assert.equal(await mode.evaluate(el=>parseFloat(getComputedStyle(el).transitionDuration)>0),enabled);
      }
      const pane = page.locator('.conversation');
      assert.equal(await pane.getAttribute('data-content-width'),'standard');
      const titleBar = page.locator('.window-titlebar');
      const trigger = titleBar.getByRole('button',{name:/^预览宽度：/});
      const menu = titleBar.getByRole('menu',{name:'预览宽度'});
      assert.equal(await pane.getByRole('button',{name:/^预览宽度：/}).count(),0);
      assert.equal(await trigger.innerText(),'预览宽度');
      const minimize = await titleBar.getByRole('button',{name:'最小化窗口'}).boundingBox();
      const entry = await trigger.boundingBox();
      const gap = minimize.x - entry.x - entry.width;
      assert(gap>=0 && gap<=12 && entry.y+entry.height/2===minimize.y+minimize.height/2);
      assert(await trigger.evaluate(el=>!el.closest('[data-tauri-drag-region]') && el.scrollWidth<=el.clientWidth));
      const dragPoints = [[entry.x+entry.width/2,entry.y/2], [entry.x+entry.width/2,entry.y+entry.height+entry.y/2]];
      if (gap>0) dragPoints.push([minimize.x-gap/2,entry.y+entry.height/2]);
      assert(await page.evaluate(points=>points.every(([x,y])=>document.elementFromPoint(x,y)?.hasAttribute('data-tauri-drag-region')),dragPoints), 'title-bar gaps must remain draggable');
      await pane.locator('.drawer-toggle-right').click();
      assert.deepEqual(await trigger.boundingBox(),entry);
      await trigger.click();
      await menu.getByRole('menuitemradio',{name:'标准'}).click();
      await (width < 1180 ? page.getByRole('button',{name:'收起功能区'}) : pane.locator('.drawer-toggle-right')).click();
      await trigger.focus();
      await page.keyboard.press('Enter');
      assert(await menu.getByRole('menuitemradio',{name:'标准',checked:true}).evaluate(el=>el===document.activeElement));
      await page.keyboard.press('ArrowUp');
      assert(await menu.getByRole('menuitemradio',{name:'铺满'}).evaluate(el=>el===document.activeElement));
      await page.keyboard.press('Escape');
      assert(await trigger.evaluate(el=>el===document.activeElement));
      await trigger.click();
      await page.keyboard.press('Tab');
      assert(!await menu.count());
      await trigger.click();
      await screenshot(page, `width-${theme}-${width}.png`);
      await page.mouse.click(4,4);
      assert(!await menu.count());
      assert.equal(await pane.getAttribute('data-content-width'),'standard');
      for (const [name,limit] of [['宽屏',1120],['铺满',Infinity],['标准',760]]) {
        await trigger.click();
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        await menu.waitFor({state:'detached'});
        assert.equal(await trigger.getAttribute('aria-label'),`预览宽度：${name}`);
        assert(await trigger.evaluate(el=>el===document.activeElement));
        const area = await pane.boundingBox();
        const box = await page.locator('.composer').boundingBox();
        assert.equal(box.width,Math.min(limit,area.width-80));
        for (const button of [skills,pet]) {
          await button.click();
          await trigger.click();
          await menu.getByRole('menuitemradio',{name,checked:true}).click();
          const content = await page.locator('.workspace-page-content').boundingBox();
          assert.equal(content.width,box.width);
          assert.equal(content.x,box.x);
          const scroll = page.locator('.workspace-page');
          assert.equal((await scroll.boundingBox()).width,area.width);
          assert(await scroll.evaluate(el=>el.scrollWidth<=el.clientWidth));
          await page.getByRole('button',{name:'返回会话'}).click();
        }
        assert.equal(await draft.inputValue(),'/');
      }
    }
    console.log(`${width}x${height}: mode, draft, navigation, appearance keyboard and focus passed`);
  }

} finally { await browser.close(); }
