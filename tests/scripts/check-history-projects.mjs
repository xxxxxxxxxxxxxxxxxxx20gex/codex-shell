import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const output=await mkdtemp(join(tmpdir(),'qizhou-history-indent-'));
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const browser = await chromium.launch({executablePath:process.argv[3],headless:true});
try {
 const page=await browser.newPage({reducedMotion:'reduce'});
 const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/project-visibility-probe',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html><body><div id="root"></div><script type="module">
 import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
 window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>(type)=>type;window.__vite_plugin_react_preamble_installed__=true;
 await import('/@vite/client');
 const {default:React}=await import('/node_modules/.vite/deps/react.js');
 const {default:ReactDOM}=await import('/node_modules/.vite/deps/react-dom_client.js');
 await import('/src/styles/tokens.css');await import('/src/App.css');
 const {ThreadHistoryList:HistoryList}=await import('/src/features/threads/ThreadHistoryList.tsx');
 const {useSidebarProjects}=await import('/src/features/threads/useSidebarProjects.ts');
 function ThreadHistoryList(props){const projects=useSidebarProjects(props.orderScope??'default');return React.createElement(HistoryList,{...props,projects});}
 const threads=[['a','C:/default/2026-12-10'],['b','C:/default/2026-12-09'],['custom','D:/OKR'],['pin','D:/OKR'],['date','D:/2026-12-10']].map(([id,cwd])=>({id,cwd,name:id,preview:'',path:null,updatedAt:1,section:id==='pin'?{id:'01984de2-8f74-7c91-a3b2-5c5e937cf318'}:null}));
 window.calls=[]; const noop=()=>window.calls.push('mutation');
 window.__TAURI_INTERNALS__={invoke:async(command)=>{if(command==='plugin:dialog|open')return 'D:/OKR';throw new Error(command);}};
 ReactDOM.createRoot(document.getElementById('root')).render(React.createElement('aside',{className:'sidebar panel',style:{width:248,height:'100vh'}},React.createElement(ThreadHistoryList,{threads,defaultProjectRoot:'C:/default',orderScope:'visibility-probe',archived:false,activeThreadId:'custom',runningThreadIds:new Set(['custom']),loading:false,error:'',disabled:false,actionThreadId:null,hasMore:false,onOpen:noop,onRename:noop,onTogglePin:noop,onArchive:noop,onUnarchive:noop,onDelete:noop,onShowArchived:noop,onLoadMore:noop})));
 </script></body></html>`}));
 for(const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
  await page.setViewportSize({width,height});
  await page.goto(`http://localhost:${process.argv[4]??1437}/project-visibility-probe`);
  await page.locator('[data-history-thread="a"]').waitFor();
  for(const theme of ['light','dark']) {
   await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
   const ordinary=page.locator('.thread-list > [data-history-thread]');
   assert.equal(await ordinary.count(),2);
   assert.equal(await page.getByText('普通对话',{exact:true}).count(),0);
   assert.equal(await page.locator('details[aria-label="OKR"] [data-history-thread="custom"]').count(),1);
   const ordinaryBox=await page.locator('[data-history-thread="a"]').boundingBox();
   const projectBox=await page.locator('[data-history-thread="custom"]').boundingBox();
   assert.equal(projectBox.x,ordinaryBox.x,'selected backgrounds should retain full row width');
   const ordinaryTitle=await page.locator('[data-history-thread="a"] .thread-title').boundingBox();
   const projectTitle=await page.locator('[data-history-thread="custom"] .thread-title').boundingBox();
   const folderLabel=await page.locator('details[aria-label="OKR"] summary > span').boundingBox();
   assert.equal(projectTitle.x,folderLabel.x,'project title should align with folder label');
   assert.equal(projectTitle.x-ordinaryTitle.x,24,'project title needs one visible indent');
   assert.equal(ordinaryTitle.x-ordinaryBox.x,12);
   assert.equal(projectBox.height,32);
   const main=page.locator('[data-history-thread="custom"] .thread-main');
   await main.hover(); await main.focus();
   assert.equal((await page.locator('[data-history-thread="custom"] .thread-title').boundingBox()).x,projectTitle.x);
   assert.notEqual(await main.evaluate(e=>getComputedStyle(e).outlineStyle),'none');
   await main.click({button:'right'});
   await page.getByRole('menu').waitFor(); await page.keyboard.press('Escape');
   assert.equal(await page.getByRole('menu').count(),0);
   await main.click({button:'right'}); await page.getByRole('menu').waitFor();
   await page.mouse.click(500,100); assert.equal(await page.getByRole('menu').count(),0);
   const heading=page.locator('details[aria-label="OKR"] summary');
   await heading.click(); assert.equal(await main.isVisible(),false);
   assert.equal(await page.locator('[data-history-thread="a"]').isVisible(),true);
   await page.keyboard.press('Enter'); assert.equal(await main.isVisible(),true);
   await page.screenshot({path:join(output,`${width}-${theme}.png`)});
   assert.equal(await page.locator('details[aria-label="2026-12-10"]').count(),1);
   const hide=page.getByRole('button',{name:'移除项目 OKR'});
   const box=await hide.boundingBox();assert.equal(box.width,28);
   await hide.focus(); assert.notEqual(await hide.evaluate(e=>getComputedStyle(e).outlineStyle),'none');
   await page.keyboard.press('Enter');
   assert.equal(await page.locator('[data-history-thread="custom"], [data-history-thread="pin"]').count(),0);
   assert.equal(await page.getByRole('button',{name:'本地历史',exact:true}).evaluate(e=>e===document.activeElement),true);
   await page.reload(); await page.locator('[data-history-thread="a"]').waitFor();
   assert.equal(await page.locator('[data-history-thread="custom"]').count(),0);
   await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
   const restore=page.getByRole('button',{name:'添加项目'});await restore.focus();await page.keyboard.press('Enter');
   await page.locator('[data-history-thread="custom"]').waitFor();
   assert.equal(await page.locator('[data-history-thread="custom"], [data-history-thread="pin"]').count(),2);
   assert.equal(await page.locator('.history-hidden-projects').count(),0);
   assert.deepEqual(await page.evaluate(()=>window.calls),[]);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  console.log(width+'x'+height+' ordinary chats and remove/re-add passed');
 }
 assert.deepEqual(errors,[]);
 console.log('Screenshots: '+output);
} finally {await browser.close();}
