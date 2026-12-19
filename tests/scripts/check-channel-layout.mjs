import { screenshot } from './screenshot.mjs';
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

// 模型中转渠道设置与对话高级设置的四尺寸布局、字号、焦点与 reduced-motion 检查。
// 与 check-extension-layout.mjs 相同，需要外部提供 Playwright 模块和浏览器可执行文件：
//   pnpm dev --host 127.0.0.1 --port 1435
//   pnpm test:channel-layout <playwright/index.mjs 绝对路径> <浏览器可执行文件绝对路径> [端口]
const module = await import(pathToFileURL(process.argv[2]).href);
const { chromium } = module.default ?? module;
const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });
const port = process.argv[4] ?? "1435";
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));

const fixture = `
const conversation = {modelId:"deepseek-flash",reasoningEffort:null,reasoningSummary:null,verbosity:null,serviceTier:"default"};
const providerSettings = {schemaVersion:2,activeChannelId:"openai-1",channels:[
 {id:"openai-1",vendor:"openai",name:"OpenAI 官方",baseUrl:"https://api.openai.com/v1",catalog:{kind:"vendorDefault"},conversation:{modelId:"gpt-5.6-sol",reasoningEffort:null,reasoningSummary:null,verbosity:null,serviceTier:"default"}},
 {id:"deepseek-2",vendor:"deepseek",name:"DeepSeek 官方直连备用路由",baseUrl:"https://api.deepseek.com",catalog:{kind:"vendorDefault"},conversation},
 {id:"deepseek-3",vendor:"deepseek",name:"备用中转",baseUrl:"https://relay.example.test/v1",catalog:{kind:"vendorDefault"},conversation},
]};
const models = [{id:"deepseek-flash",model:"deepseek-flash",upgrade:null,upgradeInfo:null,availabilityNux:null,displayName:"DeepSeek Flash",description:"",modelSpecialty:null,hidden:false,supportedReasoningEfforts:[{reasoningEffort:"low",description:""}],defaultReasoningEffort:"low",inputModalities:["text"],supportsPersonality:false,multiAgentVersion:null,additionalSpeedTiers:[],serviceTiers:[],defaultServiceTier:null,isDefault:true}];
function SettingsHost() {
  const [settings,setSettings] = React.useState(providerSettings);
  const session = {
    acquireRuntimeChange:()=>noop, listModels:async()=>models,
    restart:()=>new Promise(resolve=>{window.finishRestart=resolve;}),
  };
  const {save,syncFailure} = useProviderSettingsSave(settings,setSettings,session,true,noop);
  return React.createElement(PreferencesPanel,{
    updates:useUpdateNotice(),acquireRuntimeChange:session.acquireRuntimeChange,settings:{customInstructions:"",theme:"dark",smartTitles:false,uiAnimations:true},
    providerSettings:syncFailure?.settings ?? settings,onSaveProviderSettings:save,providerSyncError:syncFailure?.message,initialSection:"providers",
    codexHome:"C:/cs",codexHomeDisabled:false,windowsSandboxReadiness:"notConfigured",
    noticeStore:new RuntimeNoticeStore(),logStore:new RuntimeLogStore(),onSetupWindowsSandbox:async()=>true,
    onClose:()=>{window.__closed=(window.__closed||0)+1;},
    onSave:()=>new Promise((_,reject)=>{window.failSave=()=>reject(new Error('偏好写入失败'));}),
  });
}
function AdvancedHost() {
  const [settings, setSettings] = React.useState(providerSettings);
  const switching = React.useRef(false);
  const session = {
    acquireRuntimeChange() { switching.current = true; return () => { switching.current = false; }; },
    restart: () => new Promise(resolve => { window.finishRestart = resolve; }),
    listModels: async () => models,
  };
  const {save} = useProviderSettingsSave(settings, setSettings, session, true, noop);
  const loadModels = React.useCallback(async () => {
    window.panelReads = (window.panelReads ?? 0) + 1;
    if (switching.current) throw new Error('运行环境正在切换，请稍后重试');
    return models;
  }, [settings]);
  return React.createElement(ModelSettingsPanel, {
    settings: settings.channels.find(item => item.id === settings.activeChannelId).conversation,
    providerSettings: settings, loadModels, onClose:noop,
    onManageChannels:()=>{window.__managed=(window.__managed||0)+1;},
    onSave: async ({channelId, requiresRestart}) => {
      await save({...settings, activeChannelId:channelId}, requiresRestart);
      root.render(null);
    },
  });
}
window.show = (kind) => {
  localStorage.removeItem('xizhou.update-check');
  const content = kind === "providers"
    ? React.createElement(SettingsHost)
    : React.createElement(AdvancedHost);
  root.render(content);
};
`;

