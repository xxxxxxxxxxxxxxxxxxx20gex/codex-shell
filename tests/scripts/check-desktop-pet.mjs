import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const output = await mkdtemp(join(tmpdir(), 'xizhou-pet-'));
const dir = process.argv[5];
const names = dir ? (await readdir(dir)).filter(n => /\.gif$/i.test(n))
  .sort((a,b) => Number(b === 'sleep.gif') - Number(a === 'sleep.gif')).slice(0,32) : ['sleep.gif','jump.gif'];
const clips = dir ? await Promise.all(names.map(async n => `data:image/gif;base64,${(await readFile(join(dir,n))).toString('base64')}`)) : [
  'data:image/gif;base64,R0lGODlhAgACAIEAAAAA/wAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAEgAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQBEgABACwAAAAAAgACAIH///8AAAAAAAAAAAAIBgABCAQQEAA7',
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUQAOw==',
];
assert(clips.length >= 2);
const browser = await chromium.launch({ executablePath: process.argv[3] });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await context.route('**/pet-test', route => route.fulfill({ contentType:'text/html', body:`
    <!doctype html><meta charset="utf-8"><div id="root"></div><script type="module">
    import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
    window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
    const {default:React}=await import('/node_modules/.vite/deps/react.js');
    const {default:ReactDOM}=await import('/node_modules/.vite/deps/react-dom_client.js');
    await import('/src/styles/tokens.css'); await import('/src/App.css');
    await import('/src/features/preferences/PreferencesPanel.css');
    const {EmptyWorkspace}=await import('/src/features/layout/EmptyWorkspace.tsx');
    const {ConversationTimeline}=await import('/src/features/threads/ConversationTimeline.tsx');
    const {PluginHost,WorkspacePlugins,pluginPages}=await import('/src/plugins/registry.tsx');
    const {reportActivity}=await import('/src/plugins/workspaceActivity.ts');
    window.reportActivity=reportActivity;
    const PetSettings=pluginPages.find(p=>p.id==='pet').Panel;
    window.isTauri=true;
    window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:()=>{window.destroyed=null;}};
    window.__TAURI_INTERNALS__={
      transformCallback:fn=>{window.destroyed=fn;return 1;},
      invoke:async (cmd,args)=>{
        if(cmd==='desktop_pet_clips') return args.custom ? window.custom ?? [] : window.clips;
        if(cmd==='save_desktop_pet_pack') { window.custom=args.clips;return; }
        if(cmd==='desktop_pet_count') return window.clips.length;
        if(cmd==='plugin:event|listen') return 1;
        if(cmd==='set_desktop_pet' && !args.visible) window.destroyed?.();
        return null;
      },
    };
    const root=ReactDOM.createRoot(document.getElementById('root')), h=React.createElement;
    const turns=Array.from({length:36},(_,i)=>({id:'t'+i,status:'completed',itemsView:'full',error:null,
      items:[{id:'u'+i,type:'userMessage',content:[{type:'text',text:'你好',text_elements:[]}]}]}));
    window.mount=(label,count=0)=>root.render(h(React.StrictMode,null,h(PluginHost,{label},
      h('div',{className:'app-shell',style:{display:'block'}},count===-1 ?
        h('section',{className:'conversation panel'}, h('header',{className:'conversation-header'},'桌宠'),
          h(PetSettings,{onClose:()=>window.mount('main'),readLastReply:()=>''})) : count ?
        h('section',{className:'conversation panel'}, h('header',{className:'conversation-header'},'你好'),
          h(ConversationTimeline,{turns:turns.slice(0,count),running:false}),h(WorkspacePlugins),
          h('div',{className:'composer-wrap'},h('div',{className:'composer'},h('textarea',{placeholder:'描述任务'}),h('div',{className:'composer-toolbar'})))) :
        h(EmptyWorkspace)))));
    window.mount(location.hash==='#floating'?'desktop-pet':'main');
    </script>` }));
  await context.addInitScript(data => { window.clips = data; }, clips.map((src,i)=>({name:names[i].slice(0,-4),src})));
  page.setDefaultTimeout(6000);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1441}/pet-test`);
  const pet = page.locator('.pet-player');
  await pet.waitFor();
  async function assertPlaying(player = pet) {
    const image = player.locator('img');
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
  const send = clips[names.indexOf('send.gif')];
  if (send) {
    await page.evaluate(()=>window.reportActivity('messageAccepted'));
    await page.waitForFunction(src=>document.querySelector('.pet-player img')?.src===src, send);
    await page.evaluate(()=>window.mount('main',1));
    await page.locator('.conversation > .pet-player img').waitFor();
    assert.equal(await pet.locator('img').getAttribute('src'), send);
    await page.evaluate(()=>window.mount('main'));
    await page.locator('.conversation-empty .pet-player').waitFor();
  }
  await page.evaluate(async () => {
    for (const clip of window.clips) { const image = new Image(); image.src = clip.src; await image.decode(); }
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
      await page.evaluate(() => window.mount('main',1));
      await page.locator('.conversation > .pet-player img').waitFor();
      assert.equal(await pet.count(),1);
      const conversation = page.locator('.conversation');
      for (const panels of [0, width>=1180 ? 536 : 248]) {
        const {dock,input}=await conversation.evaluate(async (el,n)=>{
          el.style.width=(innerWidth-n)+'px';
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          const rect=selector=>el.querySelector(selector).getBoundingClientRect().toJSON();
          return {dock:rect('.pet-player'),input:rect('.composer')};
        },panels);
        assert(dock.x>=8 && dock.width>=28 && dock.x+dock.width<=input.x-4, JSON.stringify({dock,input}));
        assert(dock.y+dock.height<=input.y+input.height && dock.y+dock.height>input.y);
        await pet.click();
        const current=await img.getAttribute('src');
        await page.keyboard.press('Enter');
        assert.notEqual(await img.getAttribute('src'),current);
        if (width===1440) {
          await page.locator('textarea').focus();
          await conversation.screenshot({path:join(output,`${theme}-chat-${panels}.png`)});
        }
      }
      const dock=await pet.boundingBox();
      await page.evaluate(()=>window.mount('main',36));
      const rail=page.locator('.user-message-navigation');
      await rail.waitFor();
      await page.locator('.timeline').evaluate(el=>{el.scrollTop=0;});
      await page.locator('textarea').evaluate(el=>el.style.height='320px');
      assert.deepEqual(await pet.boundingBox(),dock);
      const nav=await rail.boundingBox();
      assert(nav.y+nav.height<=dock.y || nav.x+nav.width<=dock.x);
      await page.evaluate(()=>window.mount('main',-1));
      const panel=page.locator('.pet-page');
      await panel.waitFor();
      await page.locator('.conversation').evaluate(el=>el.style.width=(innerWidth-(innerWidth>=1180?536:248))+'px');
      assert.equal(await panel.locator('.pet-gallery button').count(),clips.length);
      const choices=panel.locator('.pet-gallery button');
      assert(await choices.evaluateAll(items=>items.every(item=>item.scrollHeight<=item.clientHeight && item.querySelector('span').clientHeight>=16)));
      const initial=panel.locator('.pet-gallery button[aria-pressed=true]');
      const title=await initial.getAttribute('title');
      await choices.nth(1).click();
      assert.equal(await panel.locator('.pet-preview img').getAttribute('src'),clips[1]);
      await choices.nth(names.indexOf(title+'.gif')).click();
      await panel.getByText('AI 编辑规则').click();
      assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await panel.getByText('AI 编辑规则').click();
      await panel.getByText('添加时段').click();
      const lastSlot=panel.locator('.pet-slot').last();
      await lastSlot.locator('select').selectOption({index:1});
      await lastSlot.getByRole('button').click();
      const toggle=panel.getByRole('switch');
      await toggle.focus();
      await page.keyboard.press('Space');
      assert.equal(await panel.locator('.pet-slot').count(),0);
      await page.keyboard.press('Space');
      await panel.evaluate(el=>el.scrollTop=0);
      await page.screenshot({path:join(output,`${theme}-page-${width}.png`)});
      await page.getByText('桌面悬浮').click();
      await page.getByRole('button',{name:'桌面悬浮',pressed:true}).waitFor();
      await page.getByText('窗口内').click();
      await page.getByRole('button',{name:'窗口内',pressed:true}).waitFor();
      await page.getByText('返回会话').click();
      await page.locator('.conversation-empty .pet-player').waitFor();
      assert.deepEqual(await pet.boundingBox(),before);
    }
  }
  await page.evaluate(()=>window.mount('main',-1));
  page.on('dialog',d=>d.accept());
  const files=page.locator('input[type=file]');
  await files.setInputFiles({name:'invalid.gif',mimeType:'image/gif',buffer:Buffer.from('not an actual gif file')});
  await page.getByRole('alert').waitFor();
  assert.equal(await page.evaluate(()=>window.custom),undefined);
  await files.setInputFiles({name:'自选.gif',mimeType:'image/gif',buffer:Buffer.from(clips[0].split(',')[1],'base64')});
  await page.getByRole('button',{name:'自选',exact:true}).waitFor();
  await page.getByRole('spinbutton').fill('120');
  await page.getByText('应用规则').click();
  await page.getByRole('button',{name:'原始',exact:true}).click();
  await page.getByRole('button',{name:'原始',pressed:true}).waitFor();
  assert.equal(await page.getByRole('spinbutton').inputValue(),'60');
  await page.getByRole('button',{name:'自定义',exact:true}).click();
  await page.getByRole('button',{name:'自定义',pressed:true}).waitFor();
  assert.equal(await page.getByRole('spinbutton').inputValue(),'120');
  await page.getByRole('button',{name:'原始',exact:true}).click();
  await page.getByRole('button',{name:'原始',pressed:true}).waitFor();
  await page.getByText('桌面悬浮').click();
  await pet.waitFor({state:'detached'});
  await page.evaluate(()=>window.destroyed());
  await page.getByRole('button',{name:'关闭',pressed:true}).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('xizhou.desktop-pet')),'off');
  await page.getByText('桌面悬浮').click();
  await page.getByRole('button',{name:'桌面悬浮',pressed:true}).waitFor();
  const overlay = await context.newPage();
  overlay.setDefaultTimeout(6000);
  overlay.on('pageerror', e=>errors.push(e.message));
  await overlay.emulateMedia({reducedMotion:'reduce'});
  await overlay.goto(page.url()+'#floating');
  const floating = overlay.locator('.pet-overlay .pet-player');
  await floating.locator('img').waitFor();
  assert.equal(await overlay.locator('.app-shell').count(),0);
  await assertPlaying(floating);
  if (send) {
    await page.evaluate(()=>window.reportActivity('messageAccepted'));
    await overlay.waitForFunction(src=>document.querySelector('.pet-player img')?.src===src, send);
  }
  await floating.focus();
  const initial = await floating.locator('img').getAttribute('src');
  await overlay.keyboard.press('Enter');
  assert.notEqual(await floating.locator('img').getAttribute('src'),initial);
  await overlay.close();
  assert.deepEqual(errors,[]);
  console.log(`${clips.length} GIFs decoded, inline and floating frames changed under reduced motion, four sizes and two themes passed: ${output}`);
} finally { await browser.close(); }
