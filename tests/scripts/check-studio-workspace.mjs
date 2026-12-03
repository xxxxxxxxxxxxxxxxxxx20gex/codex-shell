import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Mount the complete frontend without a native Runtime; never send a task.
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const browser = await chromium.launch({ executablePath: process.argv[3] });
const output = await mkdtemp(join(tmpdir(), 'cs-studio-'));
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  for (const [width, height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1435}`);
    const nav = page.getByRole('navigation', { name: '工作区导航' });
    const draft = page.getByRole('textbox', { name: '任务内容' });
    for (const theme of ['light','dark']) {
      await page.evaluate(t => { document.documentElement.dataset.theme=t; document.querySelector('.app-shell').dataset.theme=t; }, theme);
      await draft.fill('保留这份草稿');
      await page.getByRole('radio',{name:/直接开始/}).check();
      await page.getByRole('radio',{name:/直接开始/}).focus();
      await page.keyboard.press('ArrowRight');
      assert(await page.getByRole('radio',{name:/制定计划/}).isChecked());
      assert.match(await draft.getAttribute('placeholder'),/规划/);
      await page.getByRole('radio',{name:/设定目标/}).check();
      assert.match(await draft.getAttribute('placeholder'),/目标/);
      await nav.getByRole('button',{name:'技能'}).click();
      await page.getByPlaceholder('搜索技能').waitFor();
      await nav.getByRole('button',{name:'工作台'}).click();
      assert.equal(await draft.inputValue(),'保留这份草稿');
      assert(await page.getByRole('radio',{name:/设定目标/}).isChecked());
      const cards = await page.locator('.workspace-modes').boundingBox();
      const input = await draft.boundingBox();
      assert(cards.x >= 0 && cards.x+cards.width <= width && cards.y+cards.height <= input.y);
      await page.locator('.conversation-empty').screenshot({path:join(output,`${theme}-${width}.png`)});
      await page.getByRole('button',{name:'打开设置'}).click();
      const dialog = page.getByRole('dialog',{name:'设置'});
      await dialog.getByRole('button',{name:'外观'}).click();
      await dialog.getByRole('radio',{name:/浅色/}).check();
      await dialog.getByRole('radio',{name:/浅色/}).focus();
      await page.keyboard.press('ArrowRight');
      assert(await dialog.getByRole('radio',{name:/深色/}).isChecked());
      await page.keyboard.press('Escape');
      assert(!await dialog.count());
      assert(await page.getByRole('button',{name:'打开设置'}).evaluate(e=>e===document.activeElement));
    }
    console.log(`${width}x${height}: mode, draft, navigation, appearance keyboard and focus passed`);
  }
  console.log(`Screenshots: ${output}`);
} finally { await browser.close(); }
