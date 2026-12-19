import { screenshot } from './screenshot.mjs';
import { checkSprites } from './pet-sprites.mjs';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import picks from '../../src/features/desktopPet/petPicks.json' with {type:'json'};

const { chromium } = await import(pathToFileURL(process.argv[2]).href);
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
    const {PluginHost,pluginPages,PluginSlot,reportActivity}=await import('/tests/scripts/plugin-fixture.ts');
    window.reportActivity=reportActivity;
    const PetSettings=pluginPages.find(p=>p.id==='pet').Panel;
    const {AgentPluginPage}=await import('/src/plugins/AgentPluginPage.tsx');
    const settings={modelId:'main-model',reasoningEffort:'low',serviceTier:'priority'};
    const loadModels=async()=>{
      window.catalogReads=(window.catalogReads??0)+1;
      if(!window.catalogReady) throw Error('offline');
      return ['main-model','workshop-model','custom-'+'long'.repeat(18)].map(model=>({
        id:model,model,defaultReasoningEffort:'medium',serviceTiers:[],
        supportedReasoningEfforts:['medium','high'].map(reasoningEffort=>({reasoningEffort}))
      }));
    };
    window.isTauri=true;
    const callbacks=new Map(), events=new Map();
    let id=0;
    window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:(_,key)=>callbacks.delete(key)};
    window.destroyed=()=>callbacks.get(events.get('tauri://destroyed'))?.();
    window.drop=()=>callbacks.get(events.get('tauri://drag-drop'))({payload:{position:{x:80,y:110},paths:['bad.gif']}});
    const custom=()=>JSON.parse(localStorage.getItem('sample')||'[]');
    window.__TAURI_INTERNALS__={
      metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}},
      transformCallback:fn=>{callbacks.set(++id,fn);return id;},
      invoke:async (cmd,args)=>{
        if(cmd==='plugin:desktop-pet|clips') return [...window.clips,...custom()].map(({src,...metadata})=>metadata);
        if(cmd==='plugin:desktop-pet|clip_media') {
          const match=[...window.clips,...custom()].find(c=>c.name===args.name);
          if(!match) throw Error('素材已移除');
          return {src:match.src,durationMs:2000};
        }
        if(cmd==='plugin:desktop-pet|count') return window.clips.length+custom().length;
        if(cmd==='plugin:desktop-pet|show_menu') {
          (window.petMenus??=[]).push(args);
          return null;
        }
        if(cmd==='plugin:event|listen') {events.set(args.event,args.handler);return args.handler;}
        if(cmd==='plugin:dialog|open') return ['hello.gif'];
        if(cmd==='plugin:desktop-pet|edit_library') {
          const change=args.change;
          if(change.paths?.includes('bad.gif')) throw Error('GIF 帧损坏');
          const added=change.type==='import'?[{name:'custom:1',label:'我的表情',src:window.clips[1].src}]:[];
          const updated=change.type==='rename'?[{...custom()[0],label:change.label}]:added;
          localStorage.setItem('sample',JSON.stringify(updated));
          return added.map(({src,...metadata})=>metadata);
        }
        if(cmd==='plugin:desktop-pet|set_visible' && !args.visible) window.destroyed?.();
        return null;
      },
    };
    const root=ReactDOM.createRoot(document.getElementById('root')), h=React.createElement;
    const turns=Array.from({length:36},(_,i)=>({id:'t'+i,status:'completed',itemsView:'full',error:null,
      items:[{id:'u'+i,type:'userMessage',content:[{type:'text',text:'你好',text_elements:[]}]}]}));
    window.mount=(label,count=0)=>root.render(h(React.StrictMode,null,h(PluginHost,{label,key:window.clips.length},
      h('div',{className:'app-shell',style:{display:'block'}},window.askAgent ?
        h(React.Fragment,null,
          h('nav',{className:'sidebar',style:{float:'left',width:248,height:'100%'}},
            ...['桌宠','会话 A','会话 B'].map((title,i)=>h('button',{key:title,className:'sidebar-action',onClick:()=>window.mount('main',i||-1)},title))),
          h('section',{className:'conversation panel',style:{width:'calc(100% - 248px)'}},
            h('header',{className:'conversation-header'},count===-1?'桌宠':'你好'),
            h(AgentPluginPage,{Panel:PetSettings,active:count===-1,onClose:()=>window.mount('main'),
              askAgent:window.askAgent,channelId:'example',settings,loadModels}),
            count===-1 ? null : count ? h('textarea',{key:count,placeholder:'描述任务'}) : h(EmptyWorkspace))) : count===-1 ?
        h('section',{className:'conversation panel'}, h('header',{className:'conversation-header'},'桌宠'),
          h(PetSettings,{onClose:()=>window.mount('main')})) : count ?
        h('section',{className:'conversation panel'}, h('header',{className:'conversation-header'},'你好'),
          h(ConversationTimeline,{turns:turns.slice(0,count),running:false}),h(PluginSlot,{slot:'conversationDock'}),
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
  if (process.env.XIZHOU_TEST_WORKSHOP) {
    const { checkWorkshop } = await import('./pet-workshop.mjs');
    const tags = [...new Set(Object.values(picks).flat())];
    const bundled = await Promise.all(tags.map(async tag => ({name:tag, tag,
      src:`data:image/gif;base64,${(await readFile(join('bundled/desktop-pets',tag+'.gif'))).toString('base64')}`})));
    await checkWorkshop(page, bundled, dir ? names.length : 0);
    assert.deepEqual(errors, []);
  } else {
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
    await page.locator('.plugin-conversationDock .pet-player img').waitFor();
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
      if (width===1440) await screenshot(pet, `${theme}.png`);
      await page.keyboard.press('Space');
      await page.emulateMedia({reducedMotion:'reduce'});
      await img.evaluate(el => el.decode());
      assert.equal(await pet.locator('canvas').count(),0);
      assert.deepEqual(await pet.boundingBox(),before);
      await page.evaluate(() => window.mount('main',1));
      await page.locator('.plugin-conversationDock .pet-player img').waitFor();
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
          await screenshot(conversation, `${theme}-chat-${panels}.png`);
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
      assert.equal(await panel.locator('input[type=file],textarea').count(),0);
      assert.equal(await panel.getByText(/切换表情包|AI 编辑规则|JSON 接口/).count(),0);
      assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await panel.getByText('添加时段').click();
      const lastSlot=panel.locator('.pet-slot').last();
      await lastSlot.locator('.pet-slot-choice').click();
      const picker = panel.getByRole('dialog');
      await picker.locator('.pet-gallery button').nth(1).click();
      await picker.getByText('确定').click();
      await lastSlot.getByRole('button',{name:/删除时段/}).click();
      const toggle=panel.getByRole('switch');
      await toggle.focus();
      await page.keyboard.press('Space');
      assert.equal(await panel.locator('.pet-slot').count(),0);
      await page.keyboard.press('Space');
      await panel.evaluate(el=>el.scrollTop=0);
      await screenshot(page, `${theme}-page-${width}.png`);
      await page.evaluate(()=>window.drop());
      await panel.getByText(/GIF 帧损坏/).waitFor();
      await panel.getByText('导入 GIF').click();
      await panel.getByRole('button',{name:'我的表情'}).click();
      await panel.getByRole('button',{name:'重命名'}).click();
      await panel.getByLabel('表情名称').fill('招手');
      await page.keyboard.press('Enter');
      await panel.getByRole('button',{name:'招手'}).waitFor();
      await panel.getByText('动作关联').click();
      await panel.getByLabel('发送消息').click();
      await page.keyboard.press('Escape');
      assert(await panel.getByLabel('发送消息').evaluate(el=>document.activeElement===el));
      await panel.getByLabel('发送消息').click();
      const selected = picker.locator('.pet-gallery button[aria-pressed=true]');
      if (await selected.count()) await selected.first().click();
      await picker.getByRole('searchbox').fill('招手');
      await picker.getByRole('button',{name:'招手'}).click();
      await screenshot(page, `${theme}-picker-${width}.png`);
      await picker.getByText('确定').click();
      await panel.evaluate(el=>el.scrollTop=0);
      assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await screenshot(page, `${theme}-custom-${width}.png`);
      await panel.getByRole('button',{name:'删除表情'}).click();
      await panel.getByText('取消').click();
      await panel.getByRole('button',{name:'删除表情'}).click();
      await panel.getByText('确认删除').click();
      await panel.getByRole('button',{name:'招手'}).waitFor({state:'detached'});
      assert.equal(await panel.getByLabel('发送消息').textContent(),'不触发');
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
  await page.getByRole('spinbutton').fill('120');
  await page.getByText('应用规则').click();
  await page.getByText('返回会话').click();
  await page.locator('.conversation-empty .pet-player').waitFor();
  await page.evaluate(()=>window.mount('main',-1));
  assert.equal(await page.getByRole('spinbutton').inputValue(),'120');
  await page.getByText('恢复默认').click();
  await page.getByText('应用规则').click();
  assert.equal(await page.getByRole('spinbutton').inputValue(),'60');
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
  for (const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700],[162,123]]) {
    await overlay.setViewportSize({width,height});
    for (const theme of ['light','dark']) {
      await overlay.evaluate(t => { document.documentElement.dataset.theme=t; window.petMenus=[]; },theme);
      await floating.hover();
      assert.equal(await overlay.locator('button').count(),1);
      assert.equal(await floating.getAttribute('title'),null);
      assert.deepEqual(await overlay.evaluate(()=>window.petMenus),[]);
      await floating.click({button:'right'});
      await floating.press('Shift+F10');
      await floating.press('ContextMenu');
      assert.deepEqual(await overlay.evaluate(()=>window.petMenus.map(m=>m.keyboard)),[false,true,true]);
      if (width===162) assert.deepEqual(await floating.boundingBox(),{x:0,y:0,width,height});
    }
  }
  if (send) {
    await page.evaluate(()=>window.reportActivity('messageAccepted'));
    await overlay.waitForFunction(src=>document.querySelector('.pet-player img')?.src===src, send);
  }
  await floating.focus();
  const initial = await floating.locator('img').getAttribute('src');
  await overlay.keyboard.press('Enter');
  assert.notEqual(await floating.locator('img').getAttribute('src'),initial);
  await page.getByText('导入 GIF').click();
  await page.getByRole('button',{name:'我的表情'}).click();
  await page.getByRole('switch').click();
  await page.getByText('应用规则').click();
  await overlay.waitForFunction(src=>document.querySelector('.pet-player img')?.src===src, clips[1]);
  await page.getByRole('button',{name:'删除表情'}).click();
  await page.getByText('确认删除').click();
  await overlay.waitForFunction(src=>document.querySelector('.pet-player img')?.src===src, clips[0]);
  await checkSprites(page,overlay);
  await overlay.close();
  // Test return to ordinary idle outside local presets such as the 18:00 after-work clip.
  await page.clock.setFixedTime(await page.evaluate(()=>new Date().setHours(15,0,0,0)));
  // Drop the sprite IPC reader and its base64 cache before exercising the
  // gallery fixture, which identifies the active GIF by its original URL.
  await page.reload();
  await page.waitForFunction(()=>typeof window.mount==='function');
  // Use a full page of thumbnails, even when the playback fixture has only two clips.
  await page.evaluate(tags => {
    window.clips.push(...tags.map(tag => ({name:tag,tag,src:'/bundled/desktop-pets/'+tag+'.gif'})));
    localStorage.removeItem('xizhou.desktop-pet.rules.local');
    window.mount('main', -1);
  }, [...new Set(Object.values(picks).flat())]);
  const settings = page.locator('.pet-page');
  const grid = settings.getByRole('group',{name:'选择默认表情'});
  // The previous two-clip gallery may still be mounted until the full fixture loads.
  await grid.locator('button').nth(23).waitFor();
  await settings.getByLabel('场景分类').selectOption({label:'精选'});
  const search = settings.getByLabel('搜索表情');
  for (const name of ['看看_20弹','翘脚脚_11弹']) {
    await search.fill(name);
    await grid.getByText('没有匹配的表情').waitFor();
  }
  await search.fill('晃脚脚_6弹');
  await grid.getByRole('button',{name:/晃脚脚_6弹/}).waitFor();
  await search.clear();
  assert.equal(await grid.locator('button').count(),24);
  for (const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({width,height});
    await page.locator('.conversation').evaluate(el=>el.style.width=(innerWidth-248)+'px');
    for (const theme of ['light','dark']) {
      await page.evaluate(t => { document.documentElement.dataset.theme=t; document.querySelector('.app-shell').dataset.theme=t; },theme);
      await settings.evaluate(el=>el.scrollTop=0);
      const size = await grid.evaluate(el=>[el.scrollHeight,el.clientHeight]);
      assert.equal(size[0],size[1],`nested gallery scroll at ${width}`);
      assert(await settings.evaluate(el=>el.scrollWidth<=el.clientWidth));
      assert(await grid.locator('img').first().evaluate(el=>el.clientHeight>56));
      await screenshot(settings,`${theme}-gallery-${width}.png`);
      const toggle = settings.getByRole('button',{name:'默认表情'});
      await settings.getByLabel('下一页').click();
      await grid.locator('button').first().click();
      await toggle.focus();
      await page.keyboard.press('Space');
      assert(await grid.isHidden());
      await page.keyboard.press('Enter');
      assert.equal(await settings.getByLabel('场景分类').inputValue(),'精选');
      assert.equal(await settings.locator('.pet-pager span').textContent(),'2 / 3');
      assert.equal(await grid.locator('button').first().getAttribute('aria-pressed'),'true');
      await settings.getByLabel('上一页').click();
    }
  }
  await grid.locator('button').first().hover();
  await page.mouse.wheel(0,260);
  await page.waitForFunction(()=>document.querySelector('.pet-page').scrollTop>0);
  assert.equal(await grid.evaluate(el=>el.scrollTop),0);
  assert((await settings.locator('.pet-preview').boundingBox()).y>=0);
  await settings.getByText('动作关联').click();
  await settings.getByLabel('发送消息').click();
  const modal = settings.getByRole('dialog');
  await modal.locator('.pet-gallery button').first().hover();
  const background = await settings.evaluate(el=>el.scrollTop);
  await page.mouse.wheel(0,-600);
  await page.waitForTimeout(180);
  assert.equal(await settings.evaluate(el=>el.scrollTop),background);
  assert(await modal.locator('.pet-gallery').evaluate(el=>el.scrollHeight===el.clientHeight));
  await page.keyboard.press('Escape');
  await modal.waitFor({state:'hidden'});
  const role = settings.getByLabel('播放角色');
  const sendAction = settings.getByLabel('发送消息');
  for (const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({width,height});
    await page.locator('.conversation').evaluate(el=>el.style.width=(innerWidth-248)+'px');
    for (const theme of ['light','dark']) {
      await page.evaluate(t => { document.documentElement.dataset.theme=t; document.querySelector('.app-shell').dataset.theme=t; },theme);
      await role.selectOption('小白');
      await sendAction.click();
      assert(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await modal.getByText('不触发').click();
      assert.equal(await sendAction.textContent(),'不触发');
      await role.selectOption('小金毛');
      assert.equal(await sendAction.textContent(),'3 个随机动作');
      await role.selectOption('双狗');
      assert.match(await sendAction.textContent(),/握手/);
      await role.selectOption('小白');
      await sendAction.click();
      await modal.getByText('跟随推荐').click();
      assert.equal(await sendAction.textContent(),'2 个随机动作');
    }
  }
  await role.selectOption('双狗');
  await settings.getByText('应用规则').click();
  await settings.getByText('窗口内').click();
  await settings.getByRole('button',{name:'窗口内',pressed:true}).waitFor();
  await settings.getByText('返回会话').click();
  await pet.waitFor();
  async function shows(tags) {
    await page.waitForFunction(list=>{
      const img=document.querySelector('.pet-player img');
      return img?.naturalWidth && list.some(tag=>decodeURI(img.src).endsWith('/'+tag+'.gif'));
    },tags);
  }
  const box = await pet.boundingBox();
  for (const fraction of [0.2,0.8,0.2,0.8]) await page.mouse.move(box.x+box.width*fraction,box.y+box.height/2);
  await shows(picks.stroke);
  await page.mouse.down();
  await shows(picks.hold);
  await page.mouse.up();
  await shows(picks.hold);
  await page.evaluate(()=>window.reportActivity('waitingOnApproval'));
  await shows(picks.waitingOnApproval);
  await shows(picks.calm);
  await page.evaluate(()=>{window.reportActivity('idle');window.reportActivity('typingStarted');});
  await shows(picks.typing);
  await page.evaluate(()=>window.reportActivity('typingStopped'));
  await shows(picks.calm);
  assert.deepEqual(errors,[]);
  console.log(`${clips.length} GIFs decoded, inline and floating frames changed under reduced motion, four sizes and two themes passed`);
  }
} finally { await browser.close(); }
