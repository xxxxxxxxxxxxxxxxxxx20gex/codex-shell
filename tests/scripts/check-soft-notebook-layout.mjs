import { screenshot } from './screenshot.mjs';
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

// Actual UI components with inert fixture data; no Runtime or credential access.
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
async function checkThemePreview(page) {
  // Sample the background and the inside of the window on both sides of the seam.
  const samples = {};
  for (const mode of ['light', 'dark', 'system']) {
    const png = await page.locator(`.theme-swatch.${mode}`).screenshot();
    samples[mode] = await page.evaluate(async data => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
      ctx.drawImage(image, 0, 0);
      return [0.40, 0.65].map(x => [0.08, 0.55].map(y =>
        ctx.getImageData(image.width * x, image.height * y, 1, 1).data[0]));
    }, png.toString('base64'));
  }
  for (const [side, mode] of ['light', 'dark'].entries()) {
    samples.system[side].forEach((value, part) => {
      assert(samples.light[side][part] > samples.dark[side][part], 'theme swatches must differ');
      assert(Math.abs(value - samples[mode][side][part]) <= 3, `system preview: ${mode}, part ${part}`);
    });
  }
}
const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error(error.message); });
  await page.route("**/soft-notebook", route => route.fulfill({ contentType: "text/html", body: `
<!doctype html><html><meta charset="utf-8"><body><div id="root"></div><script type="module">
import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
await import('/@vite/client');
const {default:React}=await import('/node_modules/.vite/deps/react.js');
const {default:ReactDOM}=await import('/node_modules/.vite/deps/react-dom_client.js');
await import('/src/styles/tokens.css'); await import('/src/App.css');
const {PreferencesPanel}=await import('/src/features/preferences/PreferencesPanel.tsx');
await import('/src/features/commands/ExtensionManagement.css');
const {SkillManagementPage}=await import('/src/features/commands/SkillManagementPage.tsx');
const {SlashCommandMenu}=await import('/src/features/commands/SlashCommandMenu.tsx');
const {EmptyWorkspace}=await import('/src/features/layout/EmptyWorkspace.tsx');
const {RuntimeLogStore}=await import('/src/features/runtime/runtimeLogStore.ts');
const {RuntimeNoticeStore}=await import('/src/features/runtime/runtimeNoticeStore.ts');
const {ContextMenu}=await import('/src/shared/ContextMenu.tsx');
const {Copy}=await import('/node_modules/.vite/deps/lucide-react.js');
const h=React.createElement, noop=()=>{}, root=ReactDOM.createRoot(document.getElementById('root'));
const skills=['image-gen','amap','project-management-docs','cs-docs','code-review'].map((name,i)=>({name,description:'提供清楚的操作说明，保持控件与文档一致。',path:'C:/fixture/skills/'+name+'/SKILL.md',enabled:i!==1,scope:'user'}));
['Image Gen - Tuzi','高德地图','项目文档管理','栖舟文档'].forEach((displayName,i)=>{skills[i].interface={displayName}});
skills.push({name:'project-skill-with-a-very-long-name-for-narrow-windows',description:'项目范围的工具。',path:'C:/project/skills/tool/SKILL.md',enabled:true,scope:'repo'});
const loadSkills=async()=>skills;
window.__TAURI_INTERNALS__={invoke:async (command,args)=>{
  if(command==='storage_info'){
    if(window.deferUsage)await new Promise(resolve=>{window.loadUsage=()=>{window.deferUsage=false;resolve()};});
    return {path:'C:/fixture',defaultPath:'C:/default',conversations:1024,attachments:2048,other:512,canClean:true};
  }
  if(command==='cleanup_storage'){
    if(args.confirmation)window.cleaned=true;
    return {source:'C:/'+ 'long-source-'.repeat(10),files:3,bytes:2048,skipped:2,confirmation:args.confirmation?null:'preview'};
  }
  if(command==='plugin:dialog|open')return window.cancelPicker ? null : 'D:/'+ 'long-path-'.repeat(9);
  if(command==='set_default_project_directory'){
    window.workspaceWrites++;
    if(window.rejectWorkspace) throw Error('工作目录不可用');
    return {rootPath:args.path??'C:/Documents/Codex-Shell',custom:!!args.path};
  }
  if(command==='reveal_path_in_explorer'){window.revealed=args.path;return;}
  if(command==='builtin_skill_updates')return {
    'image-gen':{state:'available',installed:'old',bundled:'new'},
    amap:{state:'untracked',installed:'old',bundled:'new'},
    'project-management-docs':{state:'modified'},
  };
  throw Error('Unexpected IPC: '+command);
}};
const logStore=new RuntimeLogStore(), noticeStore=new RuntimeNoticeStore();
window.addDiagnostics=()=>{
  noticeStore.push({kind:'security',destination:'diagnostics',title:'模拟提示',message:'需要检查运行环境'});
  logStore.enqueue('WARN sample');
};
function Settings(props) {
 const [workspace,onWorkspaceChange]=React.useState({rootPath:'C:/Documents/Codex-Shell',custom:false});
 return h(PreferencesPanel,{...props,workspace,onWorkspaceChange});
}
function Host({view}) {
 const [selected,setSelected]=React.useState('');
 const [closed,setClosed]=React.useState(false);
 const [sandboxSetup,setSandboxSetup]=React.useState({pending:false,error:''});
 const [sandboxReadiness,setSandboxReadiness]=React.useState('notConfigured');
 window.readySetup=()=>{setSandboxReadiness('ready');setSandboxSetup({pending:false,error:''})};
 if(closed)return h('button',{id:'reopen',onClick:()=>setClosed(false)},'重新打开');
 const close=()=>{window.closedCount=(window.closedCount||0)+1;setClosed(true)};
 if(view==='skills')return h('div',{style:{height:'100%',display:'grid',gridTemplateRows:'0 minmax(0,1fr) 0',gridTemplateColumns:'minmax(0,1fr)'}},h(SkillManagementPage,{loadSkills,revision:0,codexHome:'C:/fixture',setEnabled:async()=>true,onChanged:noop,onClose:close,readSkillContent:async()=> '# 使用说明\\n\\n维护项目文档与当前实现。',onOpenSkillPath:noop}));
 if(view==='slash')return h('div',{className:'composer-wrap',style:{position:'absolute',bottom:0,left:'50%',transform:'translateX(-50%)'}},h('div',{className:'composer'},h('textarea',{defaultValue:'/', 'aria-label':'输入消息'}),h(SlashCommandMenu,{query:'',selectedIndex:0,hasThread:true,running:false,onSelect:id=>{window.selectedCommand=id;setSelected(id)}}),h('span',null,selected)));
 if(view==='empty')return h(EmptyWorkspace);
 if(view==='context')return h(React.Fragment,null,h('button',{id:'anchor'},'操作'),h(ContextMenu,{label:'测试菜单',anchor:document.body,x:80,y:80,actions:[{label:'复制',icon:h(Copy),run:noop}],onClose:close,onError:noop}));
 return h(Settings,{initialSection:view,settings:{smartTitles:true,uiAnimations:true,customInstructions:'',theme:'light'},providerSettings:{schemaVersion:2,activeChannelId:null,channels:[]},onSaveProviderSettings:async()=>{},codexHome:'C:/fixture',codexHomeDisabled:false,windowsSandboxReadiness:sandboxReadiness,sandboxSetup,noticeStore,logStore,onSetupWindowsSandbox:async()=>{setSandboxSetup({pending:true,error:''});window.failSetup=()=>setSandboxSetup({pending:false,error:'沙箱配置服务不可用',detail:'orchestrator_helper_exit_nonzero: '+'long'.repeat(100)});return true},onChangeHome:async change=>{window.storageChange=change;if(change.migrate)throw Error('请选择空目录')},onClose:close,onSave:async()=>{}});
}
window.show=view=>root.render(h(Host,{key:view+Date.now(),view})); window.show('skills');
</script></body></html>` }));
  for (const [width, height] of [[1440, 900], [1280, 780], [1024, 720], [900, 700]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1435}/soft-notebook`);
    await page.waitForFunction(() => typeof window.show === "function");
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      if (theme === "dark") {
        const tinted = await page.evaluate(() => {
          const css = getComputedStyle(document.documentElement);
          return ['--surface-canvas','--surface-sidebar','--surface-panel','--surface-raised','--surface-selected','--surface-input','--surface-action','--accent-action'].filter(name => {
            const rgb = css.getPropertyValue(name).trim().slice(1).match(/../g).map(x => parseInt(x, 16));
            return Math.max(...rgb) - Math.min(...rgb) > 8;
          });
        });
        assert.deepEqual(tinted, [], 'dark surfaces and actions stay neutral gray');
      }
      const contrast = await page.evaluate(() => {
        const css = getComputedStyle(document.documentElement);
        const color = name => css.getPropertyValue(name).trim();
        const luminance = hex => {
          const values = hex.slice(1).match(/../g).map(x => parseInt(x, 16) / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
          return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
        };
        const ratio = (a, b) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
        const result = [];
        for (const foreground of ['--text-primary','--text-secondary','--text-muted','--accent-action','--text-conversation-primary']) {
          for (const background of ['--surface-canvas','--surface-panel','--surface-selected','--surface-input','--surface-reading','--surface-message','--surface-composer','--surface-code']) {
            result.push({foreground,background,ratio:ratio(luminance(color(foreground)),luminance(color(background)))});
          }
        }
        result.push({foreground:'action ink',ratio:ratio(luminance(color('--text-on-action')),luminance(color('--surface-action')))});
        for (const background of ['--accent-action','--accent-info']) {
          result.push({foreground:'marker ink',background,ratio:ratio(luminance(color('--text-on-accent')),luminance(color(background)))});
        }
        result.push({foreground:'danger ink',ratio:ratio(luminance(color('--text-on-danger')),luminance(color('--accent-danger')))});
        return result;
      });
      assert.deepEqual(contrast.filter(x => x.ratio < 4.5), [], `${theme} readable text contrast`);
      for (const view of ["skills", "slash", "appearance", "personalization", "runtime", "diagnostics", "empty", "context"]) {
        if (view === "runtime") await page.evaluate(()=>{window.deferUsage=true;});
        await page.evaluate(view => window.show(view), view);
        const locator = page.locator(view === "skills" ? ".skill-management-page" : view === "slash" ? ".slash-command-menu" : view === "empty" ? ".conversation-empty" : view === "context" ? ".explorer-context-menu" : ".preferences-modal");
        await locator.waitFor();
        assert(await locator.evaluate(el => {
          const r = el.getBoundingClientRect();
          return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
        }), `${view} ${width} bounds`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        if (view === "empty") {
          assert.equal(await page.locator('.pet-player').count(), 0, 'no placeholder without local assets');
        }
        if (view === "skills") {
          await page.getByText("Image Gen - Tuzi", { exact: true }).waitFor();
          const update = locator.getByRole('button',{name:'更新为通用生图'});
          await update.waitFor();
          await locator.getByText('本地已修改').waitFor();
          const legacy = locator.getByRole('button',{name:'更新高德地图'});
          await legacy.click();
          const confirm = page.getByRole('dialog',{name:'更新高德地图？'});
          await confirm.waitFor();
          assert(await confirm.getByText('取消').evaluate(el => el === document.activeElement));
          await page.keyboard.press('Escape');
          await confirm.waitFor({state:'hidden'});
          assert(await legacy.evaluate(el => el === document.activeElement));
          assert.equal(await page.locator('.skill-management-icon svg').first().evaluate(el => el.getBoundingClientRect().width), 16);
          assert.equal(await page.locator('.skill-management-card').first().evaluate(el => getComputedStyle(el).borderTopWidth), '0px');
          const content = locator.locator('.workspace-page-content');
          for (const size of ['', '360px']) {
            await content.evaluate((el, size) => el.style.width = size, size);
            const rows = await locator.locator('article').evaluateAll(cards => cards.map(card => {
              const title = card.querySelector('strong').getBoundingClientRect();
              const actions = card.querySelector('.skill-management-actions');
              const button = actions.lastElementChild;
              const last = button.getBoundingClientRect();
              const hit = [-13.5, 13.5].every(offset => button.contains(document.elementFromPoint(
                last.left + last.width / 2, last.top + last.height / 2 + offset)));
              const rect = card.getBoundingClientRect();
              return { x: title.left, right: last.right, overlap: title.right > actions.getBoundingClientRect().left,
                centered: Math.abs(last.top + last.bottom - rect.top - rect.bottom) < 1,
                fits: card.scrollWidth <= card.clientWidth, hit };
            }));
            assert.equal(new Set(rows.map(row => row.x)).size, 1, 'installed and available titles align');
            assert.equal(new Set(rows.map(row => row.right)).size, 1, 'switch and install right edges align');
            assert(rows.every(row => row.fits && !row.overlap && row.centered), 'skill actions fit');
            const builtins = locator.getByRole('region', {name: '栖舟内置'});
            assert.equal(await builtins.getByRole('button', {name: '安装项目文档质量治理规范'}).count(), 1);
            assert(rows.slice(0, await builtins.locator('article').count()).every(row => row.hit), 'builtin controls have a 28px hit area');
          }
          await content.evaluate(el => el.style.removeProperty('width'));
          const first = locator.locator('article').first();
          await first.locator('.skill-management-main').focus();
          await page.keyboard.press('Tab');
          assert(await update.evaluate(el => el.matches(':focus-visible')));
          await page.keyboard.press('Tab');
          const remove = first.getByRole('button', { name: '卸载Image Gen - Tuzi' });
          assert(await remove.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid'));
          await page.keyboard.press('Tab');
          assert(await first.getByRole('switch').evaluate(el => el.matches(':focus-visible')));
          await remove.hover();
          assert.equal(await remove.locator('svg').evaluate(el => el.getBoundingClientRect().width), 16);
          await page.getByRole('button', {name:/项目文档管理/}).first().click();
          await page.getByRole('dialog').waitFor();
          await page.getByText('维护项目文档与当前实现。',{exact:true}).waitFor();
          await screenshot(page, `skill-detail-${theme}-${width}.png`);
          await page.keyboard.press('Escape');
          await page.getByRole('dialog').waitFor({state:'detached'});
          await page.getByRole('button', {name:/项目文档管理/}).first().click();
          await page.getByRole('dialog').waitFor();
          await page.mouse.click(2,2);
          await page.getByRole('dialog').waitFor({state:'detached'});
        }
        if (view === "slash") {
          assert.equal(await page.getByRole('option').count(), 7);
          assert.equal(await page.getByRole('option').first().evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
          await page.getByRole('option').first().click();
          assert.equal(await page.evaluate(()=>window.selectedCommand),'skills');
        }
        if (view === "diagnostics") {
          const clearNotices = page.getByRole('button',{name:'清空提示'});
          const clearLogs = page.getByRole('button',{name:'清空日志'});
          assert(await clearNotices.isDisabled() && await clearLogs.isDisabled());
          await page.evaluate(()=>window.addDiagnostics());
          await page.getByText('WARN sample').waitFor();
          await clearNotices.press('Enter');
          assert(await clearNotices.isDisabled() && await clearLogs.isEnabled());
          await clearLogs.click();
          assert(await clearLogs.isDisabled());
        }
        if (view === "runtime") {
          const home=page.locator('.codex-home-card');
          const choose=home.getByRole('button',{name:'更改位置'});
          const workspace=page.getByRole('region',{name:'普通对话工作目录'});
          const change=workspace.getByRole('button',{name:'更改位置'});
          const reset=workspace.getByRole('button',{name:'恢复默认'});
          await page.getByText('正在统计…').waitFor();
          const positions = () => Promise.all([choose.boundingBox(),change.boundingBox()]);
          const initial = await positions();
          await page.evaluate(()=>window.loadUsage());
          await home.getByRole('button',{name:'清理原目录'}).waitFor();
          assert.deepEqual(await positions(),initial,'storage usage must not move directory controls');
          assert.equal(initial[0].x,initial[1].x);
          const setup = page.getByRole('button',{name:'使用管理员权限配置'});
          const setupBox = await setup.boundingBox();
          const update = page.getByRole('button',{name:'检查并更新'});
          const updateBox = await update.boundingBox();
          assert.equal(setupBox.x+setupBox.width,updateBox.x+updateBox.width);
          assert.equal(updateBox.x+updateBox.width,initial[0].x+initial[0].width);
          await screenshot(page,`directories-${theme}-${width}.png`);
          await page.evaluate(()=>{window.workspaceWrites=0; window.cancelPicker=true;});
          await change.click();
          assert.equal(await page.evaluate(()=>window.workspaceWrites),0);
          await page.evaluate(()=>{window.cancelPicker=false; window.rejectWorkspace=true;});
          await change.click();
          await workspace.getByRole('alert').waitFor();
          assert.equal(await reset.count(),0);
          await page.evaluate(()=>{window.rejectWorkspace=false;});
          await change.press('Enter');
          await reset.waitFor();
          assert(await workspace.evaluate(el=>el.scrollWidth<=el.clientWidth));
          assert.equal(await home.locator('strong').first().innerText(),'C:/fixture');
          await workspace.getByRole('button',{name:'打开目录'}).click();
          assert.equal(await page.evaluate(()=>window.revealed),'D:/'+'long-path-'.repeat(9));
          await reset.click();
          await workspace.getByText('C:/Documents/Codex-Shell').waitFor();
          await page.waitForFunction(()=>document.activeElement?.innerText==='更改位置');
          assert(await change.evaluate(el=>el===document.activeElement));
          await page.getByText('附件 2.0 KB').waitFor();
          const cleanup=page.getByRole('button',{name:'清理原目录'});
          const preview=page.getByRole('dialog',{name:'清理原目录'});
          const ink=button=>button.evaluate(el=>getComputedStyle(el).color);
          await page.mouse.move(0,0);
          assert.equal(await ink(cleanup),await ink(choose));
          await cleanup.hover();
          const dangerInk=await ink(cleanup);
          assert.notEqual(dangerInk,await ink(choose));
          await page.evaluate(()=>window.cleaned=false);
          await cleanup.click();
          await preview.getByText(/可清理 3 个/).waitFor();
          assert.equal(await ink(preview.getByText('永久清理')),dangerInk);
          assert(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().bottom<=innerHeight));
          await page.keyboard.press('Escape');
          await preview.waitFor({state:'hidden'});
          assert(!await page.evaluate(()=>window.cleaned));
          assert(await cleanup.evaluate(el=>el===document.activeElement));
          await cleanup.click();
          await preview.getByText('永久清理').click();
          await preview.getByText(/已清理 3 个/).waitFor();
          await preview.getByText('关闭').click();
          await choose.click();
          const dialog=page.locator('.storage-dialog[aria-labelledby="storage-title"]');
          await dialog.waitFor({timeout:3000});
          assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().bottom<=innerHeight));
          assert(await dialog.getByRole('radio',{name:/迁移现有/}).isChecked());
          await page.keyboard.press('Escape');
          await dialog.waitFor({state:'hidden'});
          await choose.click();
          await dialog.getByText('迁移并切换').click();
          await dialog.getByText('请选择空目录').waitFor();
          await dialog.getByText('仅切换目录').click();
          await dialog.getByText('确认切换').click();
          assert.equal(await page.evaluate(()=>window.storageChange.migrate),false);
          await home.getByRole('button',{name:'恢复默认'}).click();
          await dialog.getByText('确认切换').click();
          assert.equal(await page.evaluate(()=>window.storageChange.path),null);
          await setup.click();
          assert.deepEqual(await page.getByRole('button',{name:'正在配置…'}).boundingBox(),setupBox);
          assert(await choose.isDisabled());
          assert(await change.isDisabled());
          assert(await cleanup.isDisabled());
          assert(await page.getByRole('button',{name:'正在配置…'}).isDisabled());
          await page.evaluate(()=>window.failSetup());
          assert.deepEqual(await page.getByRole('button',{name:'重新配置'}).boundingBox(),setupBox);
          await page.getByRole('alert').filter({hasText:'沙箱配置服务不可用'}).waitFor();
          assert(await page.getByRole('button',{name:'重新配置'}).isEnabled());
          const sandbox = page.locator('.sandbox-preferences-card');
          const details = sandbox.locator('details');
          assert.equal(await details.evaluate(el=>el.open),false);
          await page.getByRole('button',{name:'重新配置'}).focus();
          await page.keyboard.press('Tab');
          assert(await details.locator('summary').evaluate(el=>el===document.activeElement));
          await page.keyboard.press('Enter');
          assert(await details.evaluate(el=>el.open && el.scrollWidth<=el.clientWidth));
          await sandbox.getByRole('button',{name:'重新配置'}).click();
          const retrying=sandbox.getByRole('button',{name:'正在配置…'});
          assert(await retrying.isDisabled());
          assert.deepEqual(await retrying.boundingBox(),setupBox);
          assert.equal(await sandbox.locator('details,[role="alert"]').count(),0);
          assert(await choose.isDisabled() && await change.isDisabled() && await cleanup.isDisabled());
          await page.evaluate(()=>window.readySetup());
          await sandbox.getByText('已就绪').waitFor();
          assert.equal(await sandbox.locator('button,details,[role="alert"]').count(),0);
        }
        if (view === "personalization") {
          const toggle=page.getByRole('switch',{name:'智能命名'});
          await toggle.focus();
          assert.equal(await toggle.getAttribute('aria-checked'),'true');
          await page.keyboard.press('Space');
          assert.equal(await toggle.getAttribute('aria-checked'),'false');
          assert(await toggle.evaluate(el=>el.getBoundingClientRect().width>=28 && el.getBoundingClientRect().bottom<=innerHeight));
          await toggle.click();
          assert.equal(await toggle.getAttribute('aria-checked'),'true');
        }
        if (view === "appearance") {
          await page.keyboard.press('Tab');
          await page.getByRole('radio',{name:/浅色/}).focus();
          assert.equal(await page.getByRole('radio',{name:/浅色/}).evaluate(el=>getComputedStyle(el.closest('label')).outlineStyle),'solid');
          await page.getByRole('radio',{name:/深色/}).click();
          assert.equal(await page.getByRole('radio',{name:/深色/}).isChecked(),true);
          const system = page.getByRole('radio',{name:'跟随系统'});
          await system.check();
          await checkThemePreview(page);
          await page.getByRole('radio',{name:theme === 'light' ? /浅色/ : /深色/}).click();
        }
        const undersized = await locator.locator('button,input,textarea,small,p,strong,span').evaluateAll(elements => elements.filter(el=>el.getClientRects().length && el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize)<11).map(el=>el.textContent));
        assert.deepEqual(undersized, [], `${view} minimum typography`);
        await screenshot(page, `${view}-${theme}-${width}.png`);
        if (!["skills","slash","empty"].includes(view)) {
          await page.keyboard.press('Escape');
          await page.getByRole('button',{name:'重新打开'}).waitFor();
        }
      }
    }
    await page.evaluate(()=>document.documentElement.dataset.theme='system');
    await page.emulateMedia({colorScheme:'dark'});
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--surface-canvas').trim()),'#181818');
    await page.emulateMedia({colorScheme:'light'});
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--surface-canvas').trim()),'#F8F8FA');
    console.log(`${width}x${height}: skills, menus, settings, empty state, portals, contrast and system theme passed`);
  }
  assert.deepEqual(errors, []);

} finally { await browser.close(); }
