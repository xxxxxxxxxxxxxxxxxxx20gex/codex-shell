import { screenshot } from './screenshot.mjs';
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const module = await import(pathToFileURL(process.argv[2]).href);
const { chromium } = module.default ?? module;
const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });

try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/composer-layout-check", (route) => route.fulfill({ contentType: "text/html", body: `<!doctype html><html><head><meta charset="utf-8"><style>
    .fixture-center { position: absolute; bottom: 0; width: calc(100% - 536px); margin-left: 248px; }
    @media (max-width: 1179px) { .fixture-center { width: calc(100% - 248px); } }
  </style></head><body><div id="root"></div><script type="module">
    import RefreshRuntime from "/@react-refresh";
    RefreshRuntime.injectIntoGlobalHook(window);
    window.$RefreshReg$ = () => {};
    window.$RefreshSig$ = () => (type) => type;
    window.__vite_plugin_react_preamble_installed__ = true;
    await import("/@vite/client");
    const {default: React} = await import("/node_modules/.vite/deps/react.js");
    const {default: ReactDOM} = await import("/node_modules/.vite/deps/react-dom_client.js");
    await import("/src/styles/tokens.css");
    await import("/src/App.css");
    const {ComposerGoalStatus} = await import("/src/features/composer/ComposerGoalStatus.tsx");
    const {RuntimeNoticeBanner} = await import("/src/features/runtime/RuntimeNoticeBanner.tsx");
    const {RuntimeNoticeStore} = await import("/src/features/runtime/runtimeNoticeStore.ts");
    const {TransientNotice} = await import("/src/shared/TransientNotice.tsx");
    const {QueuedMessageList} = await import("/src/features/composer/QueuedMessageList.tsx");
    const {ComposerAddMenu} = await import("/src/features/composer/ComposerAddMenu.tsx");
    const {PermissionModeSelector} = await import("/src/features/approvals/PermissionModeSelector.tsx");
    const {SendModeControl} = await import("/src/features/composer/SendModeControl.tsx");
    const {ContextUsageControl} = await import("/src/features/threads/ContextUsageControl.tsx");
    function TaskControls() {
      const [hasDraft, setDraft] = React.useState(false);
      window.setDraft = setDraft;
      return React.createElement(SendModeControl,{canSteer:true,hasDraft,running:true,executing:true,
        onQueue:()=>setDraft(false),onSteer:()=>{window.guided=true},onInterrupt:()=>{window.interrupted=true}});
    }
    const {ComposerResizeHandle} = await import("/src/features/composer/ComposerResizeHandle.tsx");
    const {AttachmentGallery} = await import("/src/features/attachments/AttachmentGallery.tsx");
    function DraftAttachments() {
      const [images,setImages] = React.useState([]);
      const [files,setFiles] = React.useState([]);
      window.showAttachments = () => {
        setImages([{name:'样图.svg',url:thumbnail}]);
        setFiles([{name:'测试报告'.repeat(10)+'.md',path:'fixture.md'}]);
      };
      return React.createElement(AttachmentGallery,{images,files,readFile:async()=>'',
        onRemoveImage:()=>setImages([]),onRemoveFile:()=>setFiles([])});
    }
    const {WorkspaceSelector} = await import("/src/features/workspaces/WorkspaceSelector.tsx");
    const thumbnail = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#292d2e"/><path d="M4 23L12 11L19 19L24 13L29 23" fill="none" stroke="#b8d957"/></svg>');
    const queued = Array.from({length:6},(_,i)=>({id:String(i),text:i===0?"请参考这张图优化输入区域":"请检查最近的界面改动，统一按钮、提示和列表的大小比例，同时保留现有的消息和附件内容，并检查不同窗口尺寸下长消息截断和操作按钮的稳定布局",mentions:[],images:i===0?[{name:"参考图.svg",url:thumbnail}]:[]}));
    queued[2].addFailure = "unknown";
    queued[3].addFailure = "rejected";
    const store = new RuntimeNoticeStore();
    store.push({kind:"warning",destination:"runtime",title:"运行环境提示",message:"检查当前项目的运行环境和权限设置"});
    const goal = {threadId:"thread-1",objective:"检查文档记录，确认最新内容，并逐项处理需要修复的问题；随后检查所有相关项目，逐项记录和处理还需要修复的问题",status:"active",tokenBudget:null,tokensUsed:0,timeUsedSeconds:131,createdAt:1,updatedAt:1};
    function Fixture() { const inputRef=React.useRef(null); const [path,setPath]=React.useState(null); window.setProjectPath=setPath; return React.createElement("div",{className:"fixture-center"},React.createElement("div",{className:"composer-wrap"},
      React.createElement(WorkspaceSelector,{path,disabled:false,onChange:setPath,onError:()=>{}}),
      React.createElement(RuntimeNoticeBanner,{store,onShowStatus:()=>{}}),
      React.createElement(TransientNotice,{message:"已保存当前任务的设置",tone:"success",onDismiss:()=>{}}),
      React.createElement(QueuedMessageList,{items:queued,running:true,canSteer:true,readFile:async()=>"",onEdit:()=>{},onSteer:async()=>{},onRemove:()=>{},onResume:()=>{},onError:()=>{}}),
      React.createElement(ComposerGoalStatus,{goal,onClear:()=>{window.__cleared=true;}}),
      React.createElement("div",{className:"composer"},
        React.createElement(ComposerResizeHandle,{inputRef}),
        React.createElement(DraftAttachments),
        React.createElement("textarea",{ref:inputRef,placeholder:"输入下一条消息，当前回答完成后发送…"}),
        React.createElement("div",{className:"composer-toolbar"},
          React.createElement("div",{className:"composer-tools"},
            React.createElement(ComposerAddMenu,{hasThread:true,running:true,onSelectPaths:()=>{},onCommand:()=>{},onError:()=>{},onOpen:()=>{}}),
            React.createElement(PermissionModeSelector,{loadProfiles:async()=>[":read-only",":workspace",":danger-full-access"].map(id=>({id,allowed:true})),onError:console.error,value:"workspace",reviewer:"user",onChange:()=>{},onReviewerChange:()=>{}}),
            React.createElement(ContextUsageControl,{usage:{last:{totalTokens:12000},total:{totalTokens:85000},modelContextWindow:100000},running:true,onCompact:async()=>{}})),
          React.createElement("div",{className:"composer-actions"},
            React.createElement("div",{className:"model-picker-anchor"},React.createElement("button",{className:"model-button"},React.createElement("span",null,"gpt-6.3-astra"),React.createElement("small",null,"medium"))),
            React.createElement(TaskControls)))))); }
    ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(Fixture));
  </script></body></html>` }));

  for (const [width, height] of [[1440, 900], [1280, 780], [1024, 720], [900, 700]]) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1435}/composer-layout-check`);
    const strip = page.locator(".composer-goal-status");
    await strip.waitFor();
    const selector=page.locator('.composer-workspace-selector');
    const projectButton=page.locator('.composer-workspace-button');
    for (const theme of ['light','dark']) {
      await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
      await page.evaluate(()=>window.setProjectPath(null));
      await page.getByRole('button',{name:'选择项目',exact:true}).waitFor();
      assert((await selector.boundingBox()).width<150,'empty project selector stretches across the composer');
      const before=await projectButton.boundingBox();
      await projectButton.hover();
      assert.deepEqual(await projectButton.boundingBox(),before,'hover changes project button geometry');
      await page.keyboard.press('Tab');
      await projectButton.focus();
      assert.equal(await projectButton.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
      await projectButton.blur();
      await page.evaluate(()=>window.setProjectPath('D:/'+ '项目名称很长'.repeat(20)));
      await page.getByRole('button',{name:'取消自定义项目'}).waitFor();
      assert((await selector.boundingBox()).width<=380);
      assert(await projectButton.locator('span').evaluate(el=>el.scrollWidth>el.clientWidth));
      assert(await selector.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await page.getByRole('button',{name:'取消自定义项目'}).click();
      const composer = page.locator('.composer');
      const stop = page.getByRole('button',{name:'停止任务'});
      const queue = page.getByRole('button',{name:'排队发送'});
      const beforeStop = await stop.boundingBox();
      const orbit = stop.locator('.task-orbit rect');
      assert.equal(await orbit.evaluate(el=>getComputedStyle(el).animationName),'task-orbit');
      const offset = await orbit.evaluate(el=>getComputedStyle(el).strokeDashoffset);
      await page.waitForFunction(initial => getComputedStyle(document.querySelector('.task-orbit rect')).strokeDashoffset !== initial, offset, {timeout:2000});
      await page.locator('textarea').fill('也看看和现有工作台怎么集成。');
      await page.evaluate(()=>window.setDraft(true));
      await queue.hover();
      assert.deepEqual(await stop.boundingBox(), beforeStop);
      const choices = page.getByRole('menu',{name:'发送方式'});
      const box = await choices.boundingBox();
      assert(box.y >= 0 && box.y+box.height <= (await composer.boundingBox()).y);
      await screenshot(page, `queue-${theme}-${width}.png`);
      await page.mouse.move(box.x+60,box.y+20,{steps:15});
      await choices.getByText('排队发送').click({timeout:2000});
      await queue.waitFor({state:'detached'});
      assert.deepEqual(await stop.boundingBox(), beforeStop);
      assert.equal(await page.evaluate(()=>!!(window.interrupted || window.guided)),false);
      await page.locator('textarea').fill('');
      const usage = page.locator('.context-usage');
      assert.equal(await usage.innerText(),'12%');
      await usage.hover();
      await page.getByRole('tooltip').filter({hasText:'85,000'}).waitFor({timeout:2000});
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.equal(await strip.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
    assert.equal(await page.locator(".composer-wrap").evaluate((element) => element.scrollWidth <= element.clientWidth), true);
    assert.equal(await strip.locator("strong").evaluate((element) => element.scrollWidth > element.clientWidth), true);
    assert.equal(await strip.locator("strong").getAttribute("title"), "检查文档记录，确认最新内容，并逐项处理需要修复的问题；随后检查所有相关项目，逐项记录和处理还需要修复的问题");
    assert.equal(await page.locator(".composer-goal-status strong").evaluate((element) => parseFloat(getComputedStyle(element).fontSize) >= 11), true);
    assert.equal(await page.getByText("2m 11s").count(), 1);
    await strip.locator("strong").click();
    assert.equal(await page.evaluate(() => window.__cleared ?? false), false);
    const clear = page.getByRole("button", { name: /清除当前目标/ });
    await page.keyboard.press('Tab');
    await clear.focus();
    assert.equal(await clear.evaluate((element) => getComputedStyle(element).outlineStyle), "solid");
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.equal(await page.locator('.task-orbit rect').evaluate(el=>getComputedStyle(el).animationName),'task-orbit');
    await page.evaluate(()=>document.documentElement.toggleAttribute('data-animations-off',true));
    assert.equal(await clear.evaluate((element) => getComputedStyle(element).transitionDuration), "0s");
    await screenshot(page, `composer-${width}.png`);
    const list = page.locator(".queued-message-list");
    assert.equal(await list.getByText("恢复编辑").count(), 2);
    assert(await list.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.equal(await list.evaluate((el) => el.clientHeight), 160);
    assert.equal(await list.evaluate((el) => el.scrollHeight > el.clientHeight), true);
    assert.equal(await page.locator(".queued-message-row").first().evaluate((el) => el.getBoundingClientRect().height), 40);
    assert.equal(await page.locator(".queued-message-thumbnail").evaluate((el) => el.getBoundingClientRect().width), 32);
    assert.equal(await page.locator(".queued-message-text").nth(1).evaluate((el) => el.scrollWidth > el.clientWidth), true);
    const trigger = page.getByRole("button", {name:/消息操作/}).first();
    assert.equal(await trigger.evaluate((el) => el.getBoundingClientRect().height), 28);
    await trigger.click();
    const menu = page.getByRole("menu", {name:"待发送消息操作"});
    await menu.waitFor();
    assert.equal(await menu.evaluate((el) => el.parentElement === document.body), true);
    assert.equal(await menu.evaluate((el) => { const r=el.getBoundingClientRect(); return r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight; }), true);
    await screenshot(page, `composer-menu-${width}.png`);
    await page.keyboard.press("Escape");
    assert.equal(await menu.count(), 0);
    assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
    await trigger.click();
    await page.locator("textarea").click();
    assert.equal(await menu.count(), 0);
    const input = page.locator("textarea");
    const handle = page.getByRole("button", {name:"调整输入框高度"});
    const composerBefore = await page.locator(".composer").boundingBox();
    const toolbarBefore = await page.locator(".composer-toolbar").boundingBox();
    const inputBefore = await input.boundingBox();
    const grip = await handle.boundingBox();
    assert.ok(grip.y - composerBefore.y < 8);
    assert.ok(composerBefore.x + composerBefore.width - grip.x - grip.width < 8);
    assert.equal(await input.evaluate(el => getComputedStyle(el).resize), "none");
    assert.equal(await handle.evaluate(el => getComputedStyle(el).cursor), "ns-resize");
    await page.mouse.move(grip.x + 14, grip.y + 14);
    await page.mouse.down();
    await page.mouse.move(grip.x + 14, grip.y + 14 - 80, {steps:8});
    await page.waitForFunction(height => document.querySelector("textarea").getBoundingClientRect().height === height, inputBefore.height + 80);
    assert.equal(await input.evaluate(el => el.getBoundingClientRect().height), inputBefore.height + 80);
    assert.equal(await page.locator(".composer").evaluate(el => el.getBoundingClientRect().y), composerBefore.y - 80);
    assert.equal(await page.locator(".composer-toolbar").evaluate(el => el.getBoundingClientRect().y), toolbarBefore.y);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    assert.equal(await input.evaluate(el => el.getBoundingClientRect().height), inputBefore.height);
    await handle.focus();
    await page.keyboard.press("ArrowUp");
    assert.equal(await input.evaluate(el => el.getBoundingClientRect().height), inputBefore.height + 16);
    await page.keyboard.press("ArrowDown");
    assert.equal(await input.evaluate(el => el.getBoundingClientRect().height), inputBefore.height);
    await page.mouse.move(grip.x + 14, grip.y + 14);
    await page.mouse.down();
    await page.mouse.move(grip.x + 14, grip.y - 350, {steps:8});
    await page.waitForFunction(() => document.querySelector("textarea").getBoundingClientRect().height === 320);
    assert.equal(await input.evaluate(el => el.getBoundingClientRect().height), 320);
    await page.mouse.move(grip.x + 14, grip.y + 50, {steps:8});
    await page.waitForFunction(() => document.querySelector("textarea").getBoundingClientRect().height === 64);
    assert.equal(await input.evaluate(el => el.getBoundingClientRect().height), 64);
    await page.mouse.up();
    await page.locator('.composer').evaluate(el=>el.style.width='320px');
    await page.locator('textarea').evaluate(el=>el.style.height='320px');
    await page.evaluate(()=>window.setDraft(true));
    await page.getByRole('button',{name:'排队发送'}).hover();
    assert.equal(await page.locator('.task-orbit rect').evaluate(el=>getComputedStyle(el).animationName),'none');
    assert(await page.locator('.composer').evaluate(el=>el.scrollWidth<=el.clientWidth));
    const steer = page.getByRole('menuitem',{name:/立即引导/});
    const steerBox = await steer.boundingBox();
    await page.mouse.move(steerBox.x+50,steerBox.y+15,{steps:25});
    assert(await steer.isVisible());
    await steer.click({timeout:2000});
    assert(await page.evaluate(()=>window.guided));
    await input.evaluate(el=>el.style.height='64px');
    for (const theme of ['light','dark']) {
      await page.evaluate(t=>{document.documentElement.dataset.theme=t;window.showAttachments()},theme);
      const gallery = page.locator('.composer .attachment-gallery');
      await gallery.waitFor();
      assert(await gallery.evaluate(el=>el.scrollWidth<=el.clientWidth));
      const remove = gallery.getByRole('button',{name:/^移除/});
      assert.equal(await remove.count(),2);
      for (const button of await remove.all()) {
        const target = await button.boundingBox(), icon = await button.locator('svg').boundingBox();
        assert.deepEqual([target.width,target.height,icon.width,icon.height],[24,24,12,12]);
      }
      await remove.first().click({position:{x:3,y:12}});
      await remove.last().press('Enter');
      assert.equal(await gallery.count(),0);
      assert.equal(await page.locator('.attachment-preview-dialog').count(),0);
    }
    assert.deepEqual(errors, []);
    console.log(`${width}x${height} passed`);
  }

} finally {
  await browser.close();
}
