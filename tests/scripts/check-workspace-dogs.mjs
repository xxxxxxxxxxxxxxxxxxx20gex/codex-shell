import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const output = await mkdtemp(join(tmpdir(), 'xizhou-pet-'));
const dir = process.argv[5];
const clips = dir ? await Promise.all((await readdir(dir)).filter(n => /\.gif$/i.test(n)).slice(0,32)
  .map(async n => `data:image/gif;base64,${(await readFile(join(dir,n))).toString('base64')}`)) : [
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUQAOw==',
];
assert(clips.length >= 2);
const browser = await chromium.launch({ executablePath: process.argv[3] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/pet-test', route => route.fulfill({ contentType:'text/html', body:`
    <!doctype html><meta charset="utf-8"><div id="root"></div><script type="module">
    import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
    window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
    const {default:React}=await import('/node_modules/.vite/deps/react.js');
    const {default:ReactDOM}=await import('/node_modules/.vite/deps/react-dom_client.js');
    await import('/src/styles/tokens.css'); await import('/src/App.css');
    const {EmptyWorkspace}=await import('/src/features/layout/EmptyWorkspace.tsx');
    const {startPet,PetSettings}=await import('/src/features/desktopPet/DesktopPet.tsx');
    window.isTauri=true; window.__TAURI_INTERNALS__={invoke:async cmd=>cmd==='desktop_pet_clips'?window.clips:null};
    await startPet(false);
    ReactDOM.createRoot(document.getElementById('root')).render(React.createElement('div',{className:'app-shell',style:{display:'block'}},React.createElement(EmptyWorkspace), React.createElement(PetSettings)));
    </script>` }));
  await page.addInitScript(data => { window.clips = data; }, clips);
  await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1441}/pet-test`);
  const pet = page.locator('.pet-player');
  await pet.waitFor();
  await page.evaluate(async () => {
    for (const clip of window.clips) { const image = new Image(); image.src = clip; await image.decode(); }
  });
  for (const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({width,height});
    for (const theme of ['light','dark']) {
      await page.evaluate(t => { document.documentElement.dataset.theme=t; document.querySelector('.app-shell').dataset.theme=t; },theme);
      await page.emulateMedia({reducedMotion:'no-preference'});
      const img = pet.locator('img');
      await img.waitFor();
      const before = await pet.boundingBox();
      const src = await img.getAttribute('src');
      await pet.click();
      assert.notEqual(await img.getAttribute('src'),src);
      await img.evaluate(el => el.decode());
      if (width===1440) await pet.screenshot({path:join(output,`${theme}.png`)});
      await page.keyboard.press('Space');
      await page.emulateMedia({reducedMotion:'reduce'});
      await pet.locator('canvas').waitFor();
      assert.deepEqual(await pet.boundingBox(),before);
      await page.getByText('桌面悬浮').click();
      await pet.waitFor({state:'detached'});
      await page.getByText('窗口内').click();
      await pet.waitFor();
    }
  }
  assert.deepEqual(errors,[]);
  console.log(`${clips.length} GIFs decoded, four sizes and two themes passed: ${output}`);
} finally { await browser.close(); }
