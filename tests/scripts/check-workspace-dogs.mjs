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
        assert.equal(await dogs.locator('.dog-body').first().evaluate(el => getComputedStyle(el).animationName), reducedMotion === 'reduce' ? 'none' : 'dog-breathe');
        const beige = dogs.getByRole('button', { name: '和米色小狗打招呼' });
        await page.mouse.move(before.x + before.width + 20, before.y + 30);
        assert(parseFloat(await dogs.evaluate(el => el.style.getPropertyValue('--dog-look'))) > 0);
        await page.waitForFunction(() => {
          const pose = document.querySelector('.dog-pose');
          const matrix = new DOMMatrix(getComputedStyle(pose).transform);
          return Math.abs(matrix.b) > .06;
        });
        await beige.focus();
        assert.equal(await beige.evaluate(el => getComputedStyle(el).outlineStyle), 'solid');
        await page.keyboard.press('Enter');
        assert.equal(await beige.getAttribute('data-greeting'), 'true');
        const pose = dogs.locator('.dog-pose').first();
        assert.equal(await pose.getAttribute('data-greeting'), 'true');
        assert.equal(await pose.evaluate(el => getComputedStyle(el).animationName), reducedMotion === 'reduce' ? 'none' : 'dog-greet');
        if (reducedMotion === 'reduce') {
          assert(await pose.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).b < -.06));
        } else {
          await pose.evaluate(el => {
            const animation = el.getAnimations().find(a => a.animationName === 'dog-greet');
            animation.pause(); animation.currentTime = 315;
          });
          assert(await pose.evaluate(el => Math.abs(new DOMMatrix(getComputedStyle(el).transform).f) > 10));
        }
        await page.keyboard.press('Escape');
        assert.equal(await beige.getAttribute('data-greeting'), null);
        await page.keyboard.press('Space');
        await page.waitForFunction(() => !document.querySelector('[data-greeting]'));
        await page.mouse.move(0, 0);
        assert.equal(await dogs.evaluate(el => el.style.getPropertyValue('--dog-look')), '0deg');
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
