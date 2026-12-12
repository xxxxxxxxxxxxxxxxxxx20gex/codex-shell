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
    if (width === 1440) {
      const samples = await page.evaluate(async () => {
        const moduleUrl = new URL('/src/features/layout/workspaceDogPaths.ts', location.origin).href;
        const { workspaceDogPaths } = await import(moduleUrl);
        const results = [];
        for (const [index, paths] of workspaceDogPaths.entries()) {
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="570">${paths.map(p => `<path d="${p.d}" fill="${p.fill}" transform="${p.transform}"/>`).join('')}</svg>`;
          const image = new Image();
          image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
          await image.decode();
          const canvas = document.createElement('canvas'); canvas.width = 420; canvas.height = 570;
          const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
          const points = index === 0 ? [[184,75],[94,105],[204,501],[50,345]] : [[254,201],[33,306],[73,471],[190,520]];
          results.push(points.map(([x,y]) => [...context.getImageData(x,y,1,1).data]));
        }
        return results;
      });
      const ink = [81,69,61,255];
      assert.deepEqual(samples, [[ink,ink,ink,ink],[[0,0,0,0],ink,ink,ink]], 'fill cleanup preserves ink and exposes the forehead gap');
    }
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
        const white = dogs.locator('.workspace-dog--white');
        await page.evaluate(() => { Math.random = () => 0; });
        await white.focus();
        await page.keyboard.press('Shift+Tab');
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
        await white.hover();
        await page.mouse.down();
        await dogs.locator('.dog-heart').waitFor();
        assert(await dogs.locator('[data-pet] .dog-eye').first().evaluate(el => new DOMMatrix(getComputedStyle(el).transform).d < .25));
        if (width === 1440 && reducedMotion === 'no-preference') {
          await page.waitForTimeout(500);
          await dogs.screenshot({ path: join(output, `pet-${theme}.png`) });
        }
        await page.mouse.up();
        assert.equal(await pose.getAttribute('data-motion'), 'catch');
        assert.equal(await dogs.locator('.dog-pose--white').getAttribute('data-motion'), 'send');
        assert.equal(await dogs.evaluate(el => el.querySelector('.dog-accent')?.getAttribute('data-accent')), 'heart');
        if (reducedMotion !== 'reduce') {
          assert(await pose.evaluate(el => {
            const reply = el.getAnimations().find(a => a.animationName === 'dog-catch');
            reply.pause(); reply.currentTime = 1200;
            return reply.effect.getTiming().delay > 0 && new DOMMatrix(getComputedStyle(el).transform).f < -20;
          }));
        }
        await page.locator('#workspace-welcome').click();
        assert.equal(await dogs.locator('[data-motion]').count(), 0);
        await beige.focus();
        await page.keyboard.press('Space');
        assert.equal(await pose.getAttribute('data-motion'), 'cuddle');
        for (const motion of ['cuddle','puzzle','dance','doze']) {
          if (motion !== 'cuddle') await beige.click();
          assert.equal(await pose.getAttribute('data-motion'), motion);
          if (reducedMotion === 'no-preference' && width === 1440) {
            await dogs.evaluate(el => el.getAnimations({subtree:true}).forEach(a => { a.pause(); a.currentTime = 720; }));
            await page.screenshot({clip:before, path: join(output, `${motion}-${theme}.png`)});
          }
        }
        await page.waitForFunction(() => !document.querySelector('[data-greeting]'));
        await white.click();
        assert.equal(await dogs.locator('.dog-pose--white').getAttribute('data-motion'), 'bounce');
        await beige.click();
        assert.equal(await pose.getAttribute('data-motion'), 'send');
        assert.equal(await dogs.locator('.dog-accent').getAttribute('data-reverse'), null);
        for (const motion of ['cuddle','puzzle','dance','doze']) {
          await white.click();
          assert.equal(await dogs.locator('.dog-pose--white').getAttribute('data-motion'), motion);
        }
        await page.keyboard.press('Escape');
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
