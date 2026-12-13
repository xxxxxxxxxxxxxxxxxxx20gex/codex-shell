import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const browser = await chromium.launch({ executablePath: process.argv[3] });
const output = await mkdtemp(join(tmpdir(), 'qizhou-dogs-'));
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const [width, height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1441}`);
    const dogs = page.locator('.workspace-dogs');
    await dogs.waitFor();
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => {
        document.documentElement.dataset.theme = theme;
        document.querySelector('.app-shell').dataset.theme = theme;
      }, theme);
      for (const reducedMotion of ['reduce', 'no-preference']) {
        await page.emulateMedia({ reducedMotion });
        const before = await dogs.boundingBox();
        assert.equal(before.width, 162);
        assert.equal(before.height, 123);
        const canvas = page.locator(`.workspace-dogs[data-reduced="${reducedMotion === 'reduce'}"] canvas`);
        await canvas.waitFor();
        const pixels = () => canvas.evaluate(el => el.toDataURL());
        const idle = await pixels();
        assert(idle.length > 8000);
        await page.waitForTimeout(200);
        assert.equal(idle === await pixels(), reducedMotion === 'reduce');
        const beige = dogs.getByRole('button', { name: '和米色小狗打招呼' });
        await page.mouse.move(before.x + before.width + 20, before.y + 30);
        await page.waitForTimeout(120);
        assert.notEqual(idle, await pixels());
        const white = dogs.locator('.workspace-dog--white');
        await page.evaluate(() => { Math.random = () => 0; });
        await white.focus();
        await page.keyboard.press('Shift+Tab');
        assert.equal(await beige.evaluate(el => getComputedStyle(el).outlineStyle), 'solid');
        await page.keyboard.press('Enter');
        assert.equal(await beige.getAttribute('data-greeting'), 'true');
        const pose = beige;
        assert.equal(await pose.getAttribute('data-motion'), 'hop');
        await page.keyboard.press('Escape');
        assert.equal(await beige.getAttribute('data-greeting'), null);
        await white.hover();
        await page.mouse.down();
        assert.equal(await white.getAttribute('data-pet'), 'true');
        if (width === 1440 && reducedMotion === 'no-preference') {
          await page.waitForTimeout(500);
          await dogs.screenshot({ path: join(output, `pet-${theme}.png`) });
        }
        await page.mouse.up();
        assert.equal(await pose.getAttribute('data-motion'), 'catch');
        assert.equal(await white.getAttribute('data-motion'), 'send');
        await page.locator('#workspace-welcome').click();
        assert.equal(await dogs.locator('[data-motion]').count(), 0);
        await beige.focus();
        await page.keyboard.press('Space');
        assert.equal(await pose.getAttribute('data-motion'), 'cuddle');
        for (const motion of ['cuddle','puzzle','dance','doze']) {
          if (motion !== 'cuddle') await beige.click();
          assert.equal(await pose.getAttribute('data-motion'), motion);
          if (reducedMotion === 'no-preference' && width === 1440) {
            await page.waitForTimeout(610);
            await page.screenshot({clip:before, path: join(output, `${motion}-${theme}.png`)});
          }
        }
        await page.waitForFunction(() => !document.querySelector('[data-greeting]'));
        await white.click();
        assert.equal(await white.getAttribute('data-motion'), 'bounce');
        await beige.click();
        assert.equal(await pose.getAttribute('data-motion'), 'send');
        assert.equal(await white.getAttribute('data-motion'), 'catch');
        for (const motion of ['cuddle','puzzle','dance','doze']) {
          await white.click();
          assert.equal(await white.getAttribute('data-motion'), motion);
        }
        await page.keyboard.press('Escape');
        await page.mouse.move(0, 0);
        assert.deepEqual(await dogs.boundingBox(), before);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await page.locator('#workspace-welcome').click();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.screenshot({ path: join(output, `${width}-${theme}.png`) });
      if (width === 1440) await page.locator('.conversation-empty').screenshot({ path: join(output, `preview-${theme}.png`) });
    }
    console.log(`${width}x${height}: themes, motion, pointer, keyboard, timeout and layout passed`);
  }
  assert.deepEqual(errors, []);
  console.log(`Screenshots: ${output}`);
} finally { await browser.close(); }