await page.route("**/channel-check", (route) => route.fulfill({ contentType: "text/html", body: `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module">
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
await import("/src/features/commands/ExtensionManagement.css");
await import("/src/features/preferences/PreferencesPanel.css");
const {useUpdateNotice} = await import("/src/features/preferences/useUpdateNotice.ts");
window.updateIPC = {
  transformCallback:()=>1,
  invoke:async (command, args) => {
    if (command === "plugin:updater|check") return {rid:42,version:"1.2.3",date:"2026-12-19",body:"升级前请备份完整的数据目录。\\n• 优化会话切换和文件预览。\\n• 支持关闭设置后继续下载。"};
    if (command === "download_update") {
      args.onProgress.onmessage([25,100]);
      return new Promise(resolve=>{window.finishDownload=()=>resolve(43);});
    }
    if (command === "cancel_update") {window.finishDownload();return;}
    if (command === "install_update") throw Error("安装器启动失败");
    if (command === "plugin:resources|close") return;
    throw Error("Unexpected IPC: " + command);
  }
};
const {PreferencesPanel} = await import("/src/features/preferences/PreferencesPanel.tsx");
const {ModelSettingsPanel} = await import("/src/features/models/ModelSettingsPanel.tsx");
const {useProviderSettingsSave} = await import("/src/features/models/useProviderSettingsSave.ts");
const {RuntimeLogStore} = await import("/src/features/runtime/runtimeLogStore.ts");
const {RuntimeNoticeStore} = await import("/src/features/runtime/runtimeNoticeStore.ts");
const root = ReactDOM.createRoot(document.getElementById("root"));
const noop = () => {};
${fixture}
window.show("providers");
</script></body></html>` }));

async function assertSurface(kind, viewport) {
  const label = kind === "providers" ? "模型渠道" : "网关与自定义模型";
  await page.getByText(label).first().waitFor();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.equal(overflow, false, `${kind} ${viewport} horizontal overflow`);
  const smallText = await page.locator("button,input,label,small,p,strong,span").evaluateAll((elements) => elements
    .filter((element) => element.offsetParent !== null && element.textContent.trim() !== "" && parseFloat(getComputedStyle(element).fontSize) < 11)
    .map((element) => `${getComputedStyle(element).fontSize}:${element.textContent.trim().slice(0, 24)}`));
  assert.deepEqual(smallText, [], `${kind} ${viewport} text minimum`);
  const modalOutside = await page.evaluate(() => {
    const modal = document.querySelector(".preferences-modal, .settings-modal");
    if (!modal) return "missing modal";
    const rect = modal.getBoundingClientRect();
    return rect.left < 0 || rect.top < 0 || rect.right > innerWidth + 0.5 || rect.bottom > innerHeight + 0.5
      ? `modal ${JSON.stringify(rect)} in ${innerWidth}x${innerHeight}`
      : "";
  });
  assert.equal(modalOutside, "", `${kind} ${viewport} modal bounds`);
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement !== document.body), true, `${kind} ${viewport} focus`);
}

