import { screenshot } from './screenshot.mjs';
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

// Real side-chat hook and panel, inert IPC fixture; no user history or API keys.
const { chromium } = await import(pathToFileURL(process.argv[2]).href);

async function checkComposerResize(page) {
  const input = page.getByRole('textbox');
  const form = page.locator('.side-chat-composer');
  const edge = form.getByRole('separator', { name: '调整输入框高度' });
  const footer = page.locator('.side-chat-composer-footer');
  const before = await form.boundingBox();
  const toolbar = await footer.boundingBox();
  async function drag(fraction, delta, cancel = false) {
    const rect = await form.boundingBox();
    const x = rect.x + rect.width * fraction;
    await page.mouse.move(x, rect.y);
    await page.mouse.down();
    await page.mouse.move(x, rect.y + delta, { steps: 4 });
    if (cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
  }
  await drag(0.2, -48);
  assert.equal((await form.boundingBox()).y, before.y - 48, 'dragging the upper border up should raise it');
  assert.equal((await input.boundingBox()).height, 90);
  assert(await input.evaluate(el => el === document.activeElement), 'continue typing after dragging');
  assert.deepEqual(await footer.boundingBox(), toolbar);
  assert.equal(await input.evaluate(el => getComputedStyle(el).resize), 'none');
  assert.equal(await edge.evaluate(el => getComputedStyle(el).cursor), 'ns-resize');
  await drag(0.8, 24);
  assert.equal((await input.boundingBox()).height, 66);
  await drag(0.5, -48, true);
  assert.equal((await input.boundingBox()).height, 66);
  await drag(0.5, 100);
  assert.deepEqual(await form.boundingBox(), before);
  assert.equal(await edge.getAttribute('aria-valuenow'), '0');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('ArrowUp');
  assert.equal((await input.boundingBox()).height, 58);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  assert(await input.evaluate(el => el === document.activeElement));
  await drag(0.5, -160);
  assert.equal((await input.boundingBox()).height, 120);
  assert.equal(await edge.getAttribute('aria-valuenow'), '100');
  assert.deepEqual(await footer.boundingBox(), toolbar);
  await page.getByRole('button', { name: '最大化侧边栏' }).click();
  await drag(0.9, 40);
  assert.equal((await input.boundingBox()).height, 80);
  await page.getByRole('button', { name: '恢复侧边栏宽度' }).click();
  await drag(0.1, -40);
  assert.deepEqual(await footer.boundingBox(), toolbar);
}

const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/side-chat-fixture", route => route.fulfill({ contentType: "text/html", body: `
<!doctype html><html><meta charset="utf-8"><body><div id="root"></div><script type="module">
import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
await import('/@vite/client');
const {default:React}=await import('/node_modules/.vite/deps/react.js');
const {default:ReactDOM}=await import('/node_modules/.vite/deps/react-dom_client.js');
await import('/src/styles/tokens.css'); await import('/src/App.css');
const {useSideChat}=await import('/src/features/runtime/useSideChat.ts');
const {SideChatPanel}=await import('/src/features/runtime/SideChatPanel.tsx');
const {fakeThread,fakeTurn,settings}=await import('/src/features/runtime/sideChatTestFixtures.ts');
const {appendOpenAiBuiltinModels}=await import('/src/features/models/channels.ts');
const loadModels=async()=>appendOpenAiBuiltinModels([]);
const h=React.createElement, noop=()=>{};
let next=0;
window.released=[]; window.interrupted=[];
const client={connectionStatus:'ready', startThread:async()=>({thread:{...fakeThread(),id:'side-'+(++next)},sandbox:{type:'readOnly',networkAccess:false},approvalPolicy:'never'}),
 startTurn:async(params)=>{window.sent=params;return {turn:fakeTurn('inProgress')}},
 unsubscribeThread:async({threadId})=>{window.released.push(threadId);return {status:'unsubscribed'}},
 interruptTurn:async({threadId})=>{window.interrupted.push(threadId);return {}}};
const clientRef={current:client}, ensureConnected=async()=>client;
function Host(){
 const [parentId,setParentId]=React.useState('A');
 const [visible,setVisible]=React.useState(true);
 const [maximized,setMaximized]=React.useState(false);
 const [error,setError]=React.useState(''); window.setSideError=setError;
 const chat=useSideChat({clientRef,ensureConnected,mainThread:{...fakeThread(),id:parentId},mainTurns:[],settings,markThreadRunning:noop,markThreadStopped:noop});
 window.finishA=(long=false)=>chat.subscriptionHandlers.onTurnCompleted({threadId:'side-1',turn:{...fakeTurn('completed'),completedAt:66,items:[
  {type:'userMessage',id:'user-A',content:[{type:'text',text:'问题 A',text_elements:[]}]},
  {type:'agentMessage',id:'answer-A',text:long ? '长回复段落，包含代码与表格。\\n\\n'.repeat(150) : '后台回答 A\\n\\n| 任务 | 执行人 | 当前进度 | 更新时间 |\\n| --- | --- | --- | --- |\\n| 预览 | 测试 | 完成 | 12:00 |',phase:'final_answer',memoryCitation:null,delivery:null,questions:null}
 ]}});
 return h('div',{style:{height:'100vh',display:'grid',gridTemplateRows:'40px minmax(0,1fr)'}},
  h('nav',null,...['A','B'].map(id=>h('button',{key:id,onClick:()=>{setParentId(id);setVisible(true)}},'主会话 '+id)),h('button',{onClick:()=>chat.reset()},'模拟 Runtime 重置')),
  h('aside',{style:{width:maximized?'100%':'288px',maxWidth:'100%',justifySelf:'end',minHeight:0}},
   chat.thread && visible ? h(SideChatPanel,{key:chat.thread.id,chat:{...chat,error},loadModels,maximized,onToggleMaximize:()=>setMaximized(v=>!v),onBack:()=>setVisible(false),onClose:()=>chat.close()})
    : h('button',{onClick:async()=>{await chat.openChat();setVisible(true)}},'打开侧聊')));
}
ReactDOM.createRoot(document.getElementById('root')).render(h(Host));
</script></body></html>` }));
  for (const [width, height] of [[1440, 900], [1280, 780], [1024, 720], [900, 700]]) {
    await page.setViewportSize({ width, height });
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1436}/side-chat-fixture`);
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await page.getByRole("button", { name: "打开侧聊" }).click();
      await page.getByRole("textbox").fill("问题 A");
      await checkComposerResize(page);
      const picker = page.getByRole("button", { name: /^侧聊模型：/ });
      await picker.click();
      const menu = page.getByRole("dialog", { name: "侧聊模型选择" });
      await menu.getByText("gpt-6.2-sol", { exact: true }).click();
      await menu.getByText("high", { exact: true }).click();
      assert.equal(await page.evaluate(() => Boolean(window.sent)), false);
      assert.equal(await page.getByRole("textbox").inputValue(), "问题 A");
      const popup = await menu.boundingBox();
      assert(popup.x >= width - 288 && popup.x + popup.width <= width && popup.y >= 88);
      assert(popup.y + popup.height <= (await page.locator('.side-chat-composer').boundingBox()).y);
      await screenshot(page.locator('.side-chat-panel'), `model-${theme}-${width}.png`);
      await page.keyboard.press("Escape");
      await menu.waitFor({state:"hidden"});
      assert(await picker.evaluate(el => el === document.activeElement));
      await page.getByRole("textbox").press("Enter");
      await page.getByRole("button", { name: "停止侧边聊天" }).waitFor();
      const sent = await page.evaluate(() => window.sent);
      assert.deepEqual([sent.model, sent.effort, sent.threadId], ["gpt-6.2-sol", "high", "side-1"]);
      await page.getByRole("textbox").fill("草稿 A");
      await page.getByRole("button", { name: "主会话 B" }).click();
      await page.getByRole("button", { name: "打开侧聊" }).click();
      assert.equal(await page.getByRole("textbox").inputValue(), "");
      assert.match(await picker.getAttribute("aria-label"), /跟随主对话.*gpt-test/);
      await page.getByRole("textbox").fill("草稿 B");
      await page.evaluate(() => window.finishA());
      assert.equal(await page.getByText("后台回答 A", { exact: true }).count(), 0);
      await page.getByRole("button", { name: "主会话 A" }).click();
      await page.getByText("后台回答 A", { exact: true }).waitFor();
      const meta = page.locator('.side-chat-panel .message-meta');
      assert.deepEqual(await meta.evaluateAll(rows => rows.map(row => row.clientHeight)), [24, 24]);
      assert.match(await meta.last().textContent(), /1m 05s/);
      const table = page.locator('.side-chat-panel .markdown-table-scroll');
      assert(await table.evaluate(el => el.scrollWidth > el.clientWidth && el.closest('.timeline').scrollWidth <= el.closest('.timeline').clientWidth));
      const copyTable = page.getByRole('button', {name:'复制表格'});
      const copyBounds = await copyTable.boundingBox();
      await table.evaluate(el => {el.scrollLeft = el.scrollWidth;});
      assert.deepEqual(await copyTable.boundingBox(),copyBounds);
      await screenshot(page.locator('.side-chat-panel .conversation-turn'), `messages-${theme}-${width}.png`);
      assert.equal(await page.getByRole("textbox").inputValue(), "草稿 A");
      assert.deepEqual(await page.evaluate(() => window.released), []);
      assert.deepEqual(await page.evaluate(() => window.interrupted), []);
      await page.getByRole("button", { name: "返回功能区" }).click();
      await page.getByRole("button", { name: "打开侧聊" }).click();
      assert.equal(await page.getByRole("textbox").inputValue(), "草稿 A");
      const panel = page.getByRole("region", { name: "侧边聊天" });
      await page.evaluate(() => window.finishA(true));
      assert.match(await picker.getAttribute("aria-label"), /gpt-6.2-sol.*high/);
      for (const error of ["", "连接失败，请重试", "error".repeat(1000), ""]) {
        await page.evaluate(error => window.setSideError(error), error);
        await page.getByRole("textbox").focus();
        const geometry = await panel.evaluate(el => {
          const header = el.querySelector('.side-chat-header').getBoundingClientRect();
          const composer = el.querySelector('.side-chat-composer').getBoundingClientRect();
          const timeline = el.querySelector('.timeline');
          const button = el.querySelector('[aria-label="关闭侧边聊天"]');
          const rect = button.getBoundingClientRect();
          return {headerTop:header.top, composerBottom:composer.bottom, composerTop:composer.top,
            timelineBottom:timeline.getBoundingClientRect().bottom, timelineHeight:timeline.clientHeight,
            scrollHeight:timeline.scrollHeight, panelScroll:el.scrollTop,
            closeReachable:button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))};
        });
        assert(geometry.headerTop >= 40 && geometry.composerBottom <= height + 1);
        assert(geometry.timelineHeight > 0 && geometry.timelineHeight < height);
        assert(geometry.scrollHeight > geometry.timelineHeight);
        assert(geometry.timelineBottom <= geometry.composerTop + 1);
        assert.equal(geometry.panelScroll, 0);
        assert.equal(geometry.closeReachable, true);
        await panel.locator('.timeline').evaluate(el => { el.scrollTop = 100; });
        assert.equal(await panel.locator('.timeline').evaluate(el => el.scrollTop), 100);
      }
      const bounds = await panel.boundingBox();
      assert(bounds.x >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= height + 1);
      assert.equal(await panel.locator('.side-chat-actions svg').first().evaluate(el => el.getBoundingClientRect().width), 16);
      const small = await panel.locator('button,small,strong,textarea').evaluateAll(elements => elements.filter(el => el.getClientRects().length && parseFloat(getComputedStyle(el).fontSize)<11).length);
      assert.equal(small, 0, await panel.locator('button,small,strong,textarea').evaluateAll(elements => JSON.stringify(elements.filter(el => el.getClientRects().length && parseFloat(getComputedStyle(el).fontSize)<11).map(el => ({html:el.outerHTML,font:getComputedStyle(el).fontSize})))));
      await page.getByRole("textbox").focus();
      await page.keyboard.press("Tab");
      assert(await picker.evaluate(el => el === document.activeElement));
      await page.keyboard.press("Enter");
      await menu.getByText("跟随主对话").click();
      assert.match(await picker.getAttribute("aria-label"), /跟随主对话.*gpt-test/);
      await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), "发送");
      await page.keyboard.press("Escape");
      await screenshot(page, `retained-${theme}-${width}.png`);
      await page.getByRole("button", { name: "关闭侧边聊天" }).click();
      await page.getByRole("button", { name: "打开侧聊" }).waitFor();
      await page.getByRole("button", { name: "主会话 B" }).click();
      assert.equal(await page.getByRole("textbox").inputValue(), "草稿 B");
      await page.getByRole("button", { name: "模拟 Runtime 重置" }).click();
      await page.getByRole("button", { name: "打开侧聊" }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.released), ["side-1", "side-2"]);
    }
    console.log(`${width}x${height}: side chat resize, model picker, background reply, drafts, close/reset and layout passed`);
  }
  assert.deepEqual(errors, []);

} finally { await browser.close(); }
