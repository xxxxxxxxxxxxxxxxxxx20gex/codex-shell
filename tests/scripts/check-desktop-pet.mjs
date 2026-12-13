import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const output = await mkdtemp(join(tmpdir(), 'xizhou-pet-'));
const dir = process.argv[5];
const clips = dir ? await Promise.all((await readdir(dir)).filter(n => /\.gif$/i.test(n))
  .sort((a,b) => Number(b === 'sleep.gif') - Number(a === 'sleep.gif')).slice(0,32)
  .map(async n => `data:image/gif;base64,${(await readFile(join(dir,n))).toString('base64')}`)) : [
  'data:image/gif;base64,R0lGODlhAgACAIEAAAAA/wAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAEgAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQBEgABACwAAAAAAgACAIH///8AAAAAAAAAAAAIBgABCAQQEAA7',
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
    await import('/src/features/preferences/PreferencesPanel.css');
    const {EmptyWorkspace}=await import('/src/features/layout/EmptyWorkspace.tsx');
    const {PluginHost,pluginSettings}=await import('/src/plugins/registry.tsx');
    const PetSettings=pluginSettings.find(p=>p.id==='pet').Panel;
    window.isTauri=true;
    window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:()=>{window.destroyed=null;}};
    window.__TAURI_INTERNALS__={
      transformCallback:fn=>{window.destroyed=fn;return 1;},
      invoke:async (cmd,args)=>{
        if(cmd==='desktop_pet_clips') return window.clips;
        if(cmd==='desktop_pet_count') return window.clips.length;
        if(cmd==='plugin:event|listen') return 1;
        if(cmd==='set_desktop_pet' && !args.visible) window.destroyed?.();
        return null;
      },
    };
    const root=ReactDOM.createRoot(document.getElementById('root')), h=React.createElement;
    window.mount=label=>root.render(h(React.StrictMode,null,h(PluginHost,{label},
      h('div',{className:'app-shell',style:{display:'block'}},h(EmptyWorkspace),
        h('aside',{style:{position:'fixed',bottom:0,width:'100%'}},h(PetSettings))))));
    window.mount('main');
    </script>` }));
  await page.addInitScript(data => { window.clips = data; }, clips);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1441}/pet-test`);
  const pet = page.locator('.pet-player');
  await pet.waitFor();
  async function assertPlaying() {
    const image = pet.locator('img');
    assert.equal(await image.count(), 1, 'visible pet must play the GIF even under reduced motion');
    await image.evaluate(el => el.decode());
    const first = await image.screenshot();
    for (let attempt = 0; attempt < 12; attempt++) {
      await page.waitForTimeout(95);
      if (!first.equals(await image.screenshot())) return;
    }
    assert.fail('rendered GIF stayed on a single frame');
  }
  await assertPlaying();
  await page.evaluate(async () => {
    for (const clip of window.clips) { const image = new Image(); image.src = clip; await image.decode(); }
  });
  for (const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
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
      await img.evaluate(el => el.decode());
      assert.equal(await pet.locator('canvas').count(),0);
      assert.deepEqual(await pet.boundingBox(),before);
      await page.getByText('桌面悬浮').click();
      await pet.waitFor({state:'detached'});
      await page.getByText('窗口内').click();
      await pet.waitFor();
    }
  }
  await page.getByText('桌面悬浮').click();
  await pet.waitFor({state:'detached'});
  await page.evaluate(()=>window.destroyed());
  await page.getByRole('button',{name:'关闭',pressed:true}).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('xizhou.desktop-pet')),'off');
  await page.getByText('桌面悬浮').click();
  await page.getByRole('button',{name:'桌面悬浮',pressed:true}).waitFor();
  await page.evaluate(() => window.mount('desktop-pet'));
  await page.locator('.pet-overlay img').waitFor();
  assert.equal(await page.locator('.app-shell').count(),0);
  await assertPlaying();
  await pet.focus();
  const initial = await pet.locator('img').getAttribute('src');
  await page.keyboard.press('Enter');
  assert.notEqual(await pet.locator('img').getAttribute('src'),initial);
  assert.deepEqual(errors,[]);
  console.log(`${clips.length} GIFs decoded, inline and floating frames changed under reduced motion, four sizes and two themes passed: ${output}`);
} finally { await browser.close(); }