try {
  await page.goto(`http://127.0.0.1:${port}/channel-check`);
  await page.waitForFunction(() => typeof window.show === "function");
  for (const [width, height] of [[1440, 900], [1280, 780], [1024, 720], [900, 700]]) {
    const viewport = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
      for (const kind of ["providers", "advanced"]) {
        await page.evaluate((view) => window.show(view), kind);
        await assertSurface(kind, viewport);
        await screenshot(page, `${kind}-${theme}-${width}.png`);
        if (kind === "advanced") {
          const dialog = page.getByRole("dialog", { name: "网关与自定义模型" });
          await dialog.getByRole("button", { name: "保存配置" }).focus();
          await page.keyboard.press("Tab");
          assert.equal(await dialog.getByRole("button", { name: "关闭高级设置" }).evaluate(el => el === document.activeElement), true);
          const manage = page.getByRole("button", { name: "管理渠道", exact: true });
          assert.equal(await manage.evaluate(el => el.closest(".channel-picker")), null);
          assert.equal((await manage.boundingBox()).height, 28);
          await manage.focus();
          const managed = await page.evaluate(() => window.__managed ?? 0);
          await page.keyboard.press("Enter");
          assert.equal(await page.evaluate(() => window.__managed), managed + 1);
          const choice = page.getByRole("button", { name: /DeepSeek 官方直连备用路由/ });
          await choice.click();
          assert.equal(await choice.getAttribute("aria-pressed"), "true");
          assert.equal((await choice.boundingBox()).height, 32);
          await choice.locator("strong").evaluate(el => { el.textContent = "长渠道名称".repeat(30); });
          await assertSurface(kind, viewport);
          assert.equal(await page.locator('.channel-picker button[aria-pressed="true"] strong').evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === "ellipsis"), true);
          const save = dialog.locator('footer .primary-button');
          assert.match(await dialog.getByRole('status').innerText(), /保存后会重启/);
          const reads = await page.evaluate(() => window.panelReads);
          const bounds = await dialog.boundingBox();
          const button = await save.boundingBox();
          await save.click();
          await dialog.getByRole('button', { name: '正在保存' }).waitFor();
          assert(await save.isDisabled());
          await page.keyboard.press('Escape');
          await screenshot(page, `saving-${theme}-${width}.png`);
          assert.deepEqual({errors: await dialog.getByRole('alert').allTextContents(), bounds: await dialog.boundingBox(), button: await save.boundingBox()},
            {errors: [], bounds, button}, `${viewport} ${theme} channel save`);
          if (width === 900) {
            await page.evaluate(() => window.finishRestart(false));
            await dialog.getByText(/配置已保存，但运行状态同步失败/).waitFor();
            assert.deepEqual(await dialog.boundingBox(), bounds, 'restart failure must not shift the dialog');
            assert.deepEqual(await save.boundingBox(), button, 'restart failure must not shift the button');
            await screenshot(page, `failed-${theme}-${width}.png`);
            await save.click();
            await dialog.getByRole('button', { name: '正在保存' }).waitFor();
            assert.equal(await dialog.getByRole('alert').count(), 0);
          }
          await page.evaluate(() => window.finishRestart(true));
          await dialog.waitFor({state:'detached'});
          assert.equal(await page.evaluate(() => window.panelReads), reads, 'panel must not reload the catalog during a switch or retry');
        }
        if (kind === "providers") {
          const row = page.getByRole('article', {name:'DeepSeek 官方直连备用路由'});
          const actions = row.getByRole('button');
          const actionBoxes = await actions.evaluateAll(buttons => buttons.map(button => {
            const {left,top,width,height} = button.getBoundingClientRect();
            const hit = x => button.contains(document.elementFromPoint(x,top + height/2));
            return {left,top,width,height,reachable:hit(left+2) && hit(left+width-2)};
          }));
          assert.equal(actionBoxes.length,3);
          assert(actionBoxes.every(box=>box.reachable && box.height>=28 && box.width>=28 && box.top===actionBoxes[0].top));
          const activate = row.getByRole('button', {name:'激活'});
          assert.notEqual(await activate.evaluate(el=>getComputedStyle(el).boxShadow),'none');
          await activate.hover();
          assert.equal((await activate.boundingBox()).x,actionBoxes[0].left);
          await page.getByRole('button',{name:'新增渠道 · DeepSeek'}).click();
          await page.getByRole('heading',{name:'新增 DeepSeek 渠道'}).waitFor();
          await page.getByRole('button',{name:'取消',exact:true}).click();
          await page.getByRole('button',{name:'新增渠道 · 云驿'}).click();
          assert.equal(await page.getByLabel("Base URL").inputValue(), "https://gateway.doublell.online/v1");
          await page.evaluate(() => {
            window.__TAURI_INTERNALS__ = { invoke: async (method) => {
              if (method !== "test_channel_connection") throw Error("unexpected IPC " + method);
              const models = [
                {id:"approved-chat",protocol:"chat",toolOnly:false},
                {id:"gateway/"+"long-alias".repeat(12),protocol:"responses",toolOnly:false},
                {id:"unknown",protocol:null,toolOnly:false},
                {id:"picture",protocol:null,toolOnly:true},
              ];
              return { status:200,modelCount:models.length,models,message:"已读取模型目录" };
            }};
          });
          await page.getByLabel("API Key").fill("fixture-only");
          await page.getByRole("button",{name:"测试连接并获取模型"}).click();
          await page.getByRole("button",{name:"全选对话模型"}).click();
          await page.getByRole("button",{name:"调整协议"}).click();
          await page.getByLabel("approved-chat 协议").selectOption("claude");
          await page.getByText("更多模型 · 1").click();
          await page.getByLabel("unknown 协议").selectOption("gemini");
          await page.getByRole("button",{name:"unknown 设为默认"}).click();
          assert.equal(await page.getByLabel("默认模型 ID").inputValue(),"unknown");
          await page.locator('.gateway-directory').scrollIntoViewIfNeeded();
          assert.equal(await page.locator('.gateway-list').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
          await assertSurface(kind,viewport);
          await screenshot(page, `gateway-${theme}-${width}.png`);
          await page.getByRole('button',{name:'取消',exact:true}).click();
          await page.evaluate(()=>{delete window.__TAURI_INTERNALS__;});
          await page.getByRole("button", { name: "编辑 DeepSeek 官方直连备用路由" }).click();
          await page.getByLabel("名称", { exact: true }).fill("未保存的渠道名称");
          const key = page.getByLabel("API Key", { exact: true });
          await key.fill("fixture-only");
          await page.getByLabel("Base URL").fill("https://other.example.test/v1");
          assert.equal(await key.inputValue(), "");
          assert.equal(await key.getAttribute("placeholder"), "填写此地址的 API Key");
          await assertSurface(kind, viewport);
          await screenshot(page, `editor-${theme}-${width}.png`);
          assert.equal(await page.getByRole("button", { name: /最大化设置|最小化设置|恢复设置|还原设置窗口/ }).count(), 0);
          const bounds = await page.getByRole("dialog").boundingBox();
          assert.equal(bounds.width, Math.min(1040, width - 32));
          assert.equal(bounds.height, Math.min(760, height - 32));
          const before = await page.evaluate(() => window.__closed ?? 0);
          assert.equal(await page.getByLabel("名称", { exact: true }).inputValue(), "未保存的渠道名称");
          await page.getByRole("button", { name: "取消", exact: true }).click();
          await page.getByRole("button", { name: "关闭设置", exact: true }).focus();
          await page.keyboard.press("Tab");
          assert.equal(await page.getByRole("button", { name: "个性化" }).evaluate(el => el === document.activeElement), true);
          assert.equal(await page.locator('.preferences-modal > footer').count(), 0);
          await page.keyboard.press("Shift+Tab");
          await page.keyboard.press("Shift+Tab");
          assert(await page.locator('.preferences-content :focus').count());
          await page.keyboard.press("Tab");
          assert.equal(await page.getByRole("button", { name: "关闭设置", exact: true }).evaluate(el => el === document.activeElement), true);
          await page.getByRole('button', {name:'激活',exact:true}).first().click();
          await page.getByText('同步中',{exact:true}).waitFor();
          await page.keyboard.press('Escape');
          await page.mouse.click(2,2);
          assert.equal(await page.evaluate(()=>window.__closed ?? 0),before);
          await page.evaluate(()=>window.finishRestart(false));
          await page.getByText('待同步').waitFor();
          await screenshot(page, `channel-retry-${theme}-${width}.png`);
          await page.getByRole('button',{name:'重试同步'}).click();
          await page.getByText('同步中',{exact:true}).waitFor();
          await page.evaluate(()=>window.finishRestart(true));
          await page.getByText('当前',{exact:true}).waitFor();
          assert.equal(await page.getByRole('alert').count(),0);
          await page.getByRole('button',{name:'个性化'}).click();
          const footer = page.locator('.preferences-modal > footer');
          const buttons = () => footer.locator('button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
          const initial = await buttons();
          await footer.getByRole('button',{name:'保存'}).click();
          await page.keyboard.press('Escape');
          assert.deepEqual(await buttons(),initial);
          await page.evaluate(()=>window.failSave());
          await footer.getByRole('alert').waitFor();
          assert.deepEqual(await buttons(),initial);
          await page.getByRole('button',{name:'外观',exact:true}).click();
          assert.equal(await page.getByRole('alert').count(),0);
          await page.getByRole('button', {name:'关于', exact:true}).click();
          await page.getByRole('heading', {name:'关于栖舟'}).waitFor();
          assert.equal(await page.getByRole('link').count(),1);
          assert.equal(await page.getByRole('link', {name:'项目仓库'}).getAttribute('href'),'https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou');
          await page.getByRole('link', {name:'项目仓库'}).focus();
          assert(await page.getByRole('link', {name:'项目仓库'}).evaluate(el=>el===document.activeElement));
          await screenshot(page, `about-${theme}-${width}.png`);
          await page.keyboard.press('Tab');
          assert(await page.getByRole('button',{name:'关闭设置'}).evaluate(el=>el===document.activeElement));
          await page.keyboard.press('Shift+Tab');
          assert(await page.getByRole('link',{name:'项目仓库'}).evaluate(el=>el===document.activeElement));
          const daily = page.getByRole("switch",{name:"每天自动检查更新"});
          const auto = page.getByRole("switch",{name:"自动下载新版本"});
          assert((await daily.boundingBox()).height >= 20);
          assert(await daily.isChecked());
          assert(!(await auto.isChecked()));
          await daily.press("Space");
          assert(await auto.isDisabled());
          await daily.press("Space");
          assert(await auto.isEnabled());
          await page.evaluate(()=>{window.__TAURI_INTERNALS__ = window.updateIPC;});
          await page.getByRole('button',{name:'检查更新'}).click();
          await page.getByText('新版本 v1.2.3').waitFor();
          const about = page.getByRole('button',{name:'关于 新版'});
          assert(await about.evaluate(el=>el.scrollWidth<=el.clientWidth));
          await assertSurface(kind, viewport);
          await screenshot(page, `update-${theme}-${width}.png`);
          const download = page.getByRole('button',{name:'下载更新'});
          await download.click();
          await page.getByText('正在下载 25%').waitFor();
          await page.getByRole('button',{name:'取消下载'}).click();
          await download.click();
          await page.getByRole('button',{name:'运行环境'}).click();
          await page.evaluate(()=>window.finishDownload());
          await page.getByRole('button',{name:'关于 待更新'}).click();
          await screenshot(page, `ready-${theme}-${width}.png`);
          await page.getByRole('button',{name:'重启更新'}).click();
          await page.getByText('安装器启动失败').waitFor();
          await download.waitFor();
          await page.evaluate(()=>{delete window.__TAURI_INTERNALS__;});
          await page.mouse.click(2, 2);
          assert.equal(await page.evaluate(() => window.__closed ?? 0), before + 1);
        }
      }
    }
  }

  await page.setViewportSize({ width: 1024, height: 720 });
  await page.evaluate(() => window.show("providers"));
  await page.getByRole("button", { name: "编辑 DeepSeek 官方直连备用路由" }).waitFor();
  await page.getByRole("button", { name: "删除 备用中转" }).click();
  await page.getByRole("button", { name: "确认删除" }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "delete confirmation overflow");
  await screenshot(page, "providers-delete-confirm-1024.png");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => (window.__closed ?? 0) > 0, null, { timeout: 3000 });

  await page.evaluate(() => document.documentElement.toggleAttribute('data-animations-off',true));
  await page.evaluate(() => window.show("providers"));
  const transition = await page.getByRole("button", { name: /模型渠道/ }).first().evaluate((element) => getComputedStyle(element).transitionDuration);
  assert.ok(parseFloat(transition) <= 0.001, `reduced motion transition ${transition}`);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: "PASS", viewports: 4, views: 2 }));
} catch (error) {
  console.error(JSON.stringify({ pageErrors: errors }));
  throw error;
} finally {
  await browser.close();
}
